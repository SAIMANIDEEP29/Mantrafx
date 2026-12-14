const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const dir =
  process.env.MANTRA_TEST === 'yes'
    ? path.resolve(__dirname, '../../work/test-data')
    : isVercel
      ? '/tmp/mantra-fx-data'
      : path.join(__dirname, 'data');
const mediaDir = path.join(dir, 'media');
fs.mkdirSync(mediaDir, { recursive: true });

const keyFile = path.join(dir, 'admin-password.txt');
const envPass = (process.env.ADMIN_PASSWORD || '').trim();
let password = envPass;
if (!password) {
  if (!fs.existsSync(keyFile)) {
    fs.writeFileSync(keyFile, crypto.randomBytes(18).toString('hex'), { mode: 0o600 });
  }
  password = fs.readFileSync(keyFile, 'utf8').trim();
}

function createStore() {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'mantra.sqlite'));
    db.exec(`
      CREATE TABLE IF NOT EXISTS site(id INTEGER PRIMARY KEY, body TEXT, views INTEGER);
      INSERT OR IGNORE INTO site VALUES(1, '{}', 0);
      CREATE TABLE IF NOT EXISTS quotes(
        id INTEGER PRIMARY KEY,
        body TEXT,
        status TEXT DEFAULT 'New',
        created TEXT DEFAULT CURRENT_TIMESTAMP,
        mail TEXT DEFAULT 'off'
      );
      CREATE TABLE IF NOT EXISTS sessions(
        token TEXT PRIMARY KEY,
        expires INTEGER NOT NULL
      );
    `);

    return {
      getSite() {
        try {
          return JSON.parse(db.prepare('SELECT body FROM site WHERE id = 1').get().body);
        } catch {
          return {};
        }
      },
      incViews() {
        db.exec('UPDATE site SET views = views + 1 WHERE id = 1');
      },
      getViews() {
        return db.prepare('SELECT views FROM site WHERE id = 1').get().views;
      },
      saveSite(body) {
        db.prepare('UPDATE site SET body = ? WHERE id = 1').run(JSON.stringify(body));
      },
      addQuote(clean) {
        const id = db
          .prepare('INSERT INTO quotes(body) VALUES(?)')
          .run(JSON.stringify(clean)).lastInsertRowid;
        return Number(id);
      },
      listQuotes() {
        return db
          .prepare('SELECT * FROM quotes ORDER BY id DESC')
          .all()
          .map((q) => ({ ...q, value: JSON.parse(q.body) }));
      },
      updateQuoteStatus(id, status) {
        return db.prepare('UPDATE quotes SET status = ? WHERE id = ?').run(status, id).changes;
      },
      updateQuoteMail(id, mail) {
        db.prepare('UPDATE quotes SET mail = ? WHERE id = ?').run(mail, id);
      },
      saveSession(token, expires) {
        db.prepare('INSERT INTO sessions(token, expires) VALUES(?, ?)').run(token, expires);
      },
      validSession(token) {
        if (!token) return false;
        db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
        const row = db.prepare('SELECT expires FROM sessions WHERE token = ?').get(token);
        return Boolean(row && row.expires > Date.now());
      },
      deleteSession(token) {
        if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      },
    };
  } catch {
    const stateFile = path.join(dir, 'state.json');
    const load = () => {
      try {
        return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      } catch {
        return { site: {}, views: 0, quotes: [], sessions: {}, nextId: 1 };
      }
    };
    const persist = (s) => fs.writeFileSync(stateFile, JSON.stringify(s));

    return {
      getSite: () => load().site || {},
      incViews: () => {
        const s = load();
        s.views += 1;
        persist(s);
      },
      getViews: () => load().views,
      saveSite: (body) => {
        const s = load();
        s.site = body;
        persist(s);
      },
      addQuote: (clean) => {
        const s = load();
        const id = s.nextId++;
        s.quotes.unshift({
          id,
          body: JSON.stringify(clean),
          value: clean,
          status: 'New',
          created: new Date().toISOString().slice(0, 19).replace('T', ' '),
          mail: 'off',
        });
        persist(s);
        return id;
      },
      listQuotes: () => load().quotes,
      updateQuoteStatus: (id, status) => {
        const s = load();
        const q = s.quotes.find((item) => item.id === id);
        if (!q) return 0;
        q.status = status;
        persist(s);
        return 1;
      },
      updateQuoteMail: (id, mail) => {
        const s = load();
        const q = s.quotes.find((item) => item.id === id);
        if (q) {
          q.mail = mail;
          persist(s);
        }
      },
      saveSession: (token, expires) => {
        const s = load();
        s.sessions[token] = expires;
        persist(s);
      },
      validSession: (token) => {
        if (!token) return false;
        const s = load();
        const exp = s.sessions[token];
        return Boolean(exp && exp > Date.now());
      },
      deleteSession: (token) => {
        if (!token) return;
        const s = load();
        delete s.sessions[token];
        persist(s);
      },
    };
  }
}

const store = createStore();

const mimeToExt = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const extToMime = Object.fromEntries(Object.entries(mimeToExt).map(([k, v]) => [v, k]));
const ALLOWED_STATUSES = new Set(['New', 'In progress', 'Closed']);
const MAX_JSON_BYTES = 200_000;
const MAX_UPLOAD_BYTES = 150_000_000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

let failedLogins = 0;
let lockUntil = 0;

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function trimStr(val, max) {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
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
  const digits = q.phone.replace(/\D/g, '');
  if (!q.name || !q.email || !q.phone || !q.service || !q.brief) return null;
  if (digits.length < 7 || digits.length > 15) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(q.email)) return null;
  return q;
}

function isMediaUrl(url) {
  return typeof url === 'string' && /^\/media\/[0-9a-f-]+\.(jpg|png|webp|webm|mp4)$/.test(url);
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

  const projects = [];
  for (const p of raw.projects.slice(0, 60)) {
    if (!p || typeof p !== 'object') continue;
    const idx = Number.isInteger(p.i) && p.i >= 0 && p.i < 5 ? p.i : 0;
    const item = {
      title: trimStr(p.title, 100) || 'Untitled project',
      i: idx,
      desc: trimStr(p.desc, 400),
    };
    if (isMediaUrl(p.url)) {
      item.url = p.url;
      item.video = Boolean(p.video);
    }
    if (isMediaUrl(p.beforeUrl)) {
      item.beforeUrl = p.beforeUrl;
      item.beforeVideo = Boolean(p.beforeVideo);
    }
    projects.push(item);
  }

  let reel = null;
  if (raw.reel && typeof raw.reel === 'object' && isMediaUrl(raw.reel.url)) {
    reel = { url: raw.reel.url, video: true };
  }

  return { studio, names, desc, projects, reel };
}

function cleanupUnusedMedia(siteData) {
  const referenced = new Set();
  if (siteData.reel?.url) referenced.add(path.basename(siteData.reel.url));
  for (const p of siteData.projects) {
    if (p.url) referenced.add(path.basename(p.url));
    if (p.beforeUrl) referenced.add(path.basename(p.beforeUrl));
  }
  for (const file of fs.readdirSync(mediaDir)) {
    if (/^[0-9a-f-]+\.(jpg|png|webp|webm|mp4)$/.test(file) && !referenced.has(file)) {
      try {
        fs.unlinkSync(path.join(mediaDir, file));
      } catch {}
    }
  }
}

async function notify(id, q) {
  const smtpPath = path.join(__dirname, 'smtp.json');
  if (process.env.MANTRA_TEST === 'yes' || !fs.existsSync(smtpPath)) return;
  try {
    const cfg = JSON.parse(fs.readFileSync(smtpPath, 'utf8'));
    const smtp = require('nodemailer').createTransport({
      host: cfg.host,
      port: Number(cfg.port),
      secure: Number(cfg.port) === 465,
      requireTLS: cfg.requireTLS !== false && Number(cfg.port) !== 465,
      auth: { user: cfg.user, pass: cfg.pass },
    });
    store.updateQuoteMail(id, 'sending');
    const results = await Promise.allSettled([
      smtp.sendMail({
        from: cfg.from,
        to: cfg.to,
        subject: `Mantra FX enquiry #${id}`,
        text: JSON.stringify(q, null, 2),
      }),
      smtp.sendMail({
        from: cfg.from,
        to: q.email,
        subject: 'Mantra FX | Request received',
        text: `Thank you for contacting Mantra FX. We received your request #${id}.`,
      }),
    ]);
    store.updateQuoteMail(id, results.map((r) => r.status).join(' / '));
  } catch {
    store.updateQuoteMail(id, 'failed');
  }
}

function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(JSON.parse(req.body));
      } catch {
        return Promise.reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return Promise.resolve(JSON.parse(req.body.toString('utf8')));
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
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', () => reject(Object.assign(new Error('Stream error'), { status: 400 })));
  });
}

function streamUpload(req, ext) {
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
      if (size > MAX_UPLOAD_BYTES) {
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

module.exports = async (req, res, pathname = (req.url || '/').split('?')[0]) => {
  const fail = (status = 400) => {
    if (!res.headersSent) res.writeHead(status);
    res.end();
  };
  const send = (val = {}) =>
    res
      .writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      })
      .end(JSON.stringify(val));

  try {
    if (/^\/media\/[0-9a-f-]+\.(jpg|png|webp|webm|mp4)$/.test(pathname)) {
      const file = path.join(mediaDir, path.basename(pathname));
      if (!fs.existsSync(file)) return fail(404);
      const stat = fs.statSync(file);
      const size = stat.size;
      const ext = file.split('.').pop();
      const contentType = extToMime[ext] || 'application/octet-stream';

      if (size === 0) {
        res.writeHead(200, {
          'Content-Type': contentType,
          'X-Content-Type-Options': 'nosniff',
          'Content-Length': 0,
        });
        return res.end();
      }

      const rangeMatch = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = rangeMatch ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch && rangeMatch[2] ? Math.min(size - 1, Number(rangeMatch[2])) : size - 1;
      if (start > end || start >= size) return fail(416);

      if (rangeMatch) {
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      }
      res.writeHead(rangeMatch ? 206 : 200, {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }

    if (req.method !== 'POST' || req.headers['x-studio'] !== 'local') {
      return fail(403);
    }

    const route = pathname.slice(5);
    const token = req.headers.cookie?.match(/(?:^|; )studio=([^;]+)/)?.[1];
    if (!['site', 'quote', 'login'].includes(route) && !store.validSession(token)) {
      return fail(401);
    }

    if (route === 'upload') {
      const ext = mimeToExt[req.headers['content-type']];
      if (!ext) return fail(400);
      const url = await streamUpload(req, ext);
      return send({ url });
    }

    const body = await readJsonBody(req);
    const isHttps = isVercel || req.headers['x-forwarded-proto'] === 'https';
    const secureFlag = isHttps ? '; Secure' : '';

    switch (route) {
      case 'site': {
        store.incViews();
        return send(store.getSite());
      }
      case 'login': {
        if (Date.now() < lockUntil) return fail(429);
        if (!password || typeof body?.password !== 'string' || !safeEqual(body.password, password)) {
          failedLogins++;
          if (failedLogins >= 8) {
            lockUntil = Date.now() + 60_000;
            failedLogins = 0;
          }
          return fail(401);
        }
        failedLogins = 0;
        lockUntil = 0;
        const newToken = crypto.randomUUID();
        store.saveSession(newToken, Date.now() + SESSION_TTL_MS);
        res.setHeader(
          'Set-Cookie',
          `studio=${newToken}; HttpOnly; SameSite=Strict; Path=/api${secureFlag}`
        );
        return send();
      }
      case 'logout': {
        store.deleteSession(token);
        res.setHeader(
          'Set-Cookie',
          `studio=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0${secureFlag}`
        );
        return send();
      }
      case 'quote': {
        const clean = sanitizeQuote(body);
        if (!clean) return fail(400);
        const id = store.addQuote(clean);
        notify(id, clean);
        return send({ id });
      }
      case 'admin': {
        return send({ views: store.getViews(), quotes: store.listQuotes() });
      }
      case 'status': {
        const id = Number(body?.id);
        if (!Number.isInteger(id) || id <= 0 || !ALLOWED_STATUSES.has(body?.status)) {
          return fail(400);
        }
        if (store.updateQuoteStatus(id, body.status) === 0) return fail(404);
        return send();
      }
      case 'save': {
        const clean = sanitizeSitePayload(body);
        if (!clean) return fail(400);
        store.saveSite(clean);
        cleanupUnusedMedia(clean);
        return send();
      }
      default:
        return fail(404);
    }
  } catch (err) {
    return fail(err?.status || 400);
  }
};
