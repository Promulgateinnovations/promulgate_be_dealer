const fs = require('fs');
const path = require('path');
const { DataTypes, QueryTypes } = require('sequelize');
const db = require('../models');

const MIGRATIONS_TABLE = 'schema_migrations';

exports.runMigrations = async () => {
  const queryInterface = db.sequelize.getQueryInterface();
  const tables = await queryInterface.showAllTables();
  const normalizedTables = tables.map((table) => String(table).toLowerCase());
  if (!normalizedTables.includes(MIGRATIONS_TABLE)) {
    await queryInterface.createTable(MIGRATIONS_TABLE, {
      name: { type: DataTypes.STRING(255), primaryKey: true, allowNull: false },
      executed_at: { type: DataTypes.DATE, allowNull: false, defaultValue: db.sequelize.literal('CURRENT_TIMESTAMP') },
    });
  }

  const executedRows = await db.sequelize.query(
    `SELECT name FROM ${queryInterface.queryGenerator.quoteTable(MIGRATIONS_TABLE)}`,
    { type: QueryTypes.SELECT }
  );
  const executed = new Set(executedRows.map((row) => row.name));
  const migrationsDir = path.join(__dirname, '..', 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith('.js')).sort();

  for (const file of files) {
    if (executed.has(file)) continue;
    const migration = require(path.join(migrationsDir, file));
    const transaction = await db.sequelize.transaction();
    try {
      await migration.up({ db, queryInterface, transaction });
      await queryInterface.bulkInsert(MIGRATIONS_TABLE, [{ name: file, executed_at: new Date() }], { transaction });
      await transaction.commit();
    } catch (error) {
      if (!transaction.finished) await transaction.rollback();
      error.message = `Migration ${file} failed. Resolve existing duplicate hierarchy codes or emails before retrying. ${error.message}`;
      throw error;
    }
  }
};
