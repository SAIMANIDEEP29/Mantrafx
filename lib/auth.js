const crypto = require('crypto');

const KNOWN_BAD_SECRETS = new Set([
  'secret',
  'changeme',
  'default-secret',
  'mantrafx-secret',
  'jwt_secret',
  'your-secret-key',
]);

function validateJwtSecret(raw) {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 32) return false;
  if (KNOWN_BAD_SECRETS.has(trimmed.toLowerCase())) return false;
  return true;
}

function hashPassword(plain) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(String(plain), salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) return reject(err);
      resolve(`scrypt$${salt}$${derived.toString('hex')}`);
    });
  });
}

function verifyPassword(plain, storedHash) {
  return new Promise((resolve) => {
    if (!plain || !storedHash || typeof storedHash !== 'string') return resolve(false);
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return resolve(false);
    const [, salt, hex] = parts;
    const expected = Buffer.from(hex, 'hex');
    crypto.scrypt(String(plain), salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err || derived.length !== expected.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derived, expected));
    });
  });
}

function b64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function unb64url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
}

function signToken(user, secret, ttlSeconds = 7 * 24 * 60 * 60) {
  if (!validateJwtSecret(secret)) {
    throw new Error('JWT_SECRET must be at least 32 non-default characters');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      tv: user.token_version ?? 0,
      iat: now,
      exp: now + ttlSeconds,
    })
  );
  const sig = b64url(crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string' || !validateJwtSecret(secret)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = b64url(
    crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest()
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(unb64url(payload));
    if (!data || typeof data.exp !== 'number' || data.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function extractToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookie = req.headers.cookie;
  const match = cookie?.match(/(?:^|; )mfx_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function setAuthCookie(res, token, isHttps) {
  const secure = isHttps ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `mfx_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure}`
  );
}

function clearAuthCookie(res, isHttps) {
  const secure = isHttps ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `mfx_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
  );
}

function getSafeUser(user) {
  if (!user) return null;
  const { password_hash, token_version, ...safe } = user;
  return safe;
}

module.exports = {
  validateJwtSecret,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  extractToken,
  setAuthCookie,
  clearAuthCookie,
  getSafeUser,
};
