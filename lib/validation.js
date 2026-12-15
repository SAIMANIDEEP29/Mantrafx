const net = require('net');

const ALLOWED_STATUSES = new Set(['New', 'In progress', 'Quoted', 'Closed']);
const ALLOWED_MIME = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function trimStr(val, max) {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function isValidPhone(phone) {
  if (typeof phone !== 'string') return false;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function isValidDateOpt(date) {
  if (!date) return true;
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim());
}

function isSafeMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (/^\/media\/[0-9a-f-]+\.(jpg|png|webp|webm|mp4)$/.test(url)) return true;
  if (/^https:\/\/[^\s"'<>]+$/i.test(url)) return true;
  return false;
}

function isPrivateOrLoopbackIp(ip) {
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
    return true;
  }
  const clean = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function isValidSmtpHost(host) {
  if (!host) return true; // empty disables SMTP
  if (typeof host !== 'string') return false;
  const h = host.trim().toLowerCase();
  if (!h || h.length > 253) return false;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (net.isIP(h)) return !isPrivateOrLoopbackIp(h);
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h);
}

function sanitizeQuote(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const q = {
    name: trimStr(raw.name, 120),
    email: trimStr(raw.email, 160),
    phone: trimStr(raw.phone, 32),
    company: trimStr(raw.company, 120),
    service: trimStr(raw.service, 100),
    deadline: trimStr(raw.deadline, 32),
    brief: trimStr(raw.brief, 2000),
  };
  if (!q.name || !q.service || !q.brief) return null;
  if (!isValidEmail(q.email) || !isValidPhone(q.phone) || !isValidDateOpt(q.deadline)) return null;
  return q;
}

function sanitizeSitePayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw.studio;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  if (!Array.isArray(raw.names) || raw.names.length !== 5) return null;
  if (!Array.isArray(raw.desc) || raw.desc.length !== 5) return null;
  if (!Array.isArray(raw.projects)) return null;

  const studio = {
    headline: trimStr(s.headline, 160) || 'Crafting your ideas with our edits.',
    about: trimStr(s.about, 1200),
    phone: trimStr(s.phone, 32),
    email: trimStr(s.email, 160),
    instagram: trimStr(s.instagram, 80).replace(/^@/, ''),
    address: trimStr(s.address, 260),
    review: trimStr(s.review, 800),
  };

  const names = raw.names.map((n, i) => trimStr(n, 80) || `Service ${i + 1}`);
  const desc = raw.desc.map((d) => trimStr(d, 400));
  const activeServices = Array.isArray(raw.activeServices) && raw.activeServices.length === 5
    ? raw.activeServices.map((v) => Boolean(v))
    : [true, true, true, true, true];

  const projects = [];
  for (const p of raw.projects.slice(0, 60)) {
    if (!p || typeof p !== 'object') continue;
    const idx = Number.isInteger(p.i) && p.i >= 0 && p.i < 5 ? p.i : 0;
    const item = {
      title: trimStr(p.title, 100) || 'Untitled project',
      i: idx,
      desc: trimStr(p.desc, 400),
    };
    if (isSafeMediaUrl(p.url)) {
      item.url = p.url;
      item.video = Boolean(p.video);
    }
    if (isSafeMediaUrl(p.beforeUrl)) {
      item.beforeUrl = p.beforeUrl;
      item.beforeVideo = Boolean(p.beforeVideo);
    }
    projects.push(item);
  }

  let reel = null;
  if (raw.reel && typeof raw.reel === 'object' && isSafeMediaUrl(raw.reel.url)) {
    reel = { url: raw.reel.url, video: true };
  }

  return { studio, names, desc, activeServices, projects, reel };
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  ALLOWED_STATUSES,
  ALLOWED_MIME,
  trimStr,
  isValidEmail,
  isValidPhone,
  isValidDateOpt,
  isSafeMediaUrl,
  isValidSmtpHost,
  sanitizeQuote,
  sanitizeSitePayload,
  escapeHtml,
};
