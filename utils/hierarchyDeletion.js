const db = require('../models');
const AppError = require('./appError');
const { Op } = require('sequelize');

exports.actorForDeletion = async (req, transaction) => {
  const id = req.body?.actorUserId;
  const actor = typeof id === 'string' && await db.user.findOne({
    where: { userId: id, userStatus: 'ACTIVE' }, transaction,
  });
  if (!actor) throw new AppError('You do not have permission to delete this record.', 403);
  return actor;
};

exports.isPlatformAdmin = actor => actor.email === 'admin@promulgate.in';
exports.managesDealer = (actor, dealer) => Boolean(dealer) && (
  exports.isPlatformAdmin(actor) ||
  (actor.oemId === dealer.oem_id && (
    actor.userType === 'OEM' ||
    (actor.userType === 'Zone' && actor.zoneId === dealer.zone_id) ||
    (actor.userType === 'Region' && actor.regionId === dealer.region_id)
  ))
);

exports.isDealerAdmin = (actor, dealer) =>
  Boolean(dealer && actor.userType === 'Dealer' && actor.agencyAgencyId === dealer.id &&
    actor.email.toLowerCase() === dealer.admin_email?.toLowerCase());

exports.managesEmployees = (actor, dealer) => exports.isPlatformAdmin(actor) ||
  exports.managesDealer(actor, dealer) || exports.isDealerAdmin(actor, dealer);

exports.canDeleteOutlet = (actor, outlet, dealer) => exports.isPlatformAdmin(actor) ||
  (exports.isDealerAdmin(actor, dealer) && outlet.agencyAgencyId === dealer.id);

exports.isEmployee = (user, dealer) => !exports.isPlatformAdmin(user) &&
  !['OEM', 'Zone', 'Region', 'Dealer'].includes(user.userType) &&
  user.email.toLowerCase() !== dealer?.admin_email?.toLowerCase();

exports.removeLoginRecords = async (userIds, transaction) => {
  if (!userIds.length) return;
  const where = { userUserId: { [Op.in]: userIds } };
  const [campaigns, comments] = await Promise.all([
    db.campaignDefinition.count({ where, transaction }),
    db.campaignComments.count({ where, transaction }),
  ]);
  if (campaigns || comments) {
    throw new AppError('Permanent deletion is blocked by campaign records linked to this login. Disable the account instead.', 409);
  }
  await db.team.destroy({ where, transaction });
  await db.user.destroy({ where: { userId: { [Op.in]: userIds } }, transaction });
};
