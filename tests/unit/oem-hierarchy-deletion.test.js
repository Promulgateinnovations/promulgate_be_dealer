const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');

test('OEM cascade is scoped, runs child-first, and blocks protected records before deleting', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const writes = [];
  let campaignCount = 1;
  const rows = {
    zone: [{ zone_id: 'zone' }], region: [{ region_id: 'region' }],
    dealerDetails: [{ id: 'dealer' }], organization: [{ orgId: 'outlet' }],
    user: [{ userId: 'employee', email: 'employee@example.com', agencyAgencyId: 'dealer' }],
  };
  const db = {};
  for (const model of ['zone', 'region', 'dealerDetails', 'organization', 'user', 'team', 'business',
    'businessDetails', 'budget', 'campaignDefinition', 'campaignTarget', 'campaignComments', 'socialMediaConnection',
    'socialInbox', 'socialPresence', 'subscription', 'lead', 'leadContact', 'whatsappBroadcastContnent']) {
    db[model] = {
      findAll: async options => {
        assert.equal(options.transaction, transaction);
        if (model === 'organization') assert.deepEqual(options.where.agencyAgencyId[Op.in], ['dealer']);
        return rows[model];
      },
      count: async options => {
        assert.equal(options.transaction, transaction);
        return model === 'campaignDefinition' ? campaignCount : 0;
      },
      destroy: async options => {
        assert.equal(options.transaction, transaction);
        writes.push({ model, where: options.where });
      },
    };
  }
  require.cache[require.resolve('../../models')] = { exports: db };
  const deleteHierarchy = require('../../utils/deleteOEMHierarchy');
  const oem = { oem_id: 'oem', destroy: async options => {
    assert.equal(options.transaction, transaction);
    writes.push({ model: 'oem' });
  } };

  await assert.rejects(deleteHierarchy(oem, transaction), { statusCode: 409 });
  assert.deepEqual(writes, []);
  campaignCount = 0;
  await deleteHierarchy(oem, transaction);
  assert.deepEqual(writes.map(write => write.model),
    ['team', 'user', 'team', 'business', 'businessDetails', 'organization', 'dealerDetails', 'region', 'zone', 'oem']);
  assert.deepEqual(writes.find(write => write.model === 'organization').where.orgId[Op.in], ['outlet']);
  assert.equal(writes.find(write => write.model === 'dealerDetails').where.oem_id, 'oem');
});
