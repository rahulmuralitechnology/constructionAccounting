import type { Page } from '@playwright/test';
import type { Company } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

/** Nothing listens on the discard port, so connections are refused straight away. */
const UNREACHABLE = 'https://127.0.0.1:9';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

const signInHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' });
const connectionNote = (page: Page) => page.getByRole('region', { name: 'Server connection' });
const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'Main menu' });

test.describe('F0.12 Windows app shell (online)', () => {
  test.skip(({ target }) => target !== 'desktop', 'The app shell is verified in the desktop app.');

  test('connects over the office network when the server is reachable there', async ({
    playwright,
  }) => {
    const desktop = await launchDesktop(playwright, {
      profileDir: newProfileDir(),
      servers: { lan: DEPLOY_URL, tailscale: UNREACHABLE },
    });
    try {
      await expect(signInHeading(desktop.page)).toBeVisible();
      await expect(connectionNote(desktop.page)).toContainText(
        'Connected over Office network (LAN)',
      );
      await expect(connectionNote(desktop.page)).toContainText(DEPLOY_URL);
    } finally {
      await desktop.close();
    }
  });

  test('falls back to Tailscale when the office network is unreachable', async ({ playwright }) => {
    const desktop = await launchDesktop(playwright, {
      profileDir: newProfileDir(),
      servers: { lan: UNREACHABLE, tailscale: DEPLOY_URL },
    });
    try {
      await expect(signInHeading(desktop.page)).toBeVisible();
      await expect(connectionNote(desktop.page)).toContainText('Connected over Tailscale');
      await expect(connectionNote(desktop.page)).toContainText(DEPLOY_URL);
    } finally {
      await desktop.close();
    }
  });

  test('asks for the server address when no server answers, and remembers it', async ({
    playwright,
  }) => {
    const profileDir = newProfileDir();
    const servers = { lan: UNREACHABLE };
    let desktop = await launchDesktop(playwright, { profileDir, servers });
    try {
      const page = desktop.page;
      await expect(
        page.getByRole('heading', { level: 1, name: 'Server connection' }),
      ).toBeVisible();
      await expect(page.getByRole('status')).toContainText(
        `Could not reach the LedgerWorks server at ${UNREACHABLE}`,
      );
      const lan = page.getByLabel('Office network (LAN) address');
      await expect(lan).toHaveValue(UNREACHABLE);

      await lan.fill('ledgerworks.office');
      await page.getByRole('button', { name: 'Save and connect' }).click();
      await expect(
        page.getByText('Enter an address like https://ledgerworks.office:8443'),
      ).toBeVisible();

      await lan.fill(`${DEPLOY_URL}/`);
      await page.getByRole('button', { name: 'Save and connect' }).click();
      await expect(signInHeading(page)).toBeVisible();
      await expect(connectionNote(page)).toContainText('Connected over Office network (LAN)');
      await expect(connectionNote(page)).toContainText(DEPLOY_URL);
    } finally {
      await desktop.close();
    }

    // The saved address wins over the installer default on the next start.
    desktop = await launchDesktop(playwright, { profileDir, servers });
    try {
      await expect(signInHeading(desktop.page)).toBeVisible();
      await expect(connectionNote(desktop.page)).toContainText(DEPLOY_URL);

      await connectionNote(desktop.page).getByRole('button', { name: 'Change server' }).click();
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Server connection' }),
      ).toBeVisible();
      await expect(desktop.page.getByLabel('Office network (LAN) address')).toHaveValue(DEPLOY_URL);
    } finally {
      await desktop.close();
    }
  });

  test('signs in and navigates the same menus as the web app', async ({ playwright, appPage }) => {
    const owner = createUser('shell-owner', { owner: true });
    const admin = createUser('shell-admin');
    const ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    const company: Company = await createCompanyViaApi(ownerApi, 'Shell');
    await ownerApi.dispose();
    grantCompany(admin.email, company.code, 'company_admin');

    // The same user in the browser, for comparison.
    const browser = await playwright.chromium.launch();
    const web = await browser.newPage({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
    await web.goto('/');
    await signIn(web, admin);
    const webMenu = await mainMenu(web).getByRole('button').allInnerTexts();
    await browser.close();
    expect(webMenu).toEqual(expect.arrayContaining(['Users', 'Security settings']));

    // Desktop: signs in over the bridge and shows the same menu.
    await signIn(appPage, admin);
    expect(await mainMenu(appPage).getByRole('button').allInnerTexts()).toEqual(webMenu);

    await mainMenu(appPage).getByRole('button', { name: 'Users' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    await expect(appPage.getByRole('grid', { name: 'Users' })).toBeVisible();
    await appPage.goBack();

    await mainMenu(appPage).getByRole('button', { name: 'Security settings' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    await appPage.goBack();

    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await expect(appPage.getByLabel('Current company')).toHaveText(company.legalName);
    await appPage.getByRole('tab', { name: 'Projects' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    await appPage.getByRole('tab', { name: 'Ledgers' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
  });
});
