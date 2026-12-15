import { defineConfig } from '@playwright/test';
import { DEPLOY_URL } from './e2e/support/deployment';

// Tests run against the Docker deployment (`pnpm deploy:up`), which serves the web app and API.
export default defineConfig({
  testDir: './e2e',
  // Every spec shares one deployment, and some stop its services, so specs run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: DEPLOY_URL,
    // Caddy's local certificate authority is not trusted by the test browser.
    ignoreHTTPSErrors: true,
    headless: true,
    viewport: { width: 1366, height: 840 },
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'web', use: { browserName: 'chromium' } },
    // The desktop project launches the Electron build; see e2e/fixtures.ts.
    { name: 'desktop' },
  ],
});
