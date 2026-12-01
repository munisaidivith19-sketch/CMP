import { defineConfig, devices } from '@playwright/test';
import { API_PORT, WEB_PORT, WEB_URL, CLIENT_DIR } from './scripts/env.mjs';

/**
 * End-to-end tests for the CMP web app. Each run starts (or reuses) an API on
 * port 5055 against the throw-away local `cmp_e2e` database and a Vite dev
 * server on 5174 that proxies to it — never the developer's servers or Atlas.
 * Tests share one seeded database, so they run one at a time.
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './scripts/global-setup.mjs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node scripts/start-api.mjs',
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      cwd: CLIENT_DIR,
      env: { VITE_API_PROXY: `http://localhost:${API_PORT}` },
      url: WEB_URL,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
