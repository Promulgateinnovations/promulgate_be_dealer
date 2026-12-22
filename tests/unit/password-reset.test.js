const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { Op } = require('sequelize');

test('reset requires a valid unexpired proof and consumes it once', async () => {
  const userId = 'aa0a604f-3a72-49e9-a95b-abd60025b625';
  const token = 'ab'.repeat(32);
  const expectedDigest = createHash('sha256').update(token).digest('hex');
  let expires = Date.now() - 1000;
  let consumed = false;
  const matches = where => !consumed && where.userId === userId
    && where.passwordResetDigest === expectedDigest && expires > where.passwordResetExpiresAt[Op.gt];
  require.cache[require.resolve('../../models')] = { exports: { user: {
    count: async ({ where }) => Number(matches(where)),
    update: async (values, { where }) => {
      if (!matches(where)) return [0];
      assert.equal(values.passwordResetDigest, null);
      assert.equal(values.passwordResetExpiresAt, null);
      assert.equal(values.password, 'a-new-password-for-testing');
      consumed = true;
      return [1];
    },
  } } };
  const { confirm } = require('../../controllers/passwordResetController');
  async function submit(proof) {
    const response = {
      code: 200,
      status(code) { this.code = code; return this; },
      json(body) { this.body = body; },
    };
    await confirm({ body: { token: proof, password: 'a-new-password-for-testing' } }, response);
    return response.code;
  }
  assert.equal(await submit(userId + '.' + token), 400);
  expires = Date.now() + 60000;
  assert.equal(await submit(userId + '.' + 'cd'.repeat(32)), 400);
  const outcomes = await Promise.all([submit(userId + '.' + token), submit(userId + '.' + token)]);
  assert.deepEqual(outcomes.sort(), [200, 400]);
});
