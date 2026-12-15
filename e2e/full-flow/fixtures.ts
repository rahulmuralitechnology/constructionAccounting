import { test as base, expect, type Page } from '@playwright/test';

export type FullFlowTarget = 'web';

interface FullFlowFixtures {
  /** Visible headed Chromium page inheriting screenshot, video, and trace capture from config. */
  appPage: Page;
  target: FullFlowTarget;
  /** Navigates cleanly to an app route and waits for DOM ready. */
  openRoute: (route: string) => Promise<void>;
}

export const test = base.extend<FullFlowFixtures>({
  target: async ({}, use) => {
    await use('web');
  },

  appPage: async ({ page }, use, testInfo) => {
    const consoleErrors: string[] = [];

    page.on('pageerror', (err) => {
      consoleErrors.push(`[pageerror] ${err.message}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[console.error] ${msg.text()}`);
      }
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await use(page);

    if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
      await testInfo.attach('browser-console-errors.txt', {
        body: Buffer.from(consoleErrors.join('\n'), 'utf8'),
        contentType: 'text/plain',
      });
    }
  },

  openRoute: async ({ appPage }, use) => {
    await use(async (route: string) => {
      await appPage.goto(route);
      await appPage.waitForLoadState('domcontentloaded');
    });
  },
});

export { expect };
