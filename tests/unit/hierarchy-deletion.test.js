const { test } = require('node:test');
const assert = require('node:assert/strict');

test('hierarchy deletion scopes actors and protects employee-owned campaign records', async () => {
  let campaigns = 1;
  const writes = [];
  const db = {
    campaignDefinition: { count: async () => campaigns },
    campaignComments: { count: async () => 0 },
    team: { destroy: async () => writes.push('teams') },
    user: { destroy: async () => writes.push('users') },
  };
  require.cache[require.resolve('../../models')] = { exports: db };
  const { managesDealer, managesEmployees, canDeleteOutlet, isEmployee, removeLoginRecords } = require('../../utils/hierarchyDeletion');
  const dealer = { id: 'd1', oem_id: 'o1', admin_email: 'dealer@example.com' };
  const oem = { email: 'oem@example.com', userType: 'OEM', oemId: 'o1' };
  const dealerAdmin = { email: dealer.admin_email, userType: 'Dealer', agencyAgencyId: dealer.id };
  assert.equal(managesDealer(oem, dealer), true);
  assert.equal(managesDealer({ ...oem, oemId: 'o2' }, dealer), false);
  assert.equal(managesDealer(dealerAdmin, dealer), false);
  assert.equal(managesEmployees(dealerAdmin, dealer), true);
  assert.equal(managesEmployees({ ...dealerAdmin, agencyAgencyId: 'd2' }, dealer), false);
  assert.equal(canDeleteOutlet(dealerAdmin, { agencyAgencyId: 'd1' }, dealer), true);
  assert.equal(canDeleteOutlet(dealerAdmin, { agencyAgencyId: 'd2' }, dealer), false);
  assert.equal(canDeleteOutlet({ ...dealerAdmin, email: 'staff@example.com' }, { agencyAgencyId: 'd1' }, dealer), false);
  assert.equal(isEmployee(dealerAdmin, dealer), false);
  assert.equal(isEmployee({ email: 'staff@example.com' }, dealer), true);
  await assert.rejects(removeLoginRecords(['u1'], {}), { statusCode: 409 });
  assert.deepEqual(writes, []);
  campaigns = 0;
  await removeLoginRecords(['u1'], {});
  assert.deepEqual(writes, ['teams', 'users']);
});
