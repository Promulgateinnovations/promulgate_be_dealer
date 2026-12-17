module.exports = (sequelize, Sequelize) => sequelize.define('campaignTarget', {
  campaignTargetId: {
    type: Sequelize.UUID,
    defaultValue: Sequelize.UUIDV4,
    primaryKey: true,
  },
  campaignDefinitionId: {
    type: Sequelize.UUID,
    allowNull: false,
  },
  organizationOrgId: {
    type: Sequelize.UUID,
    allowNull: false,
  },
  status: {
    type: Sequelize.ENUM('ACTIVE', 'INACTIVE'),
    allowNull: false,
    defaultValue: 'ACTIVE',
  },
}, {
  indexes: [{ unique: true, fields: ['campaignDefinitionId', 'organizationOrgId'] }],
});
