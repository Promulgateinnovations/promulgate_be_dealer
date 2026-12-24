const db = require('../models');
const OEM = db.oem;
const users = db.user;
const AppError = require('../utils/appError');
const { Op } = require('sequelize');
const { createHierarchyAdmin } = require('../utils/hierarchyAdmin');
const pickFields = require('../utils/pickFields');
const { actorForDeletion, isPlatformAdmin, removeLoginRecords } = require('../utils/hierarchyDeletion');

const OEM_CREATE_FIELDS = [
  'oem_name', 'oem_code', 'oem_logo_url', 'oem_website_url', 'primary_contact_name',
  'primary_contact_email', 'primary_contact_phone', 'superuser_name', 'superuser_email',
  'superuser_phone', 'operating_country', 'time_zone', 'regions_states', 'hierarchy_level',
  'number_of_outlets', 'campaign_approval_workflow_id', 'campaign_strategy_template_id',
  'content_approval_role_id', 'channel_access', 'channels', 'analytics_enabled',
  'reporting_frequency', 'custom_kpis', 'oem_address', 'Operational_purview', 'onboarding',
  'onboarding_name',
];

// CREATE
exports.createOEM = async (req, res, next) => {
  let transaction;
  try {
    transaction = await db.sequelize.transaction();
    const newOEM = await OEM.create(pickFields(req.body, OEM_CREATE_FIELDS), { transaction });
    await createHierarchyAdmin({
      name: newOEM.superuser_name,
      email: newOEM.superuser_email,
      status: newOEM.oem_status,
      userType: 'OEM',
      oemId: newOEM.oem_id,
      transaction,
    });
    await transaction.commit();
    res.status(201).json({ status: 'success', data: newOEM });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};


// READ ALL
exports.getAllOEMs = async (req, res, next) => {
  try {
    const oems = await OEM.findAll();
    res.status(200).json({ status: 'success', data: oems });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// READ ONE
exports.getOEMById = async (req, res, next) => {
  try {
    const oem = await OEM.findByPk(req.params.id);
    if (!oem) return next(new AppError('OEM not found', 404));
    res.status(200).json({ status: 'success', data: oem });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// UPDATE
exports.updateOEM = async (req, res, next) => {
  try {
    const oem = await OEM.findByPk(req.params.id);
    if (!oem) return next(new AppError('OEM not found', 404));

    await oem.update(pickFields(req.body, OEM_CREATE_FIELDS));
    res.status(200).json({ status: 'success', data: oem });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// DELETE
exports.deleteOEM = async (req, res, next) => {
  let transaction;
  try {
    transaction = await db.sequelize.transaction();
    const actor = await actorForDeletion(req, transaction);
    if (!isPlatformAdmin(actor)) {
      throw new AppError('Only the platform administrator can delete an OEM.', 403);
    }
    const oem = await OEM.findByPk(req.params.id, { transaction });
    if (!oem) {
      await transaction.rollback();
      return next(new AppError('OEM not found', 404));
    }

    const dependencyModels = [
      ['zones', db.zone],
      ['regions', db.region],
      ['dealers', db.dealerDetails],
      ['budgets', db.budget],
      ['business details', db.businessDetails],
    ];
    const dependencyCounts = await Promise.all(
      dependencyModels.map(async ([label, model]) => [
        label,
        await model.count({ where: { oem_id: req.params.id }, transaction }),
      ])
    );
    const dependencies = dependencyCounts.filter(([, count]) => count > 0);
    if (dependencies.length) {
      await transaction.rollback();
      return res.status(409).json({
        status: 'fail',
        message: `Archive this OEM instead. Permanent deletion is blocked by: ${dependencies.map(([label, count]) => `${count} ${label}`).join(', ')}.`,
        data: { dependencies: Object.fromEntries(dependencies) },
      });
    }

    const logins = await users.findAll({ where: { oemId: req.params.id }, attributes: ['userId', 'email'], transaction });
    if (logins.some(isPlatformAdmin)) throw new AppError('The OEM is linked to the platform administrator and cannot be deleted.', 409);
    await removeLoginRecords(logins.map(user => user.userId), transaction);
    await oem.destroy({ transaction });
    await transaction.commit();
    res.status(200).json({ status: 'success', message: 'OEM deleted successfully' });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};

exports.updateOEMStatus = async (req, res, next) => {
  let transaction;
  try {
    const { oem_id } = req.params;
    const { status } = req.body;

    const normalizedOemStatus = String(status || '').toLowerCase() === 'active'
      ? 'Active'
      : String(status || '').toLowerCase() === 'inactive' ? 'Inactive' : null;
    if (!normalizedOemStatus) {
      return res.status(400).json({
        status: 'fail',
        message: 'status must be Active or Inactive',
      });
    }

    transaction = await db.sequelize.transaction();
    const oem = await OEM.findByPk(oem_id, { transaction });
    if (!oem) {
      await transaction.rollback();
      return res.status(404).json({ status: 'fail', message: 'OEM not found' });
    }

    const normalizedUserStatus = normalizedOemStatus.toUpperCase();
    await oem.update({ oem_status: normalizedOemStatus }, { transaction });

    const dealers = await db.dealerDetails.findAll({
      where: { oem_id },
      attributes: ['id'],
      transaction,
      raw: true,
    });
    const dealerIds = dealers.map((dealer) => dealer.id);
    const outlets = dealerIds.length ? await db.organization.findAll({
      where: { agencyAgencyId: { [Op.in]: dealerIds } },
      attributes: ['orgId'],
      transaction,
      raw: true,
    }) : [];
    const outletIds = outlets.map((outlet) => outlet.orgId);

    const zoneUpdateCount = await db.zone.update(
      { zone_status: normalizedUserStatus },
      { where: { oem_id }, transaction }
    );
    const regionUpdateCount = await db.region.update(
      { region_status: normalizedUserStatus },
      { where: { oem_id }, transaction }
    );
    const dealerUpdateCount = await db.dealerDetails.update(
      { dealer_status: normalizedUserStatus },
      { where: { oem_id }, transaction }
    );
    const outletUpdateCount = outletIds.length ? await db.organization.update(
      { orgStatus: normalizedUserStatus },
      { where: { orgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];

    // Update all users linked to this OEM
    const userUpdateCount = await users.update(
      { userStatus: normalizedUserStatus },
      { where: { oemId: oem_id }, transaction }
    );
    const outletUserUpdateCount = outletIds.length ? await users.update(
      { userStatus: normalizedUserStatus },
      { where: { organizationOrgId: { [Op.in]: outletIds } }, transaction }
    ) : [0];
    await transaction.commit();

    res.status(200).json({
      status: 'success',
      message: 'OEM and user statuses updated successfully',
      data: {
        oem_id: oem.oem_id,
        new_status: normalizedOemStatus,
        users_updated: userUpdateCount[0],
        cascade: {
          zones_updated: zoneUpdateCount[0],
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

exports.getOEMStatus = async (req, res, next) => {
  try {
    const { oem_id } = req.params;

    const oem = await OEM.findByPk(oem_id, {
      attributes: ['oem_id', 'oem_status']
    });

    if (!oem) {
      return res.status(404).json({
        status: 'fail',
        message: 'OEM not found',
      });
    }

    res.status(200).json({
      status: 'success',
      data: {
        oem_id: oem.oem_id,
        status: oem.oem_status
      }
    });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};
