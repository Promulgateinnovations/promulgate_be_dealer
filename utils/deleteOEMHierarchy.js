const { Op } = require('sequelize');
const db = require('../models');
const AppError = require('./appError');
const { isPlatformAdmin, removeLoginRecords } = require('./hierarchyDeletion');

module.exports = async (oem, transaction) => {
  const oemId = oem.oem_id;
  const ownership = { oem_id: oemId };
  const findIds = async (model, field, where) => (
    await model.findAll({ attributes: [field], where, transaction, lock: transaction.LOCK.UPDATE })
  ).map(row => row[field]);
  const oneOf = values => ({ [Op.in]: values });
  const [zones, regions, dealers] = await Promise.all([
    findIds(db.zone, 'zone_id', ownership),
    findIds(db.region, 'region_id', ownership),
    findIds(db.dealerDetails, 'id', ownership),
  ]);
  const outlets = await findIds(db.organization, 'orgId', { agencyAgencyId: oneOf(dealers) });
  const outletScope = { organizationOrgId: oneOf(outlets) };
  const logins = await db.user.findAll({
    where: { [Op.or]: [
      { oemId }, { zoneId: oneOf(zones) }, { regionId: oneOf(regions) },
      { agencyAgencyId: oneOf(dealers) }, outletScope,
    ] },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const outside = (id, ids) => Boolean(id && !ids.includes(id));
  if (logins.some(user => isPlatformAdmin(user) ||
    outside(user.oemId, [oemId]) || outside(user.zoneId, zones) || outside(user.regionId, regions) ||
    outside(user.agencyAgencyId, dealers) || outside(user.organizationOrgId, outlets))) {
    throw new AppError('An affected login is linked outside this OEM or is the platform administrator. Resolve the account links before deleting.', 409);
  }
  const userIds = logins.map(user => user.userId);
  const outsideSet = ids => ids.length ? { [Op.notIn]: ids } : { [Op.ne]: null };
  const outsideMemberships = await db.team.count({
    where: { userUserId: oneOf(userIds), [Op.or]: [
      { agencyAgencyId: outsideSet(dealers) },
      { organizationOrgId: outsideSet(outlets) },
    ] }, transaction,
  });
  if (outsideMemberships) throw new AppError('An affected login has a team assignment outside this OEM.', 409);
  const foreignOwner = { [Op.or]: [{ oem_id: { [Op.ne]: oemId } }, { oem_id: null }] };
  const [foreignRegions, foreignDealers] = await Promise.all([
    db.region.count({ where: { ...foreignOwner, zone_id: oneOf(zones) }, transaction }),
    db.dealerDetails.count({ where: { [Op.and]: [foreignOwner, { [Op.or]: [
      { zone_id: oneOf(zones) }, { region_id: oneOf(regions) },
    ] }] }, transaction }),
  ]);
  if (foreignRegions || foreignDealers) throw new AppError('A Zone or Region is referenced by another OEM. Resolve the hierarchy links before deleting.', 409);

  const orgScope = { orgId: oneOf(outlets) };
  const campaignOwner = { [Op.or]: [{ oemId }, outletScope] };
  const [campaigns, connections, leads, budgets, broadcasts] = await Promise.all([
    findIds(db.campaignDefinition, 'campaignDefinitionId', campaignOwner),
    findIds(db.socialMediaConnection, 'socalMediaConnectionId', outletScope),
    findIds(db.lead, 'id', orgScope),
    findIds(db.budget, 'budget_id', ownership),
    findIds(db.whatsappBroadcastContnent, 'whatsappBroadcastContnentID', orgScope),
  ]);
  const campaignScope = { campaignDefinitionCampaignDefinitionId: oneOf(campaigns) };
  const socialScope = { socialMediaConnectionSocalMediaConnectionId: oneOf(connections) };
  const broadcastScope = { whatsappBroadcastContnentWhatsappBroadcastContnentID: oneOf(broadcasts) };
  const crossOemChecks = [
    [db.campaignDefinition, { oemId, organizationOrgId: outsideSet(outlets) }],
    [db.campaignDefinition, { ...outletScope, oemId: { [Op.ne]: oemId } }],
    [db.campaignTarget, { campaignDefinitionId: oneOf(campaigns), organizationOrgId: outsideSet(outlets) }],
    [db.campaignTarget, { ...outletScope, campaignDefinitionId: outsideSet(campaigns) }],
    [db.campaignSelectionChannel, { ...socialScope, campaignDefinitionCampaignDefinitionId: outsideSet(campaigns) }],
    [db.leadContact, { lead_id: oneOf(leads), orgId: outsideSet(outlets) }],
    [db.whatsappBroadcastContnent, { wa_campaign: oneOf(campaigns), orgId: outsideSet(outlets) }],
    [db.whatsappContentPost, { ...broadcastScope, orgID: outsideSet(outlets) }],
  ];
  const crossOemCounts = await Promise.all(crossOemChecks.map(([model, where]) => model.count({ where, transaction })));
  if (crossOemCounts.some(Boolean)) {
    throw new AppError('Records in this OEM are linked to another OEM or Outlet. Resolve those links before deleting.', 409);
  }

  const selections = await findIds(db.campaignSelectionChannel, 'campaignSelectionId', campaignScope);
  const selectionScope = { campaignSelectionChannelCampaignSelectionId: oneOf(selections) };
  const contents = await findIds(db.campaignContent, 'campaignContentID', selectionScope);
  const deletions = [
    [db.waBroadcastLog, broadcastScope],
    [db.whatsappStatistics, broadcastScope],
    [db.whatsappContentPost, broadcastScope],
    [db.whatsappBroadcastContnent, orgScope],
    [db.campaignContentPost, { campaignContentCampaignContentID: oneOf(contents) }],
    [db.campaignContent, selectionScope],
    [db.campaignSelectionChannel, campaignScope],
    [db.campaignComments, campaignScope],
    [db.campaignViewer, campaignScope],
    [db.analytics, { campaignDefinitionId: oneOf(campaigns) }],
    [db.socialAnalytics, { campaignId: oneOf(campaigns) }],
    [db.campaignTarget, { [Op.or]: [{ campaignDefinitionId: oneOf(campaigns) }, outletScope] }],
    [db.campaignDefinition, { campaignDefinitionId: oneOf(campaigns) }],
    [db.leadContact, { [Op.or]: [orgScope, { lead_id: oneOf(leads) }] }],
    [db.lead, orgScope],
    [db.invoiceDetails, { budget_id: oneOf(budgets) }],
    [db.budget, { ...ownership, budget_id: oneOf(budgets) }],
    [db.socialMediaPage, socialScope],
    [db.socialMediaConnection, outletScope],
    [db.socialInbox, orgScope],
    [db.socialPresence, outletScope],
    [db.subscription, orgScope],
  ];
  for (const [model, where] of deletions) {
    await model.destroy({ where, transaction });
  }

  await removeLoginRecords(userIds, transaction);
  const teamScope = { [Op.or]: [{ agencyAgencyId: oneOf(dealers) }, outletScope] };
  await db.team.destroy({ where: teamScope, transaction });
  await db.business.destroy({ where: outletScope, transaction });
  await db.businessDetails.destroy({ where: ownership, transaction });
  await db.organization.destroy({ where: { orgId: oneOf(outlets) }, transaction });
  await db.dealerDetails.destroy({ where: { ...ownership, id: oneOf(dealers) }, transaction });
  await db.region.destroy({ where: { ...ownership, region_id: oneOf(regions) }, transaction });
  await db.zone.destroy({ where: { ...ownership, zone_id: oneOf(zones) }, transaction });
  await oem.destroy({ transaction });
};
