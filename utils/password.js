const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const PREFIX = 'scrypt';
exports.INITIAL_PASSWORD = '12345678';

exports.isPasswordHash = (value) => String(value || '').startsWith(`${PREFIX}$`);

exports.hashPassword = async (password) => {
  const value = String(password || '');
  if (!value) throw new Error('Password is required.');
  if (exports.isPasswordHash(value)) return value;
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scrypt(value, salt, 64);
  return `${PREFIX}$${salt}$${derivedKey.toString('hex')}`;
};

exports.verifyPassword = async (password, storedValue) => {
  const supplied = Buffer.from(String(password || ''));
  const stored = String(storedValue || '');
  if (!exports.isPasswordHash(stored)) {
    const expectedPlaintext = Buffer.from(stored);
    return supplied.length === expectedPlaintext.length
      && crypto.timingSafeEqual(supplied, expectedPlaintext);
  }
  const [, salt, expectedHex] = stored.split('$');
  if (!salt || !expectedHex) return false;
  const actual = await scrypt(String(password || ''), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};
