import { defineConfig, devices } from '@playwright/test';

// Runs against the production build (vite preview). Locally it uses the installed Microsoft Edge;
// on CI the Playwright Chromium.
const local = !process.env.CI;
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', ...(local ? { channel: 'msedge' } : {}) },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...(local ? { channel: 'msedge' } : {}), viewport: { width: 1366, height: 860 } }, testIgnore: /phone\.spec/ },
    { name: 'phone', use: { ...devices['Pixel 7'], ...(local ? { channel: 'msedge' } : {}) }, testMatch: /phone\.spec/ },
  ],
  webServer: { command: 'npm run preview -w @fabricbooks/web', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI, timeout: 60_000 },
});
