const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, isPasswordHash, verifyPassword } = require('../../utils/password');
const pickFields = require('../../utils/pickFields');

test('passwords are hashed and verified without storing plaintext', async () => {
  const hash = await hashPassword('Strong@Test123');
  assert.equal(isPasswordHash(hash), true);
  assert.notEqual(hash, 'Strong@Test123');
  assert.equal(await verifyPassword('Strong@Test123', hash), true);
  assert.equal(await verifyPassword('incorrect', hash), false);
});

test('legacy plaintext verification remains available for login migration', async () => {
  assert.equal(await verifyPassword('legacy-password', 'legacy-password'), true);
  assert.equal(await verifyPassword('wrong', 'legacy-password'), false);
});

test('mass-assignment helper keeps only explicitly allowed fields', () => {
  const result = pickFields(
    { name: 'Allowed', status: 'INACTIVE', createdAt: 'forged', id: 'forged' },
    ['name']
  );
  assert.deepEqual(result, { name: 'Allowed' });
});
