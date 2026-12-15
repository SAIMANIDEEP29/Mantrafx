const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { dir, mediaDir, isVercel, JWT_SECRET, store, ensureAdminSeeded } = require('./lib/db');
const {
  verifyPassword,
  hashPassword,
  signToken,
  verifyToken,
  extractToken,
  setAuthCookie,
  clearAuthCookie,
  getSafeUser,
} = require('./lib/auth');
const { encryptSecret } = require('./lib/crypto');
const {
  ALLOWED_STATUSES,
  ALLOWED_MIME,
  trimStr,
  isValidEmail,
  isValidSmtpHost,
  sanitizeQuote,
  sanitizeSitePayload,
} = require('./lib/validation');
const { getClientIp, checkRateLimit } = require('./lib/rateLimit');
const { applySecurityHeaders, verifyCorsAndOrigin } = require('./lib/security');
const {
  hasConfiguredSmtp,
  sendOtpEmail,
  notifyNewQuote,
  notifyStatusChange,
  sendTestEmails,
} = require('./lib/mailer');
const { createOtp, verifyAndConsumeOtp } = require('./lib/otp');

const MAX_JSON_BYTES = 200_000;
const MAX_VIDEO_BYTES = 150_000_000;
const MAX_IMAGE_BYTES = 10_000_000;

const DEFAULT_STUDIO = {
  headline: 'Crafting your ideas with our edits.',
  about:
    'Mantra FX is a creative studio in Vijayawada. We design identities, build websites and bring stories to life through editing, animation and visual effects.',
  phone: '9640205851',
  email: 'mantra.fx.26@gmail.com',
  instagram: 'mantra_fx_26',
  address:
    'Second Floor, 8-270, MRF Building, NTR Marg, Kamayyathopu Center, Kanuru, Vijayawada 520007',
  review: '',
};

function currentStudio() {
  const s = store.getSite();
  return { ...DEFAULT_STUDIO, ...(s.studio || {}) };
}

function cleanupUnusedMedia(siteData) {
  const referenced = new Set();
  if (siteData.reel?.url) referenced.add(path.basename(siteData.reel.url));
  for (const p of siteData.projects) {
    if (p.url) referenced.add(path.basename(p.url));
    if (p.beforeUrl) referenced.add(path.basename(p.beforeUrl));
  }
  if (!fs.existsSync(mediaDir)) return;
  for (const file of fs.readdirSync(mediaDir)) {
    if (/^[0-9a-f-]+\.(jpg|png|webp|webm|mp4)$/.test(file) && !referenced.has(file)) {
      try {
        fs.unlinkSync(path.join(mediaDir, file));
      } catch {}
    }
  }
}

function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(JSON.parse(req.body || '{}'));
      } catch {
        return Promise.reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return Promise.resolve(JSON.parse(req.body.toString('utf8') || '{}'));
      } catch {
        return Promise.reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    }
    if (typeof req.body === 'object') {
      return Promise.resolve(req.body);
    }
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', () => reject(Object.assign(new Error('Stream error'), { status: 400 })));
  });
}

function streamUpload(req, ext, maxBytes) {
  return new Promise((resolve, reject) => {
    const filename = `${crypto.randomUUID()}.${ext}`;
    const tmpPath = path.join(mediaDir, `${filename}.part`);
    const finalPath = path.join(mediaDir, filename);
    const out = fs.createWriteStream(tmpPath);
    let size = 0;
    let settled = false;

    const cleanup = (err) => {
      if (settled) return;
      settled = true;
      out.destroy();
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        cleanup(Object.assign(new Error('File too large'), { status: 413 }));
        return;
      }
      if (!out.write(chunk)) {
        req.pause();
        out.once('drain', () => req.resume());
      }
    });

    req.on('end', () => {
      if (settled) return;
      if (size === 0) {
        cleanup(Object.assign(new Error('Empty upload'), { status: 400 }));
        return;
      }
      out.end(() => {
        if (settled) return;
        try {
          fs.renameSync(tmpPath, finalPath);
          settled = true;
          resolve(`/media/${filename}`);
        } catch (err) {
          cleanup(Object.assign(err, { status: 500 }));
        }
      });
    });

    req.on('aborted', () => cleanup(Object.assign(new Error('Aborted'), { status: 499 })));
    req.on('error', (err) => cleanup(Object.assign(err, { status: 400 })));
    out.on('error', (err) => cleanup(Object.assign(err, { status: 500 })));
  });
}

function getAuthenticatedUser(req) {
  const token = extractToken(req);
  const payload = verifyToken(token, JWT_SECRET);
  if (!payload) return null;
  const user = store.getUserById(payload.id);
  if (!user || user.token_version !== payload.tv) return null;
  return user;
}

function buildAdminOverview(user) {
  const site = store.getSite();
  const quotes = store.listQuotes();
  const emails = store.listEmails();
  const smtp = store.getSmtpSettings();
  const projects = Array.isArray(site.projects) ? site.projects : [];
  const names = Array.isArray(site.names) && site.names.length === 5
    ? site.names
    : ['Brand design', 'Web design', 'Social media content', 'Video editing', 'VFX & 3D'];

  const byService = Object.fromEntries(names.map((n) => [n, 0]));
  const byStatus = { New: 0, 'In progress': 0, Quoted: 0, Closed: 0 };
  for (const q of quotes) {
    const svc = q.value?.service;
    if (svc) byService[svc] = (byService[svc] || 0) + 1;
    byStatus[q.status] = (byStatus[q.status] || 0) + 1;
  }

  const emailBreakdown = { sent: 0, simulated_logged: 0, failed: 0 };
  for (const m of emails) {
    emailBreakdown[m.status] = (emailBreakdown[m.status] || 0) + 1;
  }

  const closedCount = byStatus.Closed || 0;
  const closeRate = quotes.length ? Math.round((closedCount / quotes.length) * 100) : 0;

  return {
    dbMode: store.mode,
    user: getSafeUser(user),
    views: store.getViews(),
    quotes,
    emails,
    analytics: {
      views: store.getViews(),
      totalQuotes: quotes.length,
      closeRate,
      byService,
      byStatus,
      emailBreakdown,
    },
    kpis: {
      totalQuotes: quotes.length,
      activeQuotes: quotes.filter((q) => q.status !== 'Closed').length,
      closedQuotes: closedCount,
      servicesCount: names.length,
      projectsCount: projects.length,
      emailsLogged: emails.length,
    },
    smtp: {
      host: smtp?.host || '',
      port: Number(smtp?.port) || 587,
      user: smtp?.user || '',
      pass: smtp?.pass_enc ? '********' : '',
      from_addr: smtp?.from_addr || '',
      to_addr: smtp?.to_addr || '',
      require_tls: smtp?.require_tls !== 0,
    },
  };
}

module.exports = async (req, res, pathname = (req.url || '/').split('?')[0]) => {
  applySecurityHeaders(res);
  const cors = verifyCorsAndOrigin(req, res);
  if (cors.preflight) return res.writeHead(cors.ok ? 204 : 403).end();
  if (!cors.ok) return res.writeHead(403).end();

  const fail = (status = 400, msg = '') => {
    if (!res.headersSent) {
      res.writeHead(status, msg ? { 'Content-Type': 'application/json' } : undefined);
    }
    res.end(msg ? JSON.stringify({ error: msg }) : undefined);
  };
  const send = (val = {}) =>
    res
      .writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      })
      .end(JSON.stringify(val));

  try {
    await ensureAdminSeeded();

    // Serve uploaded media safely
    if (/^\/media\/[0-9a-f-]+\.(jpg|png|webp|webm|mp4)$/.test(pathname)) {
      const file = path.join(mediaDir, path.basename(pathname));
      if (!fs.existsSync(file)) return fail(404);
      const size = fs.statSync(file).size;
      const ext = file.split('.').pop();
      const contentType =
        Object.keys(ALLOWED_MIME).find((k) => ALLOWED_MIME[k] === ext) || 'application/octet-stream';

      if (size === 0) {
        res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': 0 });
        return res.end();
      }

      const rangeMatch = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = rangeMatch ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch && rangeMatch[2] ? Math.min(size - 1, Number(rangeMatch[2])) : size - 1;
      if (start > end || start >= size) return fail(416);

      if (rangeMatch) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.writeHead(rangeMatch ? 206 : 200, {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }

    if (req.method !== 'POST' && req.method !== 'GET' && req.method !== 'PATCH' && req.method !== 'PUT' && req.method !== 'DELETE') {
      return fail(405);
    }

    const route = pathname.slice(5);
    const isPublic = [
      'site',
      'quote',
      'quote/send-otp',
      'login',
      'auth/login',
      'auth/forgot-password',
      'auth/reset-password',
      'logout',
      'auth/logout',
    ].includes(route);
    if (!isPublic && req.headers['x-studio'] !== 'local' && !extractToken(req)) {
      return fail(401);
    }

    const isHttps = isVercel || req.headers['x-forwarded-proto'] === 'https';
    const ip = getClientIp(req);

    // Public endpoints
    if (route === 'site') {
      store.incViews();
      return send(store.getSite());
    }

    if (route === 'login' || route === 'auth/login') {
      if (!checkRateLimit(`login:${ip}`, 25, 15 * 60 * 1000)) {
        return fail(429, 'Too many login attempts. Try again later.');
      }
      const body = await readJsonBody(req);
      const user = body?.email
        ? store.getUserByEmail(String(body.email))
        : store.getAdminUser();
      if (!user || !(await verifyPassword(body?.password, user.password_hash))) {
        return fail(401, 'Invalid credentials');
      }
      const token = signToken(user, JWT_SECRET);
      setAuthCookie(res, token, isHttps);
      return send({ user: getSafeUser(user) });
    }

    if (route === 'logout' || route === 'auth/logout') {
      clearAuthCookie(res, isHttps);
      return send({ ok: true });
    }

    if (route === 'auth/forgot-password') {
      if (!checkRateLimit(`forgot:${ip}`, 10, 15 * 60 * 1000)) {
        return fail(429, 'Too many reset requests. Wait a few minutes.');
      }
      const body = await readJsonBody(req);
      const email = trimStr(body?.email || '', 160).toLowerCase();
      const admin = store.getAdminUser();
      if (admin && (!email || admin.email.toLowerCase() === email)) {
        const { code } = createOtp({
          store,
          purpose: 'admin_reset',
          target: admin.email,
          secret: JWT_SECRET,
        });
        const smtpReady = hasConfiguredSmtp(store, JWT_SECRET);
        if (!smtpReady && !isVercel) {
          fs.writeFileSync(path.join(dir, 'last-otp.txt'), `${code}\n`, { mode: 0o600 });
          console.log(`[Mantra FX local OTP] Admin reset code for ${admin.email}: ${code}`);
        }
        await sendOtpEmail({
          store,
          jwtSecret: JWT_SECRET,
          to: admin.email,
          code,
          purpose: 'admin_reset',
          studio: currentStudio(),
        });
      }
      return send({
        ok: true,
        smtpConfigured: hasConfiguredSmtp(store, JWT_SECRET),
        message: 'If the admin email matches, a 6-digit reset OTP has been sent.',
      });
    }

    if (route === 'auth/reset-password') {
      if (!checkRateLimit(`reset:${ip}`, 15, 15 * 60 * 1000)) {
        return fail(429, 'Too many attempts. Try again later.');
      }
      const body = await readJsonBody(req);
      const admin = store.getAdminUser();
      const email = trimStr(body?.email || admin?.email || '', 160).toLowerCase();
      const newPassword = String(body?.newPassword || '');
      if (!admin || admin.email.toLowerCase() !== email) {
        return fail(400, 'Invalid email or OTP');
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return fail(400, 'New password must be 8–128 characters');
      }
      const check = verifyAndConsumeOtp({
        store,
        purpose: 'admin_reset',
        target: admin.email,
        code: body?.otp,
        secret: JWT_SECRET,
      });
      if (!check.ok) return fail(400, check.error);

      const newHash = await hashPassword(newPassword);
      const updated = store.updateUserPassword(admin.id, newHash);
      try {
        const otpFile = path.join(dir, 'last-otp.txt');
        if (fs.existsSync(otpFile)) fs.unlinkSync(otpFile);
      } catch {}
      const token = signToken(updated, JWT_SECRET);
      setAuthCookie(res, token, isHttps);
      return send({ ok: true, user: getSafeUser(updated) });
    }

    if (route === 'quote/send-otp') {
      if (!checkRateLimit(`qotp:${ip}`, 20, 15 * 60 * 1000)) {
        return fail(429, 'Too many OTP requests. Please wait.');
      }
      const body = await readJsonBody(req);
      const email = trimStr(body?.email || '', 160).toLowerCase();
      if (!isValidEmail(email)) {
        return fail(400, 'Enter a valid email address first');
      }
      const { code } = createOtp({
        store,
        purpose: 'quote_verify',
        target: email,
        secret: JWT_SECRET,
      });
      const delivery = await sendOtpEmail({
        store,
        jwtSecret: JWT_SECRET,
        to: email,
        code,
        purpose: 'quote_verify',
        studio: currentStudio(),
      });
      const smtpReady = hasConfiguredSmtp(store, JWT_SECRET);
      return send({
        ok: true,
        delivery,
        smtpConfigured: smtpReady,
        ...(smtpReady ? {} : { previewOtp: code }),
      });
    }

    if (route === 'quote') {
      if (!checkRateLimit(`quote:${ip}`, 30, 60 * 60 * 1000)) {
        return fail(429, 'Rate limit exceeded for quote requests.');
      }
      const body = await readJsonBody(req);
      const clean = sanitizeQuote(body);
      if (!clean) return fail(400, 'Invalid quote fields');
      const check = verifyAndConsumeOtp({
        store,
        purpose: 'quote_verify',
        target: clean.email,
        code: body?.otp,
        secret: JWT_SECRET,
      });
      if (!check.ok) return fail(400, check.error);
      const code = `MFX-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const quote = store.addQuote(code, clean);
      await notifyNewQuote({ store, jwtSecret: JWT_SECRET, quote, studio: currentStudio() });
      return send({ id: quote.id, code: quote.code });
    }

    // Authenticated admin routes (requireAuth + requireAdmin)
    const user = getAuthenticatedUser(req);
    if (!user) return fail(401, 'Authentication required');

    if (route === 'auth/me') {
      return send({ user: getSafeUser(user) });
    }

    if (user.role !== 'admin') {
      return fail(403, 'Admin access required');
    }

    if (route === 'upload' || route === 'admin/upload') {
      const contentType = req.headers['content-type'];
      const ext = ALLOWED_MIME[contentType];
      if (!ext) return fail(400, 'Unsupported media type');
      const maxBytes = contentType.startsWith('image/') ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
      const url = await streamUpload(req, ext, maxBytes);
      return send({ url });
    }

    const body = await readJsonBody(req);

    switch (route) {
      case 'admin':
      case 'admin/overview': {
        return send(buildAdminOverview(user));
      }
      case 'status':
      case 'admin/quote-update': {
        const id = Number(body?.id);
        const status = body?.status;
        const notes = trimStr(body?.notes || '', 800);
        if (!Number.isInteger(id) || id <= 0 || !ALLOWED_STATUSES.has(status)) {
          return fail(400, 'Invalid quote update');
        }
        if (store.updateQuote(id, status, notes) === 0) return fail(404, 'Quote not found');
        if (body?.notifyCustomer) {
          const updated = store.getQuoteById(id);
          await notifyStatusChange({ store, jwtSecret: JWT_SECRET, quote: updated, studio: currentStudio() });
        }
        return send({ ok: true });
      }
      case 'admin/quote-delete': {
        const id = Number(body?.id);
        if (!Number.isInteger(id) || id <= 0) return fail(400);
        if (store.deleteQuote(id) === 0) return fail(404);
        return send({ ok: true });
      }
      case 'save':
      case 'admin/site': {
        const clean = sanitizeSitePayload(body);
        if (!clean) return fail(400, 'Invalid site payload');
        store.saveSite(clean);
        cleanupUnusedMedia(clean);
        return send({ ok: true });
      }
      case 'admin/settings': {
        const smtp = body?.smtp || {};
        const host = trimStr(smtp.host || '', 253);
        const port = Number(smtp.port) || 587;
        const smtpUser = trimStr(smtp.user || '', 160);
        const rawPass = typeof smtp.pass === 'string' ? smtp.pass : '';
        const from_addr = trimStr(smtp.from_addr || '', 160);
        const to_addr = trimStr(smtp.to_addr || '', 160);
        const require_tls = smtp.require_tls !== false;

        if (!isValidSmtpHost(host)) return fail(400, 'Invalid or disallowed SMTP host');
        if (port < 1 || port > 65535 || !Number.isInteger(port)) return fail(400, 'Invalid SMTP port');
        if (from_addr && !isValidEmail(from_addr)) return fail(400, 'Invalid From email');
        if (to_addr && !isValidEmail(to_addr)) return fail(400, 'Invalid To email');

        const existing = store.getSmtpSettings();
        const pass_enc =
          rawPass === '********'
            ? existing?.pass_enc || ''
            : rawPass
              ? encryptSecret(rawPass, JWT_SECRET)
              : '';

        store.saveSmtpSettings({
          host,
          port,
          user: smtpUser,
          pass_enc,
          from_addr,
          to_addr,
          require_tls,
        });
        return send({ ok: true });
      }
      case 'admin/test-email': {
        const result = await sendTestEmails({ store, jwtSecret: JWT_SECRET, studio: currentStudio() });
        return send({ result, emails: store.listEmails() });
      }
      case 'admin/password': {
        const current = String(body?.currentPassword || '');
        const nextPass = String(body?.newPassword || '');
        if (nextPass.length < 8 || nextPass.length > 128) {
          return fail(400, 'New password must be 8–128 characters');
        }
        if (!(await verifyPassword(current, user.password_hash))) {
          return fail(401, 'Current password is incorrect');
        }
        const newHash = await hashPassword(nextPass);
        const updatedUser = store.updateUserPassword(user.id, newHash);
        const newToken = signToken(updatedUser, JWT_SECRET);
        setAuthCookie(res, newToken, isHttps);
        return send({ user: getSafeUser(updatedUser) });
      }
      default:
        return fail(404);
    }
  } catch (err) {
    return fail(err?.status || 400, err?.message || 'Bad request');
  }
};
