const fs = require('fs');
const http = require('http');
const os = require('os');
const { applySecurityHeaders } = require('./lib/security');

process.chdir(__dirname);

const PORT = Number(process.env.PORT) || 3080;
const LAN_MODE =
  process.argv.includes('--lan') ||
  process.env.LAN === 'yes' ||
  process.env.HOST === '0.0.0.0';
const HOST = LAN_MODE ? '0.0.0.0' : '127.0.0.1';

const files = new Map();
const mounts = {
  '': 'public',
  three: 'node_modules/three/build',
  inter: 'node_modules/@fontsource/inter/files',
  'space-grotesk': 'node_modules/@fontsource/space-grotesk/files',
};

for (const [prefix, folder] of Object.entries(mounts)) {
  if (!fs.existsSync(folder)) continue;
  for (const name of fs.readdirSync(folder)) {
    const key = '/' + (prefix ? prefix + '/' : '') + name;
    files.set(key, folder + '/' + name);
  }
}

const mimeTypes = {
  js: 'text/javascript; charset=utf-8',
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  woff2: 'font/woff2',
};

const pageRoutes = new Set([
  '/',
  '/about',
  '/services',
  '/portfolio',
  '/process',
  '/contact',
  '/admin',
]);

const allowedHosts = new Set([
  `127.0.0.1:${PORT}`,
  `localhost:${PORT}`,
  ...(process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
]);
const lanHostPattern = new RegExp(
  `^(192\\.168\\.\\d{1,3}\\.\\d{1,3}|10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|172\\.(1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}|[a-z0-9-]+\\.local):${PORT}$`
);

function isAllowedHost(host, req) {
  if (process.env.ALLOW_ANY_HOST === 'yes' || process.env.VERCEL || req.headers['x-vercel-id']) {
    return true;
  }
  if (allowedHosts.has(host)) return true;
  return LAN_MODE && lanHostPattern.test(host);
}

const api = require('./local');

const server = http.createServer((req, res) => {
  const host = (req.headers.host || '').toLowerCase();
  if (!isAllowedHost(host, req)) {
    return res.writeHead(403).end();
  }

  const pathname = (req.url || '/').split('?')[0];
  if (pathname.startsWith('/api/') || pathname.startsWith('/media/')) {
    return api(req, res, pathname);
  }

  const mapped = pageRoutes.has(pathname) ? '/index.html' : pathname;
  const file = files.get(mapped);
  if (!file || !fs.existsSync(file)) {
    return res.writeHead(404).end();
  }

  const ext = file.split('.').pop().toLowerCase();
  res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
  applySecurityHeaders(res);
  fs.createReadStream(file).pipe(res);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other server or set PORT=<port>.`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`Local:   http://127.0.0.1:${PORT}`);
  if (LAN_MODE) {
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
      for (const iface of list || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          console.log(`Network (${name}): http://${iface.address}:${PORT}`);
        }
      }
    }
  }
});
