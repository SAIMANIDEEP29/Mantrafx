const buckets = new Map();

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  const entry = buckets.get(key) || [];
  const valid = entry.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    buckets.set(key, valid);
    return false;
  }
  valid.push(now);
  buckets.set(key, valid);
  if (buckets.size > 5000) {
    for (const [k, list] of buckets) {
      if (!list.some((ts) => now - ts < windowMs)) buckets.delete(k);
    }
  }
  return true;
}

module.exports = { getClientIp, checkRateLimit };
