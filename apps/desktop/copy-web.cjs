// Copies the built web app (apps/web/dist, built with `--mode electron`) into ./web for packaging.
const fs = require('node:fs');
const path = require('node:path');
const src = path.join(__dirname, '..', 'web', 'dist');
const dst = path.join(__dirname, 'web');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('Build the web app first: npm run build:electron -w @fabricbooks/web');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('Copied web app into apps/desktop/web');
