const crypto = require('crypto');

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(purpose, target, code, secret) {
  return crypto
    .createHmac('sha256', String(secret))
    .update(`${purpose}:${String(target).trim().toLowerCase()}:${String(code).trim()}`)
    .digest('hex');
}

function createOtp({ store, purpose, target, secret }) {
  const cleanTarget = String(target).trim().toLowerCase();
  const code = generateOtpCode();
  const codeHash = hashOtp(purpose, cleanTarget, code, secret);
  const expiresAt = Date.now() + OTP_TTL_MS;
  store.saveOtp({ purpose, target: cleanTarget, code_hash: codeHash, expires_at: expiresAt });
  return { code, expiresAt };
}

function verifyAndConsumeOtp({ store, purpose, target, code, secret }) {
  const cleanTarget = String(target).trim().toLowerCase();
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: 'Enter a valid 6-digit OTP code' };
  }

  const record = store.getLatestOtp(purpose, cleanTarget);
  if (!record || record.used) {
    return { ok: false, error: 'No active OTP found. Request a new code.' };
  }
  if (Date.now() > record.expires_at) {
    return { ok: false, error: 'OTP expired. Request a new code.' };
  }
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    return { ok: false, error: 'Too many incorrect OTP attempts. Request a new code.' };
  }

  const expected = hashOtp(purpose, cleanTarget, cleanCode, secret);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(record.code_hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    store.incrementOtpAttempts(record.id);
    return { ok: false, error: 'Incorrect OTP code' };
  }

  store.markOtpUsed(record.id);
  return { ok: true };
}

module.exports = { createOtp, verifyAndConsumeOtp };
