const db = require('../models');

const defaultPasswordFor = (name) => `${String(name || '').replace(/\s+/g, '')}@1234`;

exports.createHierarchyAdmin = async ({
  name,
  email,
  status,
  userType,
  oemId,
  zoneId,
  regionId,
  dealerId,
  transaction,
}) => {
  if (!name || !email) {
    const error = new Error('Administrator name and email are required.');
    error.statusCode = 400;
    throw error;
  }

  const existingUser = await db.user.findOne({ where: { email }, transaction });
  if (existingUser) {
    const error = new Error('Administrator email already exists. Use another email.');
    error.statusCode = 409;
    throw error;
  }

  return db.user.create({
    firstName: name,
    userName: name,
    email,
    password: defaultPasswordFor(name),
    userStatus: String(status || 'ACTIVE').toUpperCase(),
    userType,
    oemId: oemId || null,
    zoneId: zoneId || null,
    regionId: regionId || null,
    agencyAgencyId: dealerId || null,
  }, { transaction });
};
