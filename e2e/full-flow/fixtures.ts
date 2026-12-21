import { test as base, expect, type Page } from '@playwright/test';

export type FullFlowTarget = 'web' | 'desktop';

interface FullFlowFixtures {
  /** Headless-by-default Chromium page inheriting screenshot, video, and trace capture from config. */
  appPage: Page;
  target: FullFlowTarget;
  /** Navigates cleanly to an app route and waits for DOM ready. */
  openRoute: (route: string) => Promise<void>;
}

export const test = base.extend<FullFlowFixtures>({
  baseURL: async ({ baseURL }, use) => {
    await use(process.env.LEDGERWORKS_DEPLOY_URL ?? baseURL);
  },

  target: async ({}, use, testInfo) => {
    await use(testInfo.project.name === 'desktop' ? 'desktop' : 'web');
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

    try {
      await page.goto('/');
    } catch (err) {
      if (err instanceof Error && err.message.includes('ERR_NO_BUFFER_SPACE')) {
        await page.waitForTimeout(1000);
        await page.goto('/');
      } else {
        throw err;
      }
    }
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
