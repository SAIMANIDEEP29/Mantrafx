const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CSP);
}

function getAllowedOrigins(req) {
  const allowed = new Set();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (host) {
    allowed.add(`http://${host}`);
    allowed.add(`https://${host}`);
  }
  for (const envHost of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (envHost) allowed.add(`https://${envHost.trim().toLowerCase()}`);
  }
  for (const raw of (process.env.CORS_ORIGINS || '').split(',')) {
    const clean = raw.trim().toLowerCase();
    if (clean) allowed.add(clean);
  }
  return allowed;
}

function verifyCorsAndOrigin(req, res) {
  const origin = (req.headers.origin || '').trim().toLowerCase();
  const allowed = getAllowedOrigins(req);

  if (origin && allowed.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Studio');
    return { preflight: true, ok: !origin || allowed.has(origin) };
  }

  if (origin && !allowed.has(origin)) {
    return { preflight: false, ok: false };
  }
  return { preflight: false, ok: true };
}

module.exports = { applySecurityHeaders, verifyCorsAndOrigin };
