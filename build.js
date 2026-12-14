const fs = require('fs');
const path = require('path');

process.chdir(__dirname);

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('public', 'dist', { recursive: true });

const copies = [
  ['node_modules/three/build/three.module.js', 'dist/three/three.module.js'],
  ['node_modules/three/build/three.core.js', 'dist/three/three.core.js'],
  ['node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2', 'dist/inter/inter-latin-400-normal.woff2'],
  ['node_modules/@fontsource/inter/files/inter-latin-500-normal.woff2', 'dist/inter/inter-latin-500-normal.woff2'],
  ['node_modules/@fontsource/inter/files/inter-latin-600-normal.woff2', 'dist/inter/inter-latin-600-normal.woff2'],
  ['node_modules/@fontsource/inter/files/inter-latin-700-normal.woff2', 'dist/inter/inter-latin-700-normal.woff2'],
  ['node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-500-normal.woff2', 'dist/space-grotesk/space-grotesk-latin-500-normal.woff2'],
  ['node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2', 'dist/space-grotesk/space-grotesk-latin-700-normal.woff2'],
];

for (const [src, dest] of copies) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing build asset: ${src}`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

console.log(`Built dist/ with ${copies.length} bundled assets`);
