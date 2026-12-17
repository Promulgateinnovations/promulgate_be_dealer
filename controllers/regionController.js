const db = require('../models');
const Region = db.region;
const Zone = db.zone;
const OEM = db.oem;
const AppError = require('../utils/appError');
const { Op } = require('sequelize');
const { createHierarchyAdmin } = require('../utils/hierarchyAdmin');
const pickFields = require('../utils/pickFields');
const REGION_FIELDS = ['oem_id', 'zone_id', 'region_name', 'region_code', 'admin_email', 'admin_name', 'admin_phone', 'region_desp', 'region_addr'];

// CREATE
exports.createRegion = async (req, res, next) => {
  let transaction;
  try {
    const { oem_id, zone_id } = req.body;
    if (!oem_id || !zone_id) {
      return res.status(400).json({ status: 'fail', message: 'oem_id and zone_id are required.' });
    }
    const [oem, zone] = await Promise.all([
      OEM.findByPk(oem_id),
      Zone.findByPk(zone_id),
    ]);
    if (!oem || !zone || zone.oem_id !== oem_id) {
      return res.status(400).json({ status: 'fail', message: 'The selected Zone does not belong to the selected OEM.' });
    }
    if (oem.oem_status !== 'Active' || zone.zone_status !== 'ACTIVE') {
      return res.status(409).json({ status: 'fail', message: 'A Region cannot be created under an inactive OEM or Zone.' });
    }
    const duplicateRegion = await Region.findOne({
      where: { zone_id, region_code: req.body.region_code },
    });
    if (duplicateRegion) {
      return res.status(409).json({ status: 'fail', message: 'Region code already exists for this Zone.' });
    }
    transaction = await db.sequelize.transaction();
    const newRegion = await Region.create(pickFields(req.body, REGION_FIELDS), { transaction });
    await createHierarchyAdmin({
      name: newRegion.admin_name,
      email: newRegion.admin_email,
      status: newRegion.region_status,
      userType: 'Region',
      oemId: newRegion.oem_id,
      zoneId: newRegion.zone_id,
      regionId: newRegion.region_id,
      transaction,
    });
    await transaction.commit();
    res.status(201).json({ status: 'success', data: newRegion });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};

// READ ALL
exports.getAllRegions = async (req, res, next) => {
  try {
    const regions = await Region.findAll({ include: db.zone });
    res.status(200).json({ status: 'success', data: regions });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// READ ONE
exports.getRegionById = async (req, res, next) => {
  try {
    const region = await Region.findByPk(req.params.id, { include: db.zone });
    if (!region) return next(new AppError('Region not found', 404));
    res.status(200).json({ status: 'success', data: region });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// UPDATE
exports.updateRegion = async (req, res, next) => {
  try {
    const region = await Region.findByPk(req.params.id);
    if (!region) return next(new AppError('Region not found', 404));

    const oemId = req.body.oem_id || region.oem_id;
    const zoneId = req.body.zone_id || region.zone_id;
    const parentChanged = oemId !== region.oem_id || zoneId !== region.zone_id;
    if (parentChanged) {
      const [oem, zone] = await Promise.all([OEM.findByPk(oemId), Zone.findByPk(zoneId)]);
      if (!oem || !zone || zone.oem_id !== oemId) {
        return res.status(400).json({ status: 'fail', message: 'The selected Zone does not belong to the selected OEM.' });
      }
      if (oem.oem_status !== 'Active' || zone.zone_status !== 'ACTIVE') {
        return res.status(409).json({ status: 'fail', message: 'A Region cannot be reassigned under an inactive OEM or Zone.' });
      }
    }
    const targetCode = req.body.region_code || region.region_code;
    const duplicateRegion = await Region.findOne({
      where: { zone_id: zoneId, region_code: targetCode, region_id: { [Op.ne]: region.region_id } },
    });
    if (duplicateRegion) {
      return res.status(409).json({ status: 'fail', message: 'Region code already exists for this Zone.' });
    }

    await region.update(pickFields(req.body, REGION_FIELDS));
    res.status(200).json({ status: 'success', data: region });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

exports.updateRegionStatus = async (req, res, next) => {
  let transaction;
  try {
    const regionStatus = String(req.body.region_status || '').toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(regionStatus)) {
      return res.status(400).json({ status: 'fail', message: 'region_status must be ACTIVE or INACTIVE.' });
    }

    transaction = await db.sequelize.transaction();
    const region = await Region.findByPk(req.params.id, { transaction });
    if (!region) {
      await transaction.rollback();
      return res.status(404).json({ status: 'fail', message: 'Region not found' });
    }

    await region.update({ region_status: regionStatus }, { transaction });
    const dealers = await db.dealerDetails.findAll({
      where: { region_id: region.region_id }, attributes: ['id'], transaction, raw: true,
    });
    const dealerIds = dealers.map((dealer) => dealer.id);
    const outlets = dealerIds.length ? await db.organization.findAll({
      where: { agencyAgencyId: { [Op.in]: dealerIds } }, attributes: ['orgId'], transaction, raw: true,
    }) : [];
    const outletIds = outlets.map((outlet) => outlet.orgId);
    const dealerUpdateCount = await db.dealerDetails.update(
      { dealer_status: regionStatus }, { where: { region_id: region.region_id }, transaction }
    );
    const outletUpdateCount = outletIds.length ? await db.organization.update(
      { orgStatus: regionStatus }, { where: { orgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    const userUpdateCount = await db.user.update(
      { userStatus: regionStatus },
      { where: { regionId: region.region_id }, transaction }
    );
    const outletUserUpdateCount = outletIds.length ? await db.user.update(
      { userStatus: regionStatus }, { where: { organizationOrgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    await transaction.commit();

    res.status(200).json({
      status: 'success',
      message: `Region ${regionStatus === 'ACTIVE' ? 'restored' : 'archived'} successfully.`,
      data: {
        ...region.toJSON(),
        users_updated: userUpdateCount[0],
        cascade: {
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
exports.deleteRegion = async (req, res, next) => {
  let transaction;
  try {
    transaction = await db.sequelize.transaction();
    const region = await Region.findByPk(req.params.id, { transaction });
    if (!region) {
      await transaction.rollback();
      return next(new AppError('Region not found', 404));
    }
    if (region.region_status !== 'INACTIVE') {
      await transaction.rollback();
      return res.status(409).json({ status: 'fail', message: 'Archive the Region before permanently deleting it.' });
    }
    const dealers = await db.dealerDetails.count({ where: { region_id: req.params.id }, transaction });
    if (dealers) {
      await transaction.rollback();
      return res.status(409).json({
        status: 'fail',
        message: `Permanent deletion is blocked by ${dealers} dealers.`,
        data: { dependencies: { dealers } },
      });
    }
    await region.destroy({ transaction });
    await transaction.commit();
    res.status(200).json({ status: 'success', message: 'Region deleted successfully' });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, 500));
  }
};


exports.getRegionsByOEMAndZone = async (req, res, next) => {
  try {
    const { oem_id, zone_id } = req.params;

    // Fetch regions by both oem_id and zone_id
    const regions = await Region.findAll({
      where: {
        oem_id,
        zone_id
      },
      include: [
        {
          model: OEM,
          attributes: ['oem_id', 'oem_name', 'oem_code']
        },
        {
          model: Zone,
          attributes: ['zone_id', 'zone_name', 'zone_code']
        }
      ]
    });

    if (!regions || regions.length === 0) {
      return res.status(200).json({ status: 'success', message: 'No regions found for this OEM and Zone' });
    }

    res.status(200).json({ status: 'success', data: regions });
  } catch (err) {
    next(err);
  }
};


exports.getRegionsByOEM = async (req, res, next) => {
  try {
    const { oem_id } = req.params;

    // Fetch all regions for the given OEM
    const regions = await Region.findAll({
      where: { oem_id },
      attributes: ['region_id', 'region_name', 'region_code','region_desp', 'region_addr','oem_id', 'zone_id','admin_email', 'admin_name', 'admin_phone', 'region_status'],
      include: [
        {
          model: Zone,
          attributes: ['zone_id', 'zone_name', 'zone_code']
        }
      ]
      
    });

    if (!regions || regions.length === 0) {
      return res.status(200).json({ status: 'success', message: 'No regions found for the specified OEM' });
    }

    res.status(200).json({ status: 'success', data: regions });
  } catch (err) {
    next(err);
  }
};
