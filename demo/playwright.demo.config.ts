import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './roles',
  testMatch: '**/record.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 600_000,
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    headless: false,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    video: {
      mode: 'on',
      size: { width: 1920, height: 1080 },
    },
  },
});
