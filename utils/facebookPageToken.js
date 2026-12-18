const crypto = require('node:crypto');

const prefix = 'facebook-gcm:';

function key() {
  const value = process.env.FACEBOOK_TOKEN_ENCRYPTION_KEY || '';
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error('Configure a 32-byte Facebook token encryption key');
  return Buffer.from(value, 'hex');
}

exports.encrypt = (token) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return prefix + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
};

exports.decrypt = (token) => {
  if (!token?.startsWith(prefix)) return token;
  const data = Buffer.from(token.slice(prefix.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
};
