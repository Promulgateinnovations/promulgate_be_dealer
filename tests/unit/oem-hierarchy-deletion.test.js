const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');

test('OEM cascade deletes owned records child-first and blocks cross-OEM links before deleting', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const writes = [];
  let externalTargets = 1;
  const rows = {
    zone: [{ zone_id: 'zone' }], region: [{ region_id: 'region' }],
    dealerDetails: [{ id: 'dealer' }], organization: [{ orgId: 'outlet' }],
    user: [{ userId: 'employee', email: 'employee@example.com', agencyAgencyId: 'dealer' }],
    campaignDefinition: [{ campaignDefinitionId: 'campaign' }],
    socialMediaConnection: [{ socalMediaConnectionId: 'connection' }],
    lead: [{ id: 'lead' }],
    budget: [{ budget_id: 'budget' }],
    whatsappBroadcastContnent: [{ whatsappBroadcastContnentID: 'broadcast' }],
    campaignSelectionChannel: [{ campaignSelectionId: 'selection' }],
    campaignContent: [{ campaignContentID: 'content' }],
  };
  const db = {};
  for (const model of ['zone', 'region', 'dealerDetails', 'organization', 'user', 'team', 'business',
    'businessDetails', 'budget', 'campaignDefinition', 'campaignTarget', 'campaignComments', 'socialMediaConnection',
    'socialInbox', 'socialPresence', 'subscription', 'lead', 'leadContact', 'whatsappBroadcastContnent',
    'whatsappContentPost', 'waBroadcastLog', 'whatsappStatistics', 'campaignSelectionChannel', 'campaignContent',
    'campaignContentPost', 'campaignViewer', 'analytics', 'socialAnalytics', 'invoiceDetails', 'socialMediaPage']) {
    db[model] = {
      findAll: async options => {
        assert.equal(options.transaction, transaction);
        if (model === 'organization') assert.deepEqual(options.where.agencyAgencyId[Op.in], ['dealer']);
        return rows[model];
      },
      count: async options => {
        assert.equal(options.transaction, transaction);
        return model === 'campaignTarget' ? externalTargets : 0;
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
  externalTargets = 0;
  await deleteHierarchy(oem, transaction);
  const order = writes.map(write => write.model);
  assert.deepEqual(order.slice(-10),
    ['team', 'user', 'team', 'business', 'businessDetails', 'organization', 'dealerDetails', 'region', 'zone', 'oem']);
  for (const [child, parent] of [
    ['campaignContentPost', 'campaignDefinition'], ['leadContact', 'lead'],
    ['invoiceDetails', 'budget'], ['socialMediaPage', 'socialMediaConnection'],
    ['waBroadcastLog', 'whatsappBroadcastContnent'],
  ]) {
    assert.ok(order.includes(child) && order.indexOf(child) < order.indexOf(parent));
  }
  assert.deepEqual(writes.find(write => write.model === 'campaignDefinition').where.campaignDefinitionId[Op.in], ['campaign']);
  assert.deepEqual(writes.find(write => write.model === 'lead').where.orgId[Op.in], ['outlet']);
  assert.deepEqual(writes.find(write => write.model === 'invoiceDetails').where.budget_id[Op.in], ['budget']);
  assert.deepEqual(writes.find(write => write.model === 'organization').where.orgId[Op.in], ['outlet']);
  assert.equal(writes.find(write => write.model === 'dealerDetails').where.oem_id, 'oem');
});
