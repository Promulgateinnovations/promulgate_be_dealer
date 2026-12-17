const addUniqueIndex = async (queryInterface, table, fields, name, transaction) => {
  const indexes = await queryInterface.showIndex(table, { transaction });
  if (!indexes.some((index) => index.name === name)) {
    await queryInterface.addIndex(table, fields, { name, unique: true, transaction });
  }
};

exports.up = async ({ db, queryInterface, transaction }) => {
  await addUniqueIndex(queryInterface, db.zone.getTableName(), ['oem_id', 'zone_code'], 'uq_zone_oem_code', transaction);
  await addUniqueIndex(queryInterface, db.region.getTableName(), ['zone_id', 'region_code'], 'uq_region_zone_code', transaction);
  await addUniqueIndex(queryInterface, db.dealerDetails.getTableName(), ['region_id', 'dealerCode'], 'uq_dealer_region_code', transaction);
  await addUniqueIndex(queryInterface, db.organization.getTableName(), ['agencyAgencyId', 'outlet_code'], 'uq_outlet_dealer_code', transaction);
  await addUniqueIndex(queryInterface, db.user.getTableName(), ['email'], 'uq_user_email', transaction);
};
