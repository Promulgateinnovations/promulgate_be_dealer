const { test } = require('node:test');
const assert = require('node:assert/strict');

test('admin reset requires service authorization and the active platform admin', async () => {
  const key = 'test-only-reset-service-key-32-bytes';
  const adminUserId = 'a9629fec-4324-42ab-9d13-1008c91e00fb';
  process.env.ADMIN_PASSWORD_RESET_KEY = key;
  const writes = [];
  require.cache[require.resolve('../../models')] = { exports: { user: {
    findOne: async ({ where }) => where.userId === adminUserId
      && where.email === 'admin@promulgate.in' && where.userStatus === 'ACTIVE',
    update: async (values, { where }) => {
      writes.push({ values, where });
      return [Number(where.email === 'dealer@example.com')];
    },
  } } };
  const reset = require('../../controllers/adminPasswordResetController');
  const fields = {
    adminUserId, email: 'dealer@example.com',
    password: 'a-strong-password', confirmPassword: 'a-strong-password',
  };
  async function submit(body, serviceKey = key) {
    const response = {
      code: 200,
      status(code) { this.code = code; return this; },
      json(data) { this.body = data; },
    };
    await reset({ body, get: () => serviceKey }, response);
    return response;
  }
  assert.equal((await submit(fields, '')).code, 403);
  assert.equal((await submit({ ...fields, adminUserId: 'b9629fec-4324-42ab-9d13-1008c91e00fb' })).code, 403);
  assert.equal((await submit({ ...fields, confirmPassword: 'different-password' })).code, 400);
  assert.equal(writes.length, 0);
  const missing = await submit({ ...fields, email: 'missing@example.com' });
  assert.equal(missing.code, 404);
  assert.equal(missing.body.message, 'No account found');
  assert.equal((await submit(fields)).code, 200);
  assert.deepEqual(writes.at(-1), { values: { password: fields.password }, where: { email: fields.email } });
});
