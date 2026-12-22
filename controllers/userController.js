// controllers/userController.js
const db = require('../models');
const User = db.user;
const AppError = require('../utils/appError');
const pickFields = require('../utils/pickFields');
const USER_CREATE_FIELDS = [
  'firstName', 'lastName', 'email', 'userName', 'password', 'userStatus', 'userType',
  'oemId', 'zoneId', 'regionId', 'agencyAgencyId', 'organizationOrgId', 'roleRoleId',
];
const USER_UPDATE_FIELDS = ['firstName', 'lastName', 'email', 'userName', 'password'];

const withoutPassword = (user) => {
  const data = user.toJSON();
  delete data.password;
  delete data.passwordResetDigest;
  delete data.passwordResetExpiresAt;
  return data;
};

// Create a new user
exports.createUser = async (req, res, next) => {
  try {
    const newUser = await User.create(pickFields(req.body, USER_CREATE_FIELDS));
    res.status(201).json({ status: 'success', data: withoutPassword(newUser) });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// Get all users
exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await User.findAll();
    res.status(200).json({ status: 'success', data: users });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// Get a single user by ID
exports.getUserById = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.userId);
    if (!user) return next(new AppError('User not found', 404));

    res.status(200).json({ status: 'success', data: withoutPassword(user) });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};


// Get a single user by ID
exports.getUserById = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.email);
    if (!user) return next(new AppError('User not found', 404));

    res.status(200).json({ status: 'success', data: user });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// Get a single user by email
exports.getUserByEmail = async (req, res, next) => {
  try {
    const { email } = req.params;

    const user = await User.findOne({ where: { email } });

    if (!user) {
      return next(new AppError('User not found', 404));
    }

    res.status(200).json({
      status: 'success',
      data: withoutPassword(user),
    });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// Update a user by ID
exports.updateUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.userId);
    if (!user) return next(new AppError('User not found', 404));

    await user.update(pickFields(req.body, USER_UPDATE_FIELDS));
    res.status(200).json({ status: 'success', data: withoutPassword(user) });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};

// Delete a user by ID
exports.deleteUser = async (req, res, next) => {
  try {
    const deleted = await User.destroy({ where: { userId: req.params.userId } });
    if (!deleted) return next(new AppError('User not found', 404));

    res.status(200).json({ status: 'success', message: 'User deleted successfully' });
  } catch (err) {
    next(new AppError(err.message, 500));
  }
};
