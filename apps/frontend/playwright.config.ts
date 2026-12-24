import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests against the whole local stack of the root compose.yaml, through the web edge:
 * the production build behind nginx with the real security headers, as CloudFront will serve it.
 * Run them on a fresh database: `scripts/e2e.sh` in the repository root (A8).
 */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:8000',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
