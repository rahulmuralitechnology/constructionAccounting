import { defineConfig } from '@playwright/test';
import { DEPLOY_URL } from './e2e/support/deployment';

const headless = process.env.LEDGERWORKS_E2E_HEADLESS === '1';

export default defineConfig({
  testDir: './e2e/full-flow',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  forbidOnly: !!process.env.CI,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report/full-flow', open: 'never' }],
    ['json', { outputFile: 'test-results/full-flow-results.json' }],
  ],
  use: {
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
    headless,
    viewport: { width: 1366, height: 840 },
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: 'web-headed',
      use: { browserName: 'chromium' },
    },
  ],
});
