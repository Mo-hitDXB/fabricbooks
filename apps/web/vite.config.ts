import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { BRANDING } from '../../branding.config.ts';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** Copies the on-device text reader (OCR) into public/ocr so "Fill from photo" works offline, with no CDN. */
function ocrAssets() {
  const req = createRequire(import.meta.url);
  const out = join(import.meta.dirname, 'public', 'ocr');
  const core = dirname(req.resolve('tesseract.js-core/package.json'));
  const files: [string, string][] = [
    [join(dirname(req.resolve('tesseract.js/package.json')), 'dist', 'worker.min.js'), 'worker.min.js'],
    ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((n) => [join(core, n), join('core', n)] as [string, string]),
    [join(dirname(req.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int', 'eng.traineddata.gz'), join('lang', 'eng.traineddata.gz')],
  ];
  return {
    name: 'fabricbooks-ocr-assets',
    buildStart() {
      for (const [from, to] of files) {
        const dest = join(out, to);
        if (existsSync(dest) && statSync(dest).size === statSync(from).size) continue;
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(from, dest);
      }
    },
  };
}

// `base: './'` lets the same build load from Electron (file://) and Capacitor.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    ocrAssets(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      disable: mode === 'electron' || mode === 'native',
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        name: BRANDING.appName,
        short_name: BRANDING.shortName,
        description: BRANDING.tagline,
        theme_color: BRANDING.colors.primary,
        background_color: BRANDING.colors.background,
        display: 'standalone',
        start_url: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024, globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // the photo reader (~15 MB) is downloaded on first use only, then kept for offline use
        globIgnores: ['ocr/**'],
        runtimeCaching: [{ urlPattern: /\/ocr\//, handler: 'CacheFirst', options: { cacheName: 'ocr', expiration: { maxEntries: 10 } } }],
      },
    }),
  ],
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '1.0.0') },
  build: { outDir: 'dist', chunkSizeWarningLimit: 4000, target: 'es2022' },
  server: { port: 5173 },
}));
