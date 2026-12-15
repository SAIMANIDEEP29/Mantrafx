const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validateJwtSecret, hashPassword } = require('./auth');

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const dir =
  process.env.MANTRA_TEST === 'yes'
    ? path.resolve(__dirname, '../../../work/test-data')
    : isVercel
      ? '/tmp/mantra-fx-data'
      : path.resolve(__dirname, '../data');

const mediaDir = path.join(dir, 'media');
fs.mkdirSync(mediaDir, { recursive: true });

function resolveJwtSecret() {
  if (validateJwtSecret(process.env.JWT_SECRET)) {
    return process.env.JWT_SECRET.trim();
  }
  const secretFile = path.join(dir, 'jwt-secret.txt');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (validateJwtSecret(existing)) return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

const JWT_SECRET = resolveJwtSecret();

function resolveInitialAdminPassword() {
  const envPass = (process.env.SEED_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || '').trim();
  if (envPass) return envPass;
  const keyFile = path.join(dir, 'admin-password.txt');
  if (fs.existsSync(keyFile)) {
    const existing = fs.readFileSync(keyFile, 'utf8').trim();
    if (existing) return existing;
  }
  const generated = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(keyFile, generated, { mode: 0o600 });
  return generated;
}

function createStore() {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'mantra.sqlite'));
    db.exec(`
      CREATE TABLE IF NOT EXISTS users(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        password_hash TEXT NOT NULL,
        token_version INTEGER NOT NULL DEFAULT 0,
        created TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS site(
        id INTEGER PRIMARY KEY,
        body TEXT NOT NULL,
        views INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO site VALUES(1, '{}', 0);
      CREATE TABLE IF NOT EXISTS smtp_settings(
        id INTEGER PRIMARY KEY,
        host TEXT DEFAULT '',
        port INTEGER DEFAULT 587,
        user TEXT DEFAULT '',
        pass_enc TEXT DEFAULT '',
        from_addr TEXT DEFAULT '',
        to_addr TEXT DEFAULT '',
        require_tls INTEGER DEFAULT 1
      );
      INSERT OR IGNORE INTO smtp_settings(id) VALUES(1);
      CREATE TABLE IF NOT EXISTS quotes(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT DEFAULT '',
        user_id INTEGER DEFAULT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'New',
        notes TEXT DEFAULT '',
        created TEXT DEFAULT CURRENT_TIMESTAMP,
        mail TEXT DEFAULT 'off'
      );
      CREATE TABLE IF NOT EXISTS email_notifications(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quote_id INTEGER,
        recipient_type TEXT NOT NULL,
        recipient_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        preview TEXT NOT NULL,
        status TEXT NOT NULL,
        error TEXT DEFAULT '',
        created TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS otp_codes(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purpose TEXT NOT NULL,
        target TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const cols = db.prepare('PRAGMA table_info(quotes)').all().map((c) => c.name);
    if (!cols.includes('code')) db.exec("ALTER TABLE quotes ADD COLUMN code TEXT DEFAULT ''");
    if (!cols.includes('notes')) db.exec("ALTER TABLE quotes ADD COLUMN notes TEXT DEFAULT ''");
    if (!cols.includes('user_id')) db.exec('ALTER TABLE quotes ADD COLUMN user_id INTEGER DEFAULT NULL');

    return {
      mode: isVercel ? 'DB: Vercel Temp SQLite' : 'DB: Local SQLite',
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
      getAdminUser() {
        return db.prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1").get() || null;
      },
      getUserByEmail(email) {
        return db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email) || null;
      },
      getUserById(id) {
        return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
      },
      createUser({ email, name, role, password_hash }) {
        const res = db
          .prepare('INSERT INTO users(email, name, role, password_hash, token_version) VALUES(?, ?, ?, ?, 0)')
          .run(email, name, role, password_hash);
        return this.getUserById(Number(res.lastInsertRowid));
      },
      updateUserPassword(id, password_hash) {
        db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(
          password_hash,
          id
        );
        return this.getUserById(id);
      },
      listUsersWithCounts() {
        return db
          .prepare(
            `SELECT u.id, u.email, u.name, u.role, u.created, COUNT(q.id) AS quoteCount
             FROM users u LEFT JOIN quotes q ON q.user_id = u.id
             GROUP BY u.id ORDER BY u.id DESC`
          )
          .all();
      },
      updateUserRoleAndName(id, name, role) {
        const existing = this.getUserById(id);
        if (!existing) return null;
        const bumpTv = existing.role !== role ? 1 : 0;
        db.prepare('UPDATE users SET name = ?, role = ?, token_version = token_version + ? WHERE id = ?').run(
          name,
          role,
          bumpTv,
          id
        );
        return this.getUserById(id);
      },
      deleteUser(id) {
        db.prepare('UPDATE quotes SET user_id = NULL WHERE user_id = ?').run(id);
        return db.prepare('DELETE FROM users WHERE id = ?').run(id).changes;
      },
      addQuote(code, clean, userId = null) {
        const res = db
          .prepare('INSERT INTO quotes(code, user_id, body) VALUES(?, ?, ?)')
          .run(code, userId, JSON.stringify(clean));
        return this.getQuoteById(Number(res.lastInsertRowid));
      },
      listQuotesByUser(userId) {
        return db
          .prepare('SELECT * FROM quotes WHERE user_id = ? ORDER BY id DESC')
          .all(userId)
          .map((q) => ({ ...q, code: q.code || `MFX-${q.id}`, value: JSON.parse(q.body) }));
      },
      getQuoteById(id) {
        const q = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
        if (!q) return null;
        return { ...q, code: q.code || `MFX-${q.id}`, value: JSON.parse(q.body) };
      },
      listQuotes() {
        return db
          .prepare('SELECT * FROM quotes ORDER BY id DESC')
          .all()
          .map((q) => ({ ...q, code: q.code || `MFX-${q.id}`, value: JSON.parse(q.body) }));
      },
      updateQuote(id, status, notes) {
        return db
          .prepare('UPDATE quotes SET status = ?, notes = ? WHERE id = ?')
          .run(status, notes ?? '', id).changes;
      },
      deleteQuote(id) {
        return db.prepare('DELETE FROM quotes WHERE id = ?').run(id).changes;
      },
      updateQuoteMail(id, mail) {
        db.prepare('UPDATE quotes SET mail = ? WHERE id = ?').run(mail, id);
      },
      getSmtpSettings() {
        return db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get();
      },
      saveSmtpSettings({ host, port, user, pass_enc, from_addr, to_addr, require_tls }) {
        db.prepare(
          'UPDATE smtp_settings SET host = ?, port = ?, user = ?, pass_enc = ?, from_addr = ?, to_addr = ?, require_tls = ? WHERE id = 1'
        ).run(host, port, user, pass_enc, from_addr, to_addr, require_tls ? 1 : 0);
      },
      logEmail({ quote_id = null, recipient_type, recipient_email, subject, preview, status, error = '' }) {
        db.prepare(
          'INSERT INTO email_notifications(quote_id, recipient_type, recipient_email, subject, preview, status, error) VALUES(?, ?, ?, ?, ?, ?, ?)'
        ).run(quote_id, recipient_type, recipient_email, subject, preview, status, error);
      },
      listEmails() {
        return db.prepare('SELECT * FROM email_notifications ORDER BY id DESC LIMIT 100').all();
      },
      saveOtp({ purpose, target, code_hash, expires_at }) {
        db.prepare('DELETE FROM otp_codes WHERE purpose = ? AND target = ?').run(purpose, target);
        db.prepare('INSERT INTO otp_codes(purpose, target, code_hash, expires_at) VALUES(?, ?, ?, ?)').run(
          purpose,
          target,
          code_hash,
          expires_at
        );
      },
      getLatestOtp(purpose, target) {
        return (
          db
            .prepare('SELECT * FROM otp_codes WHERE purpose = ? AND target = ? ORDER BY id DESC LIMIT 1')
            .get(purpose, target) || null
        );
      },
      incrementOtpAttempts(id) {
        db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(id);
      },
      markOtpUsed(id) {
        db.prepare('UPDATE otp_codes SET used = 1 WHERE id = ?').run(id);
      },
    };
  } catch {
    const stateFile = path.join(dir, 'state.json');
    const load = () => {
      try {
        return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      } catch {
        return {
          site: {},
          views: 0,
          users: [],
          quotes: [],
          emails: [],
          otps: [],
          smtp: { host: '', port: 587, user: '', pass_enc: '', from_addr: '', to_addr: '', require_tls: 1 },
          nextQuoteId: 1,
          nextUserId: 1,
          nextEmailId: 1,
          nextOtpId: 1,
        };
      }
    };
    const persist = (s) => fs.writeFileSync(stateFile, JSON.stringify(s));

    return {
      mode: isVercel ? 'DB: Vercel Temp JSON' : 'DB: Local JSON Fallback',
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
      getAdminUser: () => load().users.find((u) => u.role === 'admin') || null,
      getUserByEmail: (email) => load().users.find((u) => u.email.toLowerCase() === email.toLowerCase()) || null,
      getUserById: (id) => load().users.find((u) => u.id === id) || null,
      createUser: ({ email, name, role, password_hash }) => {
        const s = load();
        const user = {
          id: s.nextUserId++,
          email,
          name,
          role,
          password_hash,
          token_version: 0,
          created: new Date().toISOString(),
        };
        s.users.push(user);
        persist(s);
        return user;
      },
      updateUserPassword: (id, password_hash) => {
        const s = load();
        const u = s.users.find((item) => item.id === id);
        if (!u) return null;
        u.password_hash = password_hash;
        u.token_version += 1;
        persist(s);
        return u;
      },
      listUsersWithCounts: () => {
        const s = load();
        return s.users.map(({ password_hash, token_version, ...safe }) => ({
          ...safe,
          quoteCount: s.quotes.filter((q) => q.user_id === safe.id).length,
        }));
      },
      updateUserRoleAndName: (id, name, role) => {
        const s = load();
        const u = s.users.find((item) => item.id === id);
        if (!u) return null;
        if (u.role !== role) u.token_version += 1;
        u.name = name;
        u.role = role;
        persist(s);
        return u;
      },
      deleteUser: (id) => {
        const s = load();
        const len = s.users.length;
        s.users = s.users.filter((u) => u.id !== id);
        s.quotes.forEach((q) => {
          if (q.user_id === id) q.user_id = null;
        });
        persist(s);
        return len - s.users.length;
      },
      addQuote: (code, clean, userId = null) => {
        const s = load();
        const q = {
          id: s.nextQuoteId++,
          code,
          user_id: userId,
          body: JSON.stringify(clean),
          value: clean,
          status: 'New',
          notes: '',
          created: new Date().toISOString().slice(0, 19).replace('T', ' '),
          mail: 'off',
        };
        s.quotes.unshift(q);
        persist(s);
        return q;
      },
      listQuotesByUser: (userId) => load().quotes.filter((q) => q.user_id === userId),
      getQuoteById: (id) => load().quotes.find((q) => q.id === id) || null,
      listQuotes: () => load().quotes,
      updateQuote: (id, status, notes) => {
        const s = load();
        const q = s.quotes.find((item) => item.id === id);
        if (!q) return 0;
        q.status = status;
        q.notes = notes ?? '';
        persist(s);
        return 1;
      },
      deleteQuote: (id) => {
        const s = load();
        const len = s.quotes.length;
        s.quotes = s.quotes.filter((q) => q.id !== id);
        persist(s);
        return len - s.quotes.length;
      },
      updateQuoteMail: (id, mail) => {
        const s = load();
        const q = s.quotes.find((item) => item.id === id);
        if (q) {
          q.mail = mail;
          persist(s);
        }
      },
      getSmtpSettings: () => load().smtp,
      saveSmtpSettings: (smtp) => {
        const s = load();
        s.smtp = { ...s.smtp, ...smtp, require_tls: smtp.require_tls ? 1 : 0 };
        persist(s);
      },
      logEmail: (entry) => {
        const s = load();
        s.emails.unshift({
          id: s.nextEmailId++,
          ...entry,
          created: new Date().toISOString().slice(0, 19).replace('T', ' '),
        });
        s.emails = s.emails.slice(0, 100);
        persist(s);
      },
      listEmails: () => load().emails,
      saveOtp: ({ purpose, target, code_hash, expires_at }) => {
        const s = load();
        s.otps = (s.otps || []).filter((o) => !(o.purpose === purpose && o.target === target));
        s.otps.unshift({ id: s.nextOtpId++, purpose, target, code_hash, attempts: 0, expires_at, used: 0 });
        persist(s);
      },
      getLatestOtp: (purpose, target) => {
        const s = load();
        return (s.otps || []).find((o) => o.purpose === purpose && o.target === target) || null;
      },
      incrementOtpAttempts: (id) => {
        const s = load();
        const o = (s.otps || []).find((item) => item.id === id);
        if (o) {
          o.attempts += 1;
          persist(s);
        }
      },
      markOtpUsed: (id) => {
        const s = load();
        const o = (s.otps || []).find((item) => item.id === id);
        if (o) {
          o.used = 1;
          persist(s);
        }
      },
    };
  }
}

const store = createStore();
let seedPromise = null;

function ensureAdminSeeded() {
  if (store.getAdminUser()) return Promise.resolve();
  if (!seedPromise) {
    seedPromise = (async () => {
      if (store.getAdminUser()) return;
      const initialPass = resolveInitialAdminPassword();
      const hash = await hashPassword(initialPass);
      store.createUser({
        email: (process.env.SEED_ADMIN_EMAIL || 'mantra.fx.26@gmail.com').trim(),
        name: 'Mantra FX Admin',
        role: 'admin',
        password_hash: hash,
      });
    })();
  }
  return seedPromise;
}

module.exports = {
  dir,
  mediaDir,
  isVercel,
  JWT_SECRET,
  store,
  ensureAdminSeeded,
};
