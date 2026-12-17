const test = require('node:test');
const assert = require('node:assert/strict');

const baseUrl = process.env.TEST_API_BASE_URL;
const enabled = process.env.RUN_DB_INTEGRATION_TESTS === 'true' && Boolean(baseUrl);
const auth = Buffer.from(`${process.env.API_BASIC_USERNAME || ''}:${process.env.API_BASIC_PASSWORD || ''}`).toString('base64');

const api = async (path, method = 'GET', body) => {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  return { response, payload };
};

test('OEM to Outlet hierarchy creation and validation', { skip: !enabled }, async () => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const oem = await api('/api/v1/oems', 'POST', {
    oem_name: `Integration OEM ${suffix}`, oem_code: `OEM-${suffix}`,
    superuser_name: 'Integration Admin', superuser_email: `oem-${suffix}@example.test`,
  });
  assert.equal(oem.response.status, 201, JSON.stringify(oem.payload));
  const oemId = oem.payload.data.oem_id;

  const zone = await api('/api/v1/zones', 'POST', {
    oem_id: oemId, zone_name: 'North', zone_code: `N-${suffix}`,
    admin_name: 'Zone Admin', admin_email: `zone-${suffix}@example.test`, admin_phone: '0000000000',
  });
  assert.equal(zone.response.status, 201, JSON.stringify(zone.payload));
  const zoneId = zone.payload.data.zone_id;

  const duplicateZone = await api('/api/v1/zones', 'POST', {
    oem_id: oemId, zone_name: 'Duplicate North', zone_code: `N-${suffix}`,
    admin_name: 'Other Admin', admin_email: `zone-duplicate-${suffix}@example.test`, admin_phone: '0000000001',
  });
  assert.equal(duplicateZone.response.status, 409);

  const region = await api('/api/v1/regions', 'POST', {
    oem_id: oemId, zone_id: zoneId, region_name: 'Delhi', region_code: `DEL-${suffix}`,
    admin_name: 'Region Admin', admin_email: `region-${suffix}@example.test`, admin_phone: '0000000002',
  });
  assert.equal(region.response.status, 201, JSON.stringify(region.payload));
  const regionId = region.payload.data.region_id;

  const dealer = await api('/api/v1/dealers', 'POST', {
    oem_id: oemId, zone_id: zoneId, region_id: regionId,
    dealerName: 'Integration Dealer', dealerCode: `DLR-${suffix}`,
    admin_name: 'Dealer Admin', admin_email: `dealer-${suffix}@example.test`, admin_phone: '0000000003',
  });
  assert.equal(dealer.response.status, 201, JSON.stringify(dealer.payload));

  const users = await api('/api/v1/users');
  const dealerUser = users.payload.data.find((user) => user.email === `dealer-${suffix}@example.test`);
  assert.ok(dealerUser);
  assert.equal(Object.hasOwn(dealerUser, 'password'), false);

  const outlet = await api('/api/v1/saveOrgDetails', 'POST', {
    name: `Outlet ${suffix}`, aliasName: `Outlet ${suffix}`, orgUrl: `https://${suffix}.example.test`,
    orgStatus: 'ACTIVE', outlet_code: `OUT-${suffix}`, agencyId: dealer.payload.data.id,
    userId: dealerUser.userId,
  });
  assert.equal(outlet.response.status, 201, JSON.stringify(outlet.payload));
});
