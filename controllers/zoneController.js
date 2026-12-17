const db = require('../models');
const Zone = db.zone;
const AppError = require('../utils/appError');
const { Op } = require('sequelize');
const { createHierarchyAdmin } = require('../utils/hierarchyAdmin');
const pickFields = require('../utils/pickFields');
const ZONE_FIELDS = ['oem_id', 'zone_name', 'zone_code', 'admin_email', 'zoneDescription', 'admin_name', 'admin_phone', 'zone_addr'];

// CREATE
exports.createZone = async (req, res, next) => {
  let transaction;
  try {
    if (!req.body.oem_id) {
      return res.status(400).json({ status: 'fail', message: 'oem_id is required.' });
    }
    const oem = await db.oem.findByPk(req.body.oem_id);
    if (!oem) {
      return res.status(400).json({ status: 'fail', message: 'The selected OEM does not exist.' });
    }
    if (oem.oem_status !== 'Active') {
      return res.status(409).json({ status: 'fail', message: 'A Zone cannot be created under an inactive OEM.' });
    }
    const duplicateZone = await Zone.findOne({
      where: { oem_id: req.body.oem_id, zone_code: req.body.zone_code },
    });
    if (duplicateZone) {
      return res.status(409).json({ status: 'fail', message: 'Zone code already exists for this OEM.' });
    }
    transaction = await db.sequelize.transaction();
    const newZone = await Zone.create(pickFields(req.body, ZONE_FIELDS), { transaction });
    await createHierarchyAdmin({
      name: newZone.admin_name,
      email: newZone.admin_email,
      status: newZone.zone_status,
      userType: 'Zone',
      oemId: newZone.oem_id,
      zoneId: newZone.zone_id,
      transaction,
    });
    await transaction.commit();
    res.status(201).json({ status: 'success', data: newZone });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};

// READ ALL
exports.getAllZones = async (req, res, next) => {
  try {
    const zones = await Zone.findAll({ include: db.oem });
    res.status(200).json({ status: 'success', data: zones });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// READ ONE
exports.getZoneById = async (req, res, next) => {
  try {
    const zone = await Zone.findByPk(req.params.id, { include: db.oem });
    if (!zone) return next(new AppError('Zone not found', 404));
    res.status(200).json({ status: 'success', data: zone });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// UPDATE
exports.updateZone = async (req, res, next) => {
  try {
    const zone = await Zone.findByPk(req.params.id);
    if (!zone) return next(new AppError('Zone not found', 404));

    if (req.body.oem_id && req.body.oem_id !== zone.oem_id) {
      const oem = await db.oem.findByPk(req.body.oem_id);
      if (!oem) {
        return res.status(400).json({ status: 'fail', message: 'The selected OEM does not exist.' });
      }
      if (oem.oem_status !== 'Active') {
        return res.status(409).json({ status: 'fail', message: 'A Zone cannot be reassigned to an inactive OEM.' });
      }
    }
    const targetOemId = req.body.oem_id || zone.oem_id;
    const targetCode = req.body.zone_code || zone.zone_code;
    const duplicateZone = await Zone.findOne({
      where: { oem_id: targetOemId, zone_code: targetCode, zone_id: { [Op.ne]: zone.zone_id } },
    });
    if (duplicateZone) {
      return res.status(409).json({ status: 'fail', message: 'Zone code already exists for this OEM.' });
    }

    await zone.update(pickFields(req.body, ZONE_FIELDS));
    res.status(200).json({ status: 'success', data: zone });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

exports.updateZoneStatus = async (req, res, next) => {
  let transaction;
  try {
    const zoneStatus = String(req.body.zone_status || '').toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(zoneStatus)) {
      return res.status(400).json({ status: 'fail', message: 'zone_status must be ACTIVE or INACTIVE.' });
    }

    transaction = await db.sequelize.transaction();
    const zone = await Zone.findByPk(req.params.id, { transaction });
    if (!zone) {
      await transaction.rollback();
      return res.status(404).json({ status: 'fail', message: 'Zone not found' });
    }

    await zone.update({ zone_status: zoneStatus }, { transaction });
    const dealers = await db.dealerDetails.findAll({
      where: { zone_id: zone.zone_id }, attributes: ['id'], transaction, raw: true,
    });
    const dealerIds = dealers.map((dealer) => dealer.id);
    const outlets = dealerIds.length ? await db.organization.findAll({
      where: { agencyAgencyId: { [Op.in]: dealerIds } }, attributes: ['orgId'], transaction, raw: true,
    }) : [];
    const outletIds = outlets.map((outlet) => outlet.orgId);
    const regionUpdateCount = await db.region.update(
      { region_status: zoneStatus }, { where: { zone_id: zone.zone_id }, transaction }
    );
    const dealerUpdateCount = await db.dealerDetails.update(
      { dealer_status: zoneStatus }, { where: { zone_id: zone.zone_id }, transaction }
    );
    const outletUpdateCount = outletIds.length ? await db.organization.update(
      { orgStatus: zoneStatus }, { where: { orgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    const userUpdateCount = await db.user.update(
      { userStatus: zoneStatus },
      { where: { zoneId: zone.zone_id }, transaction }
    );
    const outletUserUpdateCount = outletIds.length ? await db.user.update(
      { userStatus: zoneStatus }, { where: { organizationOrgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    await transaction.commit();

    res.status(200).json({
      status: 'success',
      message: `Zone ${zoneStatus === 'ACTIVE' ? 'restored' : 'archived'} successfully.`,
      data: {
        ...zone.toJSON(),
        users_updated: userUpdateCount[0],
        cascade: {
          regions_updated: regionUpdateCount[0],
          dealers_updated: dealerUpdateCount[0],
          outlets_updated: outletUpdateCount[0],
          outlet_users_updated: outletUserUpdateCount[0],
        },
      },
    });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, 500));
  }
};

// DELETE
exports.deleteZone = async (req, res, next) => {
  let transaction;
  try {
    transaction = await db.sequelize.transaction();
    const zone = await Zone.findByPk(req.params.id, { transaction });
    if (!zone) {
      await transaction.rollback();
      return next(new AppError('Zone not found', 404));
    }
    if (zone.zone_status !== 'INACTIVE') {
      await transaction.rollback();
      return res.status(409).json({ status: 'fail', message: 'Archive the Zone before permanently deleting it.' });
    }

    const [regions, dealers] = await Promise.all([
      db.region.count({ where: { zone_id: req.params.id }, transaction }),
      db.dealerDetails.count({ where: { zone_id: req.params.id }, transaction }),
    ]);
    if (regions || dealers) {
      await transaction.rollback();
      return res.status(409).json({
        status: 'fail',
        message: `Permanent deletion is blocked by: ${regions} regions, ${dealers} dealers.`,
        data: { dependencies: { regions, dealers } },
      });
    }

    await zone.destroy({ transaction });
    await transaction.commit();
    res.status(200).json({ status: 'success', message: 'Zone deleted successfully' });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, 500));
  }
};
 

// GET all dealers by OEM ID, Zone ID, and Region ID

exports.getZonesByOEM = async (req, res, next) => {
  try {
    const { oem_id } = req.params;

    // Fetch all zones for the given OEM
    const zones = await Zone.findAll({
      where: { oem_id },
      attributes: ['zone_id', 'zone_name', 'zone_code', 'oem_id','zoneDescription', 'admin_email', 'admin_name', 'admin_phone', 'zone_status','zone_addr'],
    });

    if (!zones || zones.length === 0) {
      return res.status(200).json({ status: 'success', message: 'No zones found for the specified OEM' });
    }

    res.status(200).json({ status: 'success', data: zones });
  } catch (err) {
    next(err);
  }
};

