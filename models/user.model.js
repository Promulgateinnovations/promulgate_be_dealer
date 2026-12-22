module.exports = (sequelize, Sequelize) => {
  const { hashPassword, INITIAL_PASSWORD } = require('../utils/password');
  const User = sequelize.define('user', {
    userId: {
      type: Sequelize.UUID,
      defaultValue: Sequelize.UUIDV4,
      unique: true,
      primaryKey: true,
    },
    firstName: {
      type: Sequelize.STRING,
      allowNull: false,
    },
    lastName: {
      type: Sequelize.STRING,
    },
    email: {
      type: Sequelize.STRING,
      allowNull: false,
    },
    userName: {
      type: Sequelize.STRING,
      allowNull: false,
    },
    password: {
      type: Sequelize.STRING.BINARY,
      allowNull: false,
    },
    passwordResetDigest: { type: Sequelize.STRING(64) },
    passwordResetExpiresAt: { type: Sequelize.DATE },
    userStatus: {
      type: Sequelize.ENUM,
      values: ['NEW', 'ACTIVE', 'INACTIVE'],
    },
    oemId: {
      type: Sequelize.UUID
      
    },
    regionId: {
      type: Sequelize.UUID
      
    },
    zoneId: {
      type: Sequelize.UUID
      
    },
    userType: {
       type: Sequelize.STRING
      
    },
  }, {
    defaultScope: {
      attributes: { exclude: ['password', 'passwordResetDigest', 'passwordResetExpiresAt'] },
    },
    hooks: {
      beforeValidate: (user) => {
        if (user.isNewRecord) user.password = INITIAL_PASSWORD;
      },
      beforeCreate: async (user) => {
        user.password = await hashPassword(INITIAL_PASSWORD);
      },
      beforeUpdate: async (user) => {
        if (user.changed('password') || user.changed('email')) {
          user.passwordResetDigest = null;
          user.passwordResetExpiresAt = null;
        }
        if (user.changed('password')) user.password = await hashPassword(user.password);
      },
      beforeBulkUpdate: async (options) => {
        if (options.attributes && options.attributes.password) {
          options.attributes.password = await hashPassword(options.attributes.password);
        }
        if (options.attributes && ('password' in options.attributes || 'email' in options.attributes)) {
          options.attributes.passwordResetDigest = null;
          options.attributes.passwordResetExpiresAt = null;
          options.fields = [...new Set([...options.fields, 'passwordResetDigest', 'passwordResetExpiresAt'])];
        }
      },
    },
  });

  return User;
};
