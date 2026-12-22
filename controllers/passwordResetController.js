const { randomBytes, createHash } = require('node:crypto');
const { Op } = require('sequelize');
const mailgun = require('mailgun-js');
const { user: User } = require('../models');

const lifetime = 30 * 60 * 1000;
const cooldown = 2 * 60 * 1000;
const digest = token => createHash('sha256').update(token).digest('hex');

function mailConfiguration() {
  const { PASSWORD_RESET_URL, PASSWORD_RESET_FROM, PASSWORD_RESET_MAILGUN_DOMAIN, PASSWORD_RESET_MAILGUN_KEY } = process.env;
  if (!PASSWORD_RESET_URL || !PASSWORD_RESET_FROM || !PASSWORD_RESET_MAILGUN_DOMAIN || !PASSWORD_RESET_MAILGUN_KEY) return null;
  try {
    const url = new URL(PASSWORD_RESET_URL);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return { url, from: PASSWORD_RESET_FROM, domain: PASSWORD_RESET_MAILGUN_DOMAIN, apiKey: PASSWORD_RESET_MAILGUN_KEY };
  } catch {
    return null;
  }
}

async function issue(email, config) {
  const account = await User.findOne({ where: { email, userStatus: { [Op.in]: ['ACTIVE', 'NEW'] } } });
  if (!account) return;
  const token = randomBytes(32).toString('hex');
  const passwordResetDigest = digest(token);
  const now = Date.now();
  const [changed] = await User.update({
    passwordResetDigest, passwordResetExpiresAt: new Date(now + lifetime),
  }, {
    where: { userId: account.userId, email: account.email, userStatus: { [Op.in]: ['ACTIVE', 'NEW'] },
      [Op.or]: [{ passwordResetExpiresAt: null }, { passwordResetExpiresAt: { [Op.lte]: new Date(now + lifetime - cooldown) } }] },
  });
  if (!changed) return;
  config.url.hash = 'reset=' + account.userId + '.' + token;
  try {
    await mailgun({ apiKey: config.apiKey, domain: config.domain }).messages().send({
      from: config.from, to: account.email, subject: 'Reset your Promulgate password',
      text: 'Use this link within 30 minutes to set a new password:\n\n' + config.url.href +
        '\n\nIf you did not request this, you can ignore this email.',
      'o:tracking': 'no',
    });
  } catch {
    await User.update({ passwordResetDigest: null, passwordResetExpiresAt: null }, {
      where: { userId: account.userId, passwordResetDigest },
    });
    console.error('Password reset email could not be delivered');
  }
}

exports.request = (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ status: 'error', message: 'Enter a valid email address.' });
  }
  const config = mailConfiguration();
  if (!config) return res.status(503).json({ status: 'error', message: 'Password recovery is temporarily unavailable.' });
  res.status(202).json({ status: 'success' });
  issue(email, config).catch(() => console.error('Password reset request could not be processed'));
};

exports.confirm = async (req, res) => {
  const { token, password } = req.body || {};
  const match = typeof token === 'string' && /^([0-9a-f-]{36})\.([0-9a-f]{64})$/i.exec(token);
  if (!match) return res.status(400).json({ status: 'error', message: 'This reset link is invalid or expired.' });
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 ||
      password.trim() !== password || password.startsWith('scrypt$')) {
    return res.status(400).json({ status: 'error', message: 'Choose a new password of 12–128 characters without leading or trailing spaces.' });
  }
  try {
    const where = { userId: match[1], passwordResetDigest: digest(match[2]),
      passwordResetExpiresAt: { [Op.gt]: new Date() }, userStatus: { [Op.in]: ['ACTIVE', 'NEW'] } };
    if (await User.count({ where })) {
      const [changed] = await User.update({ password, passwordResetDigest: null, passwordResetExpiresAt: null }, { where });
      if (changed) return res.json({ status: 'success' });
    }
    return res.status(400).json({ status: 'error', message: 'This reset link is invalid or expired. Request a new link.' });
  } catch {
    return res.status(503).json({ status: 'error', message: 'Password recovery is temporarily unavailable.' });
  }
};
