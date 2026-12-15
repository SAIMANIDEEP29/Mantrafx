const fs = require('fs');
const path = require('path');
const { decryptSecret } = require('./crypto');
const { escapeHtml, isValidSmtpHost } = require('./validation');

function loadSmtpConfig(store, jwtSecret) {
  const row = store.getSmtpSettings();
  if (row && row.host && row.user && row.pass_enc) {
    return {
      host: row.host,
      port: Number(row.port) || 587,
      user: row.user,
      pass: decryptSecret(row.pass_enc, jwtSecret),
      from: row.from_addr || row.user,
      to: row.to_addr || '',
      requireTLS: row.require_tls !== 0,
    };
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      host: process.env.SMTP_HOST.trim(),
      port: Number(process.env.SMTP_PORT) || 587,
      user: process.env.SMTP_USER.trim(),
      pass: process.env.SMTP_PASS,
      from: (process.env.SMTP_FROM || process.env.SMTP_USER).trim(),
      to: (process.env.SMTP_TO || process.env.SMTP_USER).trim(),
      requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
    };
  }
  const smtpPath = path.resolve(__dirname, '../smtp.json');
  if (fs.existsSync(smtpPath)) {
    try {
      return JSON.parse(fs.readFileSync(smtpPath, 'utf8'));
    } catch {
      return null;
    }
  }
  return null;
}

async function deliverEmail({ store, jwtSecret, quoteId = null, recipientType, to, subject, html, preview }) {
  const cfg = loadSmtpConfig(store, jwtSecret);
  if (!to) return 'skipped';

  if (process.env.MANTRA_TEST === 'yes' || !cfg || !cfg.host || !cfg.user || !cfg.pass) {
    store.logEmail({
      quote_id: quoteId,
      recipient_type: recipientType,
      recipient_email: to,
      subject,
      preview,
      status: 'simulated_logged',
      error: '',
    });
    return 'simulated_logged';
  }

  if (!isValidSmtpHost(cfg.host)) {
    const err = 'Blocked invalid or private SMTP host';
    store.logEmail({
      quote_id: quoteId,
      recipient_type: recipientType,
      recipient_email: to,
      subject,
      preview,
      status: 'failed',
      error: err,
    });
    return 'failed';
  }

  try {
    const port = Number(cfg.port) || 587;
    const transporter = require('nodemailer').createTransport({
      host: cfg.host,
      port,
      secure: port === 465,
      requireTLS: cfg.requireTLS !== false && port !== 465,
      auth: { user: cfg.user, pass: cfg.pass },
    });
    await transporter.sendMail({
      from: cfg.from || cfg.user,
      to,
      subject,
      text: preview,
      html,
    });
    store.logEmail({
      quote_id: quoteId,
      recipient_type: recipientType,
      recipient_email: to,
      subject,
      preview,
      status: 'sent',
      error: '',
    });
    return 'sent';
  } catch (err) {
    store.logEmail({
      quote_id: quoteId,
      recipient_type: recipientType,
      recipient_email: to,
      subject,
      preview,
      status: 'failed',
      error: String(err?.message || 'SMTP send error').slice(0, 300),
    });
    return 'failed';
  }
}

function buildAdminHtml(q, label) {
  const v = q.value;
  return `
    <div style="font-family:Arial,sans-serif;background:#050505;color:#f5f5f5;padding:24px;border:1px solid #d4af37;">
      <h2 style="color:#ffcc00;margin-top:0;">${escapeHtml(label)}</h2>
      <p><strong>Reference:</strong> ${escapeHtml(q.code)}</p>
      <p><strong>Status:</strong> ${escapeHtml(q.status)}</p>
      <p><strong>Client:</strong> ${escapeHtml(v.name)} (${escapeHtml(v.company || 'Individual')})</p>
      <p><strong>Phone:</strong> ${escapeHtml(v.phone)} | <strong>Email:</strong> ${escapeHtml(v.email)}</p>
      <p><strong>Service:</strong> ${escapeHtml(v.service)}</p>
      <p><strong>Deadline:</strong> ${escapeHtml(v.deadline || 'Flexible')}</p>
      <p><strong>Brief:</strong><br>${escapeHtml(v.brief)}</p>
      ${q.notes ? `<p><strong>Admin Notes:</strong><br>${escapeHtml(q.notes)}</p>` : ''}
    </div>
  `;
}

function buildCustomerHtml(q, studio, heading) {
  const v = q.value;
  return `
    <div style="font-family:Arial,sans-serif;background:#050505;color:#f5f5f5;padding:24px;border:1px solid #d4af37;">
      <h2 style="color:#ffcc00;margin-top:0;">${escapeHtml(heading)}</h2>
      <p>Hi ${escapeHtml(v.name)},</p>
      <p>Thank you for reaching out to <strong>Mantra FX</strong>.</p>
      <p><strong>Quote Code:</strong> ${escapeHtml(q.code)}<br>
      <strong>Service:</strong> ${escapeHtml(v.service)}<br>
      <strong>Status:</strong> ${escapeHtml(q.status)}<br>
      <strong>Deadline:</strong> ${escapeHtml(v.deadline || 'Flexible')}</p>
      ${q.notes ? `<p><strong>Studio Note:</strong> ${escapeHtml(q.notes)}</p>` : ''}
      <p style="color:#b8b2a6;font-size:13px;">Mantra FX · +91 ${escapeHtml(studio.phone)} · ${escapeHtml(studio.email)}<br>${escapeHtml(studio.address)}</p>
    </div>
  `;
}

async function notifyNewQuote({ store, jwtSecret, quote, studio }) {
  const cfg = loadSmtpConfig(store, jwtSecret);
  const adminTo = cfg?.to || studio.email || 'mantra.fx.26@gmail.com';
  const v = quote.value;

  const [adminStatus, custStatus] = await Promise.all([
    deliverEmail({
      store,
      jwtSecret,
      quoteId: quote.id,
      recipientType: 'admin',
      to: adminTo,
      subject: `Mantra FX Quote ${quote.code} — ${v.service}`,
      preview: `${v.name} (${v.phone}) requested ${v.service}: ${v.brief.slice(0, 140)}`,
      html: buildAdminHtml(quote, 'New Quotation Enquiry'),
    }),
    deliverEmail({
      store,
      jwtSecret,
      quoteId: quote.id,
      recipientType: 'customer',
      to: v.email,
      subject: `Mantra FX | Request ${quote.code} received`,
      preview: `Hi ${v.name}, we received your ${v.service} quote request (${quote.code}).`,
      html: buildCustomerHtml(quote, studio, 'Your Quote Request Is Received'),
    }),
  ]);
  store.updateQuoteMail(quote.id, `${adminStatus} / ${custStatus}`);
}

async function notifyStatusChange({ store, jwtSecret, quote, studio }) {
  const cfg = loadSmtpConfig(store, jwtSecret);
  const adminTo = cfg?.to || studio.email || 'mantra.fx.26@gmail.com';
  const v = quote.value;

  const [adminStatus, custStatus] = await Promise.all([
    deliverEmail({
      store,
      jwtSecret,
      quoteId: quote.id,
      recipientType: 'admin',
      to: adminTo,
      subject: `Mantra FX Quote ${quote.code} updated → ${quote.status}`,
      preview: `Quote ${quote.code} (${v.name}) status updated to ${quote.status}.`,
      html: buildAdminHtml(quote, `Quote Updated (${quote.status})`),
    }),
    deliverEmail({
      store,
      jwtSecret,
      quoteId: quote.id,
      recipientType: 'customer',
      to: v.email,
      subject: `Mantra FX | Update on request ${quote.code}`,
      preview: `Hi ${v.name}, your request ${quote.code} status is now ${quote.status}.`,
      html: buildCustomerHtml(quote, studio, `Quote Status: ${quote.status}`),
    }),
  ]);
  store.updateQuoteMail(quote.id, `${adminStatus} / ${custStatus}`);
}

async function sendTestEmails({ store, jwtSecret, studio }) {
  const cfg = loadSmtpConfig(store, jwtSecret);
  const adminTo = cfg?.to || studio.email || 'mantra.fx.26@gmail.com';
  const testQuote = {
    id: null,
    code: 'MFX-TEST-0001',
    status: 'New',
    notes: 'Test notification triggered from Mantra FX Admin Settings.',
    value: {
      name: 'Studio Test Client',
      email: adminTo,
      phone: studio.phone || '9640205851',
      company: 'Mantra FX QA',
      service: 'VFX & 3D',
      deadline: '',
      brief: 'Automated dual email test verification.',
    },
  };

  const [adminStatus, custStatus] = await Promise.all([
    deliverEmail({
      store,
      jwtSecret,
      recipientType: 'admin',
      to: adminTo,
      subject: 'Mantra FX | Test Admin Alert',
      preview: `Test admin alert to ${adminTo}`,
      html: buildAdminHtml(testQuote, 'Test Admin Email Alert'),
    }),
    deliverEmail({
      store,
      jwtSecret,
      recipientType: 'customer',
      to: adminTo,
      subject: 'Mantra FX | Test Customer Confirmation',
      preview: `Test customer confirmation to ${adminTo}`,
      html: buildCustomerHtml(testQuote, studio, 'Test Customer Confirmation'),
    }),
  ]);
  return { adminStatus, custStatus };
}

function hasConfiguredSmtp(store, jwtSecret) {
  const cfg = loadSmtpConfig(store, jwtSecret);
  return Boolean(process.env.MANTRA_TEST !== 'yes' && cfg && cfg.host && cfg.user && cfg.pass);
}

async function sendOtpEmail({ store, jwtSecret, to, code, purpose, studio }) {
  const titles = {
    admin_reset: 'Admin Password Reset OTP',
    signup_verify: 'Verify Your Mantra FX Account',
    login_verify: 'Mantra FX Login Verification Code',
    quote_verify: 'Quote Request Verification Code',
  };
  const subjects = {
    admin_reset: `Mantra FX | Admin password reset code: ${code}`,
    signup_verify: `Mantra FX | Verify your new account: ${code}`,
    login_verify: `Mantra FX | Your login verification code: ${code}`,
    quote_verify: `Mantra FX | Verification code for your quote request: ${code}`,
  };
  const title = titles[purpose] || 'Mantra FX Verification Code';
  const subject = subjects[purpose] || `Mantra FX | Your verification code: ${code}`;
  const preview = `Your 6-digit Mantra FX OTP is ${code}. It expires in 10 minutes.`;
  const html = `
    <div style="font-family:Arial,sans-serif;background:#050505;color:#f5f5f5;padding:24px;border:1px solid #d4af37;">
      <h2 style="color:#ffcc00;margin-top:0;">${escapeHtml(title)}</h2>
      <p>Use the 6-digit one-time verification code below. It expires in <strong>10 minutes</strong>.</p>
      <div style="font-size:30px;font-weight:700;letter-spacing:8px;color:#ffcc00;background:#151515;padding:16px 22px;border:1px solid rgba(255,204,0,0.35);display:inline-block;margin:12px 0;">${escapeHtml(code)}</div>
      <p style="color:#b8b2a6;font-size:13px;">If you did not request this code, you can ignore this email.<br>Mantra FX · ${escapeHtml(studio?.email || 'mantra.fx.26@gmail.com')}</p>
    </div>
  `;
  return deliverEmail({
    store,
    jwtSecret,
    quoteId: null,
    recipientType: purpose === 'admin_reset' ? 'admin' : 'customer',
    to,
    subject,
    preview,
    html,
  });
}

module.exports = {
  hasConfiguredSmtp,
  sendOtpEmail,
  notifyNewQuote,
  notifyStatusChange,
  sendTestEmails,
};
