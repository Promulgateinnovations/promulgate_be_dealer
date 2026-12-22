exports.up = async ({ db, queryInterface, transaction }) => {
  const table = db.user.getTableName();
  const columns = await queryInterface.describeTable(table, { transaction });
  const { DataTypes } = require('sequelize');
  if (!columns.passwordResetDigest) {
    await queryInterface.addColumn(table, 'passwordResetDigest', { type: DataTypes.STRING(64) }, { transaction });
  }
  if (!columns.passwordResetExpiresAt) {
    await queryInterface.addColumn(table, 'passwordResetExpiresAt', { type: DataTypes.DATE }, { transaction });
  }
};
