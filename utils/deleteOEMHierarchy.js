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

  const protectedRecords = [
    ['budgets or invoices', db.budget, ownership],
    ['campaigns', db.campaignDefinition, outletScope],
    ['campaign targets', db.campaignTarget, outletScope],
    ['social connections', db.socialMediaConnection, outletScope],
    ['social inbox records', db.socialInbox, { orgId: oneOf(outlets) }],
    ['social presence records', db.socialPresence, outletScope],
    ['subscription records', db.subscription, { orgId: oneOf(outlets) }],
    ['leads', db.lead, { orgId: oneOf(outlets) }],
    ['lead contacts', db.leadContact, { orgId: oneOf(outlets) }],
    ['WhatsApp broadcasts', db.whatsappBroadcastContnent, { orgId: oneOf(outlets) }],
  ];
  const counts = await Promise.all(protectedRecords.map(async ([label, model, where]) =>
    [label, await model.count({ where, transaction })]));
  const blockers = counts.filter(([, count]) => count > 0);
  if (blockers.length) {
    throw new AppError('Permanent deletion is blocked by ' + blockers.map(([label, count]) => `${count} ${label}`).join(', ') + '.', 409);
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
