// Generates every icon, splash screen and store graphic from assets/logo.svg + branding.config.ts.
// Run: npm run icons   (after changing the logo or colours)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BRANDING } from '../branding.config.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = (p) => join(root, p);
const logo = await readFile(out(BRANDING.logoSvg), 'utf8');
const bg = BRANDING.colors.primary;
const paper = BRANDING.colors.background;

// The drawing without its rounded background square, for adaptive / maskable icons and splash screens.
const inner = logo.replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace('</svg>', '').replace(/<rect width="512" height="512"[^>]*\/>/, '');
const svg = (size, body, { fill = null, pad = 0, rounded = 0 } = {}) => {
  const s = 512 / (1 - 2 * pad);
  const off = -pad * s;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${off} ${off} ${s} ${s}">${fill ? `<rect x="${off}" y="${off}" width="${s}" height="${s}" rx="${rounded * s}" fill="${fill}"/>` : ''}${body}</svg>`);
};
const png = async (buf, file, w, h = w) => { await mkdir(dirname(out(file)), { recursive: true }); await sharp(buf, { density: 300 }).resize(w, h).png().toFile(out(file)); };

const full = Buffer.from(logo);                                   // rounded square (desktop, web)
const square = (size) => svg(size, inner, { fill: bg });          // full-bleed (iOS, Play Store, Android legacy)
const fg = (size) => svg(size, inner, { pad: 0.17 });             // adaptive foreground, safe zone
const maskable = (size) => svg(size, inner, { fill: bg, pad: 0.12 });

// ---- web / PWA
await png(full, 'apps/web/public/icons/icon-192.png', 192);
await png(full, 'apps/web/public/icons/icon-512.png', 512);
await png(maskable(512), 'apps/web/public/icons/icon-maskable-512.png', 512);
await png(square(180), 'apps/web/public/icons/apple-touch-icon.png', 180);
await writeFile(out('apps/web/public/favicon.svg'), logo);

// ---- Windows (.ico with PNG frames)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const frames = await Promise.all(icoSizes.map((s) => sharp(full, { density: 300 }).resize(s, s).png().toBuffer()));
const header = Buffer.alloc(6 + 16 * frames.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4);
let offset = header.length;
frames.forEach((f, i) => {
  const e = 6 + i * 16, s = icoSizes[i];
  header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(f.length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += f.length;
});
await mkdir(out('apps/desktop/build'), { recursive: true });
await writeFile(out('apps/desktop/build/icon.ico'), Buffer.concat([header, ...frames]));
await png(full, 'apps/desktop/build/icon.png', 512);

// ---- Android / iOS sources for `npx capacitor-assets generate` (apps/web/assets)
await png(square(1024), 'apps/web/assets/icon-only.png', 1024);
await png(fg(1024), 'apps/web/assets/icon-foreground.png', 1024);
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: bg } }).png().toFile(out('apps/web/assets/icon-background.png'));
const splash = (fill) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732"><rect width="2732" height="2732" fill="${fill}"/><g transform="translate(1066 1066) scale(1.17)">${logo.replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '<svg width="512" height="512" viewBox="0 0 512 512">')}</g></svg>`);
await png(splash(paper), 'apps/web/assets/splash.png', 2732);
await png(splash('#111827'), 'apps/web/assets/splash-dark.png', 2732);

// ---- store listing graphics
await png(square(512), 'store/google-play/icon-512.png', 512);
await png(square(1024), 'store/app-store/icon-1024.png', 1024);
const feature = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500">
  <rect width="1024" height="500" fill="${bg}"/>
  <svg x="90" y="130" width="240" height="240" viewBox="0 0 512 512">${inner}</svg>
  <text x="370" y="235" font-family="Segoe UI, Arial, sans-serif" font-size="74" font-weight="700" fill="#FFFFFF">${BRANDING.appName}</text>
  <text x="372" y="295" font-family="Segoe UI, Arial, sans-serif" font-size="30" fill="${BRANDING.colors.accent}">${BRANDING.tagline.replace(/&/g, '&amp;')}</text>
</svg>`);
await png(feature, 'store/google-play/feature-graphic-1024x500.png', 1024, 500);
console.log('Icons, splash screens and store graphics generated.');
