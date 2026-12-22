const { timingSafeEqual } = require('node:crypto');
const db = require('../models');
const { isPasswordHash } = require('../utils/password');

module.exports = async (req, res) => {
  const configured = process.env.ADMIN_PASSWORD_RESET_KEY || '';
  const expected = Buffer.from(configured);
  const supplied = Buffer.from(req.get('X-Admin-Password-Reset-Key') || '');
  if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return res.status(403).json({ status: 'error', message: 'Access denied.' });
  }

  const { adminUserId, email, password, confirmPassword } = req.body || {};
  if (typeof adminUserId !== 'string' || !/^[0-9a-f-]{36}$/i.test(adminUserId)) {
    return res.status(403).json({ status: 'error', message: 'Access denied.' });
  }
  try {
    const admin = await db.user.findOne({
      where: { userId: adminUserId, email: 'admin@promulgate.in', userStatus: 'ACTIVE' },
      attributes: ['userId'],
    });
    if (!admin) return res.status(403).json({ status: 'error', message: 'Access denied.' });

    if (typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ status: 'error', message: 'Enter a valid email address.' });
    }
    if (typeof password !== 'string' || password !== confirmPassword) {
      return res.status(400).json({ status: 'error', message: 'Passwords do not match.' });
    }
    if (password.length < 12 || password.length > 128 || password.trim() !== password || isPasswordHash(password)) {
      return res.status(400).json({ status: 'error', message: 'Choose a password of 12–128 characters without leading or trailing spaces.' });
    }

    const [changed] = await db.user.update({ password }, { where: { email: email.trim() } });
    if (!changed) return res.status(404).json({ status: 'error', message: 'No account found' });
    return res.json({ status: 'success', message: 'Password updated.' });
  } catch {
    return res.status(503).json({ status: 'error', message: 'Password reset is temporarily unavailable.' });
  }
};
