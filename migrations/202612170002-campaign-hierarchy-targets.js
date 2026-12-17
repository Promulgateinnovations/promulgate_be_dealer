const addColumnIfMissing = async (queryInterface, table, column, definition, transaction) => {
  const description = await queryInterface.describeTable(table);
  if (!description[column]) await queryInterface.addColumn(table, column, definition, { transaction });
};

exports.up = async ({ db, queryInterface, transaction }) => {
  const Sequelize = db.sequelize.Sequelize;
  const campaignTable = db.campaignDefinition.getTableName();
  await addColumnIfMissing(queryInterface, campaignTable, 'campaignScope', {
    type: Sequelize.ENUM('OEM', 'ZONE', 'REGION', 'DEALER', 'OUTLET'), allowNull: false, defaultValue: 'OUTLET',
  }, transaction);
  await addColumnIfMissing(queryInterface, campaignTable, 'oemId', { type: Sequelize.UUID, allowNull: true }, transaction);
  await addColumnIfMissing(queryInterface, campaignTable, 'zoneId', { type: Sequelize.UUID, allowNull: true }, transaction);
  await addColumnIfMissing(queryInterface, campaignTable, 'regionId', { type: Sequelize.UUID, allowNull: true }, transaction);
  await addColumnIfMissing(queryInterface, campaignTable, 'dealerId', { type: Sequelize.UUID, allowNull: true }, transaction);

  const targetTable = db.campaignTarget.getTableName();
  const tables = (await queryInterface.showAllTables()).map((table) => String(table).toLowerCase());
  if (!tables.includes(String(targetTable).toLowerCase())) {
    await queryInterface.createTable(targetTable, {
      campaignTargetId: { type: Sequelize.UUID, allowNull: false, primaryKey: true },
      campaignDefinitionId: { type: Sequelize.UUID, allowNull: false },
      organizationOrgId: { type: Sequelize.UUID, allowNull: false },
      status: { type: Sequelize.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    }, { transaction });
    await queryInterface.addIndex(targetTable, ['campaignDefinitionId', 'organizationOrgId'], {
      name: 'uq_campaign_target_outlet', unique: true, transaction,
    });
  }
};
