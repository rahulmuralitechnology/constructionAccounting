import { defineConfig } from '@playwright/test';
import { DEPLOY_URL } from './e2e/support/deployment';

const crossBrowser = process.env.PLAYWRIGHT_CROSS_BROWSER === '1';

export default defineConfig({
  testDir: './e2e/full-flow',
  globalSetup: './e2e/full-flow/global-setup.mjs',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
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
    headless: true,
    viewport: { width: 1366, height: 840 },
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' as const },
    },
    ...(crossBrowser
      ? [
          {
            name: 'firefox',
            use: { browserName: 'firefox' as const },
          },
          {
            name: 'webkit',
            use: { browserName: 'webkit' as const },
          },
        ]
      : []),
  ],
});
