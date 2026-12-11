import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { BRANDING } from '../../branding.config.ts';

// `base: './'` lets the same build load from Electron (file://) and Capacitor.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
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
      workbox: { maximumFileSizeToCacheInBytes: 8 * 1024 * 1024, globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
    }),
  ],
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '1.0.0') },
  build: { outDir: 'dist', chunkSizeWarningLimit: 4000, target: 'es2022' },
  server: { port: 5173 },
}));
