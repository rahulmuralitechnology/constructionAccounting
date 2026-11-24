import { test as base, expect, type Page } from '@playwright/test';
import { launchDesktop } from './support/desktop';

export type AppTarget = 'web' | 'desktop';

interface AppFixtures {
  /** The LedgerWorks window under test: a Chromium page for `web`, the Electron window for `desktop`. */
  appPage: Page;
  target: AppTarget;
  /** Navigates within the app; the desktop build uses hash routing. */
  openRoute: (route: string) => Promise<void>;
}

export const test = base.extend<AppFixtures>({
  target: async ({}, use, testInfo) => {
    await use(testInfo.project.name === 'desktop' ? 'desktop' : 'web');
  },

  // Uses the `playwright` fixture rather than `page` so desktop runs never open a stray browser window.
  appPage: async ({ playwright, headless, baseURL, ignoreHTTPSErrors, target }, use, testInfo) => {
    let page: Page;
    let close: () => Promise<void>;

    if (target === 'desktop') {
      ({ page, close } = await launchDesktop(playwright));
    } else {
      const browser = await playwright.chromium.launch({ headless });
      page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
      await page.goto('/');
      close = () => browser.close();
    }

    await page.waitForLoadState('domcontentloaded');
    await use(page);

    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('failure-screenshot', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    }
    await close();
  },

  openRoute: async ({ appPage, target }, use) => {
    await use(async (route) => {
      if (target === 'desktop') {
        await appPage.evaluate((hash) => {
          window.location.hash = hash;
        }, route);
      } else {
        await appPage.goto(route);
      }
    });
  },
});

export { expect };
