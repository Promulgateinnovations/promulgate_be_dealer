const db = require('../models');
const moment = require('moment');
const AppError = require('../utils/appError');
const { Op } = require('sequelize');
const configs = require('../config/runtime');
const pickFields = require('../utils/pickFields');
const OUTLET_UPDATE_FIELDS = [
  'name', 'aliasName', 'orgUrl', 'orgSmPolicy', 'parent_company_name', 'outlet_address',
  'outlet_code', 'franchise_type', 'billing_responsibility', 'marketing_budget_allocation',
  'region_served',
];

const Organization = db.organization;
const SocialMediaConnection = db.socialMediaConnection;

/**
 * funtion to check if the payload of the get request holds any of the below mentioned property
 * @param {*} req
 * @param {*} res
 * @param {*} next
 */


exports.checkGetBody = (req, res, next) => {
  if (
    !req.body.name &&
    !req.body.aliasName &&
    !req.body.orgUrl &&
    !req.body.orgId
  ) {
    next(new AppError('Missing OrgName or AliasName1 or Url', 200));
  }
  next();
};

/**
 * funtion to check if the payload of the get request holds all of the below mentioned property
 * @param {Object} req
 * @param {Object} res
 * @param {Object} next
 */


exports.checkPostBody = (req, res, next) => {
  if (!req.body.name || !req.body.aliasName || !req.body.orgUrl) {
    return next(new AppError('Missing OrgName, AliasName, or URL.', 400));
  }
  return next();
};

/**
 * Function to create organization into the Database
 * @param {object} req
 * @param {object} res
 * @param {object} next
 */


exports.createOrgDetails = async (req, res, next) => {
  const dealerId = req.body.agencyId;
  if (!dealerId) {
    return res.status(400).json({ status: 'fail', message: 'agencyId (Dealer ID) is required.' });
  }

  try {
    const dealer = await db.dealerDetails.findByPk(dealerId);
    if (!dealer) {
      return res.status(400).json({ status: 'fail', message: 'The selected Dealer does not exist.' });
    }
    const [oem, zone, region] = await Promise.all([
      db.oem.findByPk(dealer.oem_id),
      db.zone.findByPk(dealer.zone_id),
      db.region.findByPk(dealer.region_id),
    ]);
    const hierarchyValid = oem && zone && region
      && zone.oem_id === dealer.oem_id
      && region.oem_id === dealer.oem_id
      && region.zone_id === dealer.zone_id;
    if (!hierarchyValid) {
      return res.status(409).json({ status: 'fail', message: 'The selected Dealer has an invalid OEM, Zone, or Region hierarchy.' });
    }
    if (oem.oem_status !== 'Active' || zone.zone_status !== 'ACTIVE'
      || region.region_status !== 'ACTIVE' || dealer.dealer_status !== 'ACTIVE') {
      return res.status(409).json({ status: 'fail', message: 'An Outlet cannot be created under an inactive hierarchy.' });
    }
  } catch (err) {
    return next(new AppError(err.message, 500));
  }

  let transaction;
  try {
    transaction = await db.sequelize.transaction();
    const duplicateOutlet = await Organization.findOne({
      where: { agencyAgencyId: dealerId, outlet_code: req.body.outlet_code },
      transaction,
    });
    if (duplicateOutlet) {
      await transaction.rollback();
      return res.status(409).json({ status: 'fail', message: 'Outlet code already exists for this Dealer.' });
    }
    const foundUser = await db.user.findByPk(req.body.userId, { transaction });
    if (!foundUser) {
      await transaction.rollback();
      return res.status(400).json({ status: 'fail', message: 'The Outlet administrator user does not exist.' });
    }
    if (foundUser.agencyAgencyId !== dealerId) {
      await transaction.rollback();
      return res.status(403).json({ status: 'fail', message: 'The selected user does not belong to this Dealer.' });
    }

    const organization = await Organization.create({
      name: req.body.name,
      aliasName: req.body.aliasName,
      orgUrl: req.body.orgUrl,
      orgSmPolicy: req.body.orgSmPolicy,
      orgStatus: req.body.orgStatus,
      agencyAgencyId: dealerId,
      parent_company_name: req.body.parent_company_name,
      outlet_address: req.body.outlet_address,
      outlet_code: req.body.outlet_code,
      franchise_type: req.body.franchise_type,
      billing_responsibility: req.body.billing_responsibility,
      marketing_budget_allocation: req.body.marketing_budget_allocation,
      region_served: req.body.region_served,
    }, { transaction });

    await db.team.create({
      userUserId: foundUser.userId,
      agencyAgencyId: dealerId,
      organizationOrgId: organization.orgId,
      roleRoleId: 1,
    }, { transaction });

    await transaction.commit();
    res.status(201).json({ status: 'success', data: { orgId: organization.orgId } });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message || 'Unable to create Outlet.', 500));
  }
};

/**
 * Function to create organization into the Database
 * @param {object} req
 * @param {object} res
 * @param {object} next
 */


exports.createWhatsappDetails = async (req, res, next) => {
  // Save WhatsApp Connection in the database
  const socialMediaConnections = await db.socialMediaConnection.create({
    name: 'WhatsApp',
    socialMediaType: 'PAID',
    socialMediaHandle: `${req.body.phoneNumberId}:${req.body.whatsappBusinesAccountId}`,
    password:
      'EAATZARSkxJXIBO4pDwZCfh1IRHKVOuGk9yDkIqfZAmea2bJkMSZALQTcrKGzZCpfVD79S9QYC6MfkKPu9PZCZC3m0bJOtUtmYtA3OWaS5458jYt4GaTJmMPAbdXKec7loigcAAeixKakb1fL7Ifslvt9IlUb3rZCZAYX1ZATZCPmjEVUjSrBRrbMWvdC3zOZCZByWcS6c',
    tokenExpiry: moment().endOf('year'),
    status: 'ACTIVE',
    isConfigured: 1,
    organizationOrgId: req.body.orgId,
  });
  if (socialMediaConnections) {
    const socialMediapages = await db.socialMediaPage.create({
      socialMediaConnectionSocalMediaConnectionId:
        socialMediaConnections.socalMediaConnectionId,
      url: `${req.body.phoneNumberId}:${req.body.whatsappBusinesAccountId}`,
      password:
        'EAATZARSkxJXIBO4pDwZCfh1IRHKVOuGk9yDkIqfZAmea2bJkMSZALQTcrKGzZCpfVD79S9QYC6MfkKPu9PZCZC3m0bJOtUtmYtA3OWaS5458jYt4GaTJmMPAbdXKec7loigcAAeixKakb1fL7Ifslvt9IlUb3rZCZAYX1ZATZCPmjEVUjSrBRrbMWvdC3zOZCZByWcS6c',
      description: 'Whatsapp Connection Credentials',
      title: 'WhatsApp',
    });
    res.send({
      status: 'success',
      message: 'WhatsApp Connection Added Succesfully',
    });
  } else {
    next(
      new AppError(
        'Some error occurred while creating the Whatsapp Connection.',
        200
      )
    );
  }
};

exports.getNewConnectionDetails = async (req, res, next) => {
  const { orgId, from } = req.body;
  SocialMediaConnection.findOne({
    where: { organizationOrgId: orgId, name: from },
  })
    .then((data) => {
      if (data) {
        res.send({
          status: 'success',
          data: data,
        });
      } else {
        next(new AppError('No Record Found', 200));
      }
    })
    .catch((err) => {
      next(new AppError(`Error retrieving ${from} Connection`, 200));
    });
};

exports.updateWhatsappDetails = async (req, res, next) => {
  const { whatsapp_connection_id } = req.body;
  try {
    const foundItem = await db.socialMediaConnection.findOne({
      where: { socalMediaConnectionId: whatsapp_connection_id },
    });
    if (!foundItem) {
      next(new AppError('No Record Found', 200));
    } else {
      try {
        const updateRecord = await db.socialMediaConnection.update(
          {
            socialMediaHandle: `${req.body.phone_number_id}:${req.body.Whatsapp_busines_account_id}:${req.body.status}`,
          },
          {
            returning: true,
            where: { socalMediaConnectionId: whatsapp_connection_id },
          }
        );
        const updateSocialMediaPageData = await db.socialMediaPage.update(
          {
            url: `${req.body.phone_number_id}:${req.body.Whatsapp_busines_account_id}:${req.body.status}`,
          },
          {
            returning: true,
            where: {
              socialMediaConnectionSocalMediaConnectionId:
                whatsapp_connection_id,
            },
          }
        );
        res.send({
          status: 'success',
          message: 'WhatsApp Connection Updated Succesfully',
        });
      } catch (err) {
        next(new AppError(err.message, 200));
      }
    }
  } catch (err) {
    next(new AppError(err.message, 200));
  }
};

exports.createNewConnectionDetails = async (req, res, next) => {
  if (req.body.form_source == 'connect_google_reviews') {
    // Save Google Review Connection in the database
    const socialMediaConnections = await db.socialMediaConnection.create({
      name: 'Google Reviews',
      socialMediaType: 'PAID',
      socialMediaHandle: `${req.body.googlePlaceName}:${req.body.googlePlaceId}`,
      password: configs.YOUTUBE_API_KEY,
      tokenExpiry: moment().endOf('year'),
      status: 'ACTIVE',
      isConfigured: 1,
      organizationOrgId: req.body.orgId,
    });
    if (socialMediaConnections) {
      const socialMediapages = await db.socialMediaPage.create({
        socialMediaConnectionSocalMediaConnectionId:
          socialMediaConnections.socalMediaConnectionId,
        url: `${req.body.googlePlaceName}:${req.body.googlePlaceId}`,
        password: configs.YOUTUBE_API_KEY,
        description: 'Google Review Connection Credentials',
        title: 'Google Reviews',
      });
      res.send({
        status: 'success',
        message: 'Google Review Connection Added Succesfully',
      });
    } else {
      next(
        new AppError(
          'Some error occurred while creating the Google Review Connection.',
          200
        )
      );
    }
  }
};

exports.updateNewConnectionDetails = async (req, res, next) => {
  const { google_reviews_connection_id, form_source } = req.body;
  if (form_source == 'connect_google_reviews') {
    try {
      const foundItem = await db.socialMediaConnection.findOne({
        where: { socalMediaConnectionId: google_reviews_connection_id },
      });
      if (!foundItem) {
        next(new AppError('No Record Found', 200));
      } else {
        try {
          const updateRecord = await db.socialMediaConnection.update(
            {
              socialMediaHandle: `${req.body.googlePlaceName}:${req.body.googlePlaceId}`,
            },
            {
              returning: true,
              where: { socalMediaConnectionId: google_reviews_connection_id },
            }
          );
          const updateSocialMediaPageData = await db.socialMediaPage.update(
            { url: `${req.body.googlePlaceName}:${req.body.googlePlaceId}` },
            {
              returning: true,
              where: {
                socialMediaConnectionSocalMediaConnectionId:
                  google_reviews_connection_id,
              },
            }
          );
          res.send({
            status: 'success',
            message: 'Google Reviews Connection Updated Succesfully',
          });
        } catch (err) {
          next(new AppError(err.message, 200));
        }
      }
    } catch (err) {
      next(new AppError(err.message, 200));
    }
  }
};

/**
 * Function to find the organizatin by org_Id
 * @param {object} req
 * @param {object} res
 * @param {object} next
 */

exports.findById = (req, res, next) => {
  const { orgId } = req.body;
  Organization.findByPk(orgId)
    .then((data) => {
      if (data) {
        res.send({
          status: 'success',
          data: data,
        });
      } else {
        next(new AppError('No Record Found', 200));
      }
    })
    .catch((err) => {
      next(new AppError(`Error retrieving Organization`, 200));
    });
};

/**
 * Function to find the organizatin based on the payload
 * @param {object} req
 * @param {object} res
 * @param {object} next
 */


exports.findOneByAnyColumn = (req, res, next) => {
  const { orgId, aliasName, name, orgUrl } = req.body;
  let condition = '';

  switch (Object.keys(req.body)[0]) {
    case 'Name':
      condition = name ? { name: name } : null;
      break;
    case 'AliasName':
      condition = aliasName ? { aliasName: aliasName } : null;
      break;
    case 'orgId':
      condition = orgId ? { orgId: orgId } : null;
      break;
    case 'OrgUrl':
      condition = orgUrl ? { orgUrl: orgUrl } : null;
      break;
  }

  if (!condition) {
    next(
      new AppError(
        'Please provide Org_id or name or Alias Name to retrieve data',
        200
      )
    );
  } else {
    Organization.findOne({ where: condition })
      .then((data) => {
        if (data) {
          res.send({
            status: 'success',
            data: data,
          });
        } else {
          next(new AppError('No Record Found', 200));
        }
      })
      .catch((err) => {
        next(new AppError(`Error retrieving Organization`, 200));
      });
  }
};

/**
 * Function to update Organization Information
 * @param {*} req
 * @param {*} res
 * @param {*} next
 */


exports.updateOrgDetails = async (req, res, next) => {
  const { orgId } = req.body;
  try {
    const foundItem = await db.organization.findOne({ where: { orgId } });
    if (!foundItem) {
      return next(new AppError('Outlet not found', 404));
    } else {
      try {
        if (req.body.outlet_code) {
          const duplicateOutlet = await db.organization.findOne({
            where: {
              agencyAgencyId: foundItem.agencyAgencyId,
              outlet_code: req.body.outlet_code,
              orgId: { [Op.ne]: orgId },
            },
          });
          if (duplicateOutlet) {
            return res.status(409).json({ status: 'fail', message: 'Outlet code already exists for this Dealer.' });
          }
        }
        await db.organization.update(pickFields(req.body, OUTLET_UPDATE_FIELDS), {
          returning: true,
          where: { orgId },
        });
        res.send({
          status: 'success',
          message: 'Organization Updated Succesfully',
        });
      } catch (err) {
        next(new AppError(err.message, 500));
      }
    }
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

exports.updateOrganizationStatus = async (req, res, next) => {
  let transaction;
  try {
    const status = String(req.body.orgStatus || '').toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(status)) {
      return res.status(400).json({ status: 'fail', message: 'orgStatus must be ACTIVE or INACTIVE.' });
    }
    transaction = await db.sequelize.transaction();
    const organization = await Organization.findByPk(req.params.id, { transaction });
    if (!organization) {
      await transaction.rollback();
      return next(new AppError('Outlet not found', 404));
    }

    await organization.update({ orgStatus: status }, { transaction });
    const userUpdateCount = await db.user.update(
      { userStatus: status },
      { where: { organizationOrgId: req.params.id }, transaction }
    );
    await transaction.commit();
    res.status(200).json({ status: 'success', message: `Outlet ${status === 'ACTIVE' ? 'restored' : 'archived'} successfully.`, data: { ...organization.toJSON(), users_updated: userUpdateCount[0] } });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, 500));
  }
};

exports.deleteOrganization = async (req, res, next) => {
  let transaction;
  try {
    const { actorForDeletion, canDeleteOutlet, isPlatformAdmin } = require('../utils/hierarchyDeletion');
    transaction = await db.sequelize.transaction();
    const actor = await actorForDeletion(req, transaction);
    const organization = await Organization.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!organization) {
      await transaction.rollback();
      return next(new AppError('Outlet not found', 404));
    }
    const dealer = !isPlatformAdmin(actor) && organization.agencyAgencyId
      ? await db.dealerDetails.findByPk(organization.agencyAgencyId, { transaction }) : null;
    if (!canDeleteOutlet(actor, organization, dealer)) {
      throw new AppError('You do not have permission to delete this Outlet.', 403);
    }

    const dependencyModels = [
      ['campaigns', db.campaignDefinition, { organizationOrgId: req.params.id }],
      ['campaign targets', db.campaignTarget, { organizationOrgId: req.params.id }],
      ['linked login accounts', db.user, { organizationOrgId: req.params.id }],
      ['social connections', db.socialMediaConnection, { organizationOrgId: req.params.id }],
      ['business records', db.business, { organizationOrgId: req.params.id }],
    ];
    const dependencyCounts = await Promise.all(dependencyModels.map(async ([label, model, where]) => [
      label,
      await model.count({ where, transaction }),
    ]));
    const dependencies = dependencyCounts.filter(([, count]) => count > 0);
    if (dependencies.length) {
      await transaction.rollback();
      return res.status(409).json({
        status: 'fail',
        message: `Permanent deletion is blocked by: ${dependencies.map(([label, count]) => `${count} ${label}`).join(', ')}.`,
        data: { dependencies: Object.fromEntries(dependencies) },
      });
    }

    await db.team.destroy({ where: { organizationOrgId: organization.orgId }, transaction });
    await organization.destroy({ transaction });
    await transaction.commit();
    res.status(200).json({ status: 'success', message: 'Outlet deleted successfully.' });
  } catch (err) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(new AppError(err.message, err.statusCode || 500));
  }
};

exports.login = async (req, res, next) => {
  const { email } = req.body;
  try {
    const foundItem = await db.user.findOne({ where: { email } });
    if (!foundItem) {
      db.user
        .create({
          firstName: '',
          lastName: '',
          userName: '',
          email,
          password: '',
          userStatus: '',
          organizationOrgId: '',
          roleRoleId: '',
        })
        .then((userData) => {
          res.send({
            status: 'success',
            data: {
              orgId: null,
              userId: userData.userId,
              roleId: userData.roleRoleId || null,
            },
          });
        })
        .catch((err) => {
          console.log('errrr=>');
          console.log(err.message);
          res.send({
            message: err.message,
          });
        });
    } else {
      res.send({
        status: 'success',
        data: {
          orgId: foundItem.organizationOrgId,
          userId: foundItem.userId,
          roleId: foundItem.roleRoleId,
        },
      });
    }
  } catch (err) {
    next(new AppError(err.message, 200));
  }
};

exports.getOrganizationLists = (req, res) => {
  const { agencyId, userId } = req.body;
  Organization.findAll({
    where: {
      agencyAgencyId: agencyId,
    },
    attributes: ['name', 'orgId'],
    include: [
      {
        model: db.team,
        as: 'teams',
        where: [
          {
            userUserId: userId,
          },
        ],
      },
    ],
  }).then((organizationList) => {
    res.send({
      status: 'success',
      data: organizationList,
    });
  });
};


exports.getOrganizationListsbyAgyID = (req, res) => {
  const { agencyId } = req.body;
  Organization.findAll({
    where: {
      agencyAgencyId: agencyId,
    },
    attributes: ['agencyAgencyId','orgId','name','orgStatus']

  }).then((organizationList) => {
    res.send({
      status: 'success',
      data: organizationList,
    });
  });
};
