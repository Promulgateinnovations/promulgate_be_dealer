const db = require('../models');
const DealerDetails = db.dealerDetails;
const OEM = db.oem;
const Zone = db.zone;
const Region = db.region;
const AppError = require('../utils/appError');
const { Op } = require('sequelize');
const { createHierarchyAdmin } = require('../utils/hierarchyAdmin');
const pickFields = require('../utils/pickFields');
const { actorForDeletion, managesDealer, removeLoginRecords } = require('../utils/hierarchyDeletion');
const DEALER_FIELDS = [
  'oem_id', 'zone_id', 'region_id', 'dealerName', 'dealerCode', 'dealerDescription',
  'admin_name', 'admin_email', 'admin_phone', 'channeltype', 'channeltypestatus',
  'channelList', 'dealer_addr',
];



// CREATE dealer
exports.createDealer = async (req, res, next) => {
  let transaction;
  try {
    const { oem_id, zone_id, region_id } = req.body;
    if (!oem_id || !zone_id || !region_id) {
      return res.status(400).json({ status: 'fail', message: 'oem_id, zone_id, and region_id are required.' });
    }
    const [oem, zone, region] = await Promise.all([
      OEM.findByPk(oem_id), Zone.findByPk(zone_id), Region.findByPk(region_id),
    ]);
    if (!oem || !zone || !region || zone.oem_id !== oem_id || region.oem_id !== oem_id || region.zone_id !== zone_id) {
      return res.status(400).json({ status: 'fail', message: 'The selected OEM, Zone, and Region do not form a valid hierarchy.' });
    }
    if (oem.oem_status !== 'Active' || zone.zone_status !== 'ACTIVE' || region.region_status !== 'ACTIVE') {
      return res.status(409).json({ status: 'fail', message: 'A Dealer cannot be created under an inactive OEM, Zone, or Region.' });
    }
    const duplicateDealer = await DealerDetails.findOne({
      where: { region_id, dealerCode: req.body.dealerCode },
    });
    if (duplicateDealer) {
      return res.status(409).json({ status: 'fail', message: 'Dealer code already exists for this Region.' });
    }
    transaction = await db.sequelize.transaction();
    const dealer = await DealerDetails.create(pickFields(req.body, DEALER_FIELDS), { transaction });
    await createHierarchyAdmin({
      name: dealer.admin_name,
      email: dealer.admin_email,
      status: dealer.dealer_status,
      userType: 'Dealer',
      oemId: dealer.oem_id,
      zoneId: dealer.zone_id,
      regionId: dealer.region_id,
      dealerId: dealer.id,
      transaction,
    });
    await transaction.commit();
    res.status(201).json({ status: 'success', data: dealer });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};

// GET all dealers (optionally filtered by oem_id) with Zone and Region details
exports.getAllDealers = async (req, res, next) => {
  try {
    const { oem_id } = req.query;
    const condition = oem_id ? { oem_id } : {};

    const dealers = await DealerDetails.findAll({
      where: condition,
      include: [
        {
          model: db.oem,
          attributes: ['oem_id', 'oem_name', 'oem_code'],
          include: [
            {
              model: db.zone,
              attributes: ['zone_id', 'zone_name'],
              include: [
                {
                  model: db.region,
                  attributes: ['region_id', 'region_name']
                }
              ]
            }
          ]
        }
      ]
    });

    res.status(200).json({ status: 'success', data: dealers });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};



// GET a dealer by dealer ID
exports.getDealerById = async (req, res, next) => {
  try {
    const dealer = await DealerDetails.findByPk(req.params.id, {
      include: [{ 
        model: OEM,
        attributes: ['oem_id', 'oem_name', 'oem_code'] 
      }]
    });

    if (!dealer) return next(new AppError('Dealer not found', 404));

    res.status(200).json({ status: 'success', data: dealer });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// UPDATE a dealer
exports.updateDealer = async (req, res, next) => {
  try {
    const dealer = await DealerDetails.findByPk(req.params.id);
    if (!dealer) return next(new AppError('Dealer not found', 404));

    const oemId = req.body.oem_id || dealer.oem_id;
    const zoneId = req.body.zone_id || dealer.zone_id;
    const regionId = req.body.region_id || dealer.region_id;
    const parentChanged = oemId !== dealer.oem_id || zoneId !== dealer.zone_id || regionId !== dealer.region_id;
    if (parentChanged) {
      const [oem, zone, region] = await Promise.all([
        OEM.findByPk(oemId), Zone.findByPk(zoneId), Region.findByPk(regionId),
      ]);
      if (!oem || !zone || !region || zone.oem_id !== oemId || region.oem_id !== oemId || region.zone_id !== zoneId) {
        return res.status(400).json({ status: 'fail', message: 'The selected OEM, Zone, and Region do not form a valid hierarchy.' });
      }
      if (oem.oem_status !== 'Active' || zone.zone_status !== 'ACTIVE' || region.region_status !== 'ACTIVE') {
        return res.status(409).json({ status: 'fail', message: 'A Dealer cannot be reassigned under an inactive OEM, Zone, or Region.' });
      }
    }
    const targetCode = req.body.dealerCode || dealer.dealerCode;
    const duplicateDealer = await DealerDetails.findOne({
      where: { region_id: regionId, dealerCode: targetCode, id: { [Op.ne]: dealer.id } },
    });
    if (duplicateDealer) {
      return res.status(409).json({ status: 'fail', message: 'Dealer code already exists for this Region.' });
    }

    await dealer.update(pickFields(req.body, DEALER_FIELDS));
    res.status(200).json({ status: 'success', data: dealer });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// DELETE a dealer
exports.deleteDealer = async (req, res, next) => {
  let transaction;
  try {
    transaction = await db.sequelize.transaction();
    const actor = await actorForDeletion(req, transaction);
    const dealer = await DealerDetails.findByPk(req.params.id, { transaction });
    if (!dealer) {
      await transaction.rollback();
      return next(new AppError('Dealer not found', 404));
    }
    if (!managesDealer(actor, dealer)) throw new AppError('You do not have permission to delete this Dealer.', 403);

    const outlets = await db.organization.count({
      where: { agencyAgencyId: req.params.id },
      transaction,
    });
    if (outlets) {
      await transaction.rollback();
      return res.status(409).json({
        status: 'fail',
        message: `Permanent deletion is blocked by ${outlets} outlets.`,
        data: { dependencies: { outlets } },
      });
    }

    const logins = await db.user.findAll({ where: { agencyAgencyId: dealer.id }, transaction });
    if (logins.some(user => user.userType !== 'Dealer' || user.email.toLowerCase() !== dealer.admin_email?.toLowerCase() || user.userId === actor.userId)) {
      throw new AppError('Permanent deletion is blocked by linked users. Remove or reassign employees before deleting the Dealer.', 409);
    }
    await removeLoginRecords(logins.map(user => user.userId), transaction);
    await dealer.destroy({ transaction });
    await transaction.commit();

    res.status(200).json({ status: 'success', message: 'Dealer deleted successfully' });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};


// GET dealers by OEM ID, Zone ID, and Region ID
// This endpoint retrieves dealers based on the OEM ID, Zone ID, and Region ID.
exports.getDealersByOEMZoneRegion = async (req, res, next) => {
  try {
    const { oem_id, zone_id, region_id } = req.params;

    // Fetch dealers by OEM, Zone, and Region
    const dealers = await DealerDetails.findAll({
      where: { oem_id },
      include: [
        {
          model: Region,
          where: { region_id, oem_id },
          attributes: ['region_id', 'region_name', 'zone_id'],
          include: [
            {
              model: Zone,
              where: { zone_id, oem_id },
              attributes: ['zone_id', 'zone_name', 'oem_id'],
              include: [
                {
                  model: OEM,
                  where: { oem_id },
                  attributes: ['oem_id', 'oem_name', 'oem_code']
                }
              ]
            }
          ]
        }
      ]
    });

    if (!dealers || dealers.length === 0) {
      return res.status(200).json({ status: 'success', message: 'No dealers found for the specified OEM, Zone, and Region' });
    }

    res.status(200).json({ status: 'success', data: dealers });
  } catch (err) {
    next(err);
  }
};

exports.updateDealerStatus = async (req, res, next) => {
  let transaction;
  try {
    const { dealer_id } = req.params;
    const { dealer_status } = req.body;

    const dealerStatus = String(dealer_status || '').toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(dealerStatus)) {
      return res.status(400).json({
        status: 'fail',
        message: 'dealer_status must be ACTIVE or INACTIVE',
      });
    }

    transaction = await db.sequelize.transaction();
    const dealer = await DealerDetails.findByPk(dealer_id, { transaction });
    if (!dealer) {
      await transaction.rollback();
      return res.status(404).json({
        status: 'fail',
        message: 'Dealer not found',
      });
    }

    await dealer.update({ dealer_status: dealerStatus }, { transaction });
    const outlets = await db.organization.findAll({
      where: { agencyAgencyId: dealer.id }, attributes: ['orgId'], transaction, raw: true,
    });
    const outletIds = outlets.map((outlet) => outlet.orgId);
    const outletUpdateCount = outletIds.length ? await db.organization.update(
      { orgStatus: dealerStatus }, { where: { orgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    const userUpdateCount = await db.user.update(
      { userStatus: dealerStatus },
      { where: { agencyAgencyId: dealer.id }, transaction }
    );
    const outletUserUpdateCount = outletIds.length ? await db.user.update(
      { userStatus: dealerStatus }, { where: { organizationOrgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    await transaction.commit();

    res.status(200).json({
      status: 'success',
      message: 'Dealer status updated successfully',
      data: {
        id: dealer.id,
        dealer_status: dealer.dealer_status,
        users_updated: userUpdateCount[0],
        cascade: {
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



exports.getDealersByOEMID = async (req, res, next) => {
  try {
    const { oem_id } = req.params;

    const dealers = await DealerDetails.findAll({
      where: { oem_id },
      include: [
        {
          model: Zone,
          attributes: ['zone_name'],
        },
        {
          model: Region,
          attributes: ['region_name'],
        },
      ],
    });

    if (!dealers || dealers.length === 0) {
      return res.status(200).json({
        status: 'success',
        message: `No dealers found for OEM ID: ${oem_id}`,
      });
    }

    res.status(200).json({
      status: 'success',
      data: dealers,
    });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};
