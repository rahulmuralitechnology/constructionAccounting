import type { APIRequestContext, Browser, Page } from '@playwright/test';
import type { Company, ManagedUser, Project } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanyCard, openSideNavItem, signInUi as signIn } from '../support/ui';

async function openCompanyLedgers(page: Page, company: Company) {
  await openCompanyCard(page, company);
  await page.goto(`/c/${company.id}/ledgers`);
  await expect(page.getByRole('heading', { level: 1, name: 'All Accounts' })).toBeVisible();
}

async function openProjects(page: Page) {
  await openSideNavItem(page, 'Workspace', 'Projects');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
}

const rows = (page: Page, grid: string) => page.getByRole('grid', { name: grid }).getByRole('row');

async function otherBrowser(browser: Browser) {
  const context = await browser.newContext({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto('/');
  return page;
}

async function createProjectViaApi(api: APIRequestContext, company: Company, name: string) {
  const response = await api.post(`/api/c/${company.id}/projects`, {
    data: { code: `P-${randomDigits(6)}`, name },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as Project;
}

test.describe('F0.09 Role-based permissions and company isolation (Owner & Accountant)', () => {
  test.skip(({ target }) => target !== 'web', 'Permissions are verified in the web app.');

  let owner: TestUser;
  let ownerApi: APIRequestContext;
  let company: Company;
  let otherCompany: Company;
  let ledgerName: string;
  let towerA: Project;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('perm-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    company = await createCompanyViaApi(ownerApi, 'perm-a');
    otherCompany = await createCompanyViaApi(ownerApi, 'perm-b');
    ledgerName = `Site cash ${randomDigits(5)}`;
    const ledger = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: ledgerName, nature: 'asset' },
    });
    expect(ledger.status()).toBe(201);
    towerA = await createProjectViaApi(ownerApi, company, `Tower A ${randomDigits(4)}`);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('an accountant has full operational access in their assigned company and sees all projects', async ({
    appPage,
  }) => {
    const accountant = createUser('perm-acct-full');
    grantCompany(accountant.email, company.code, 'accountant');

    await signIn(appPage, accountant);
    await openCompanyLedgers(appPage, company);

    await expect(appPage.getByLabel('Your role')).toHaveText('Accountant');
    await expect(rows(appPage, 'Ledgers').filter({ hasText: ledgerName })).toHaveCount(1);
    await expect(appPage.getByRole('button', { name: 'New ledger' })).toBeVisible();

    await openProjects(appPage);
    await expect(rows(appPage, 'Projects').filter({ hasText: towerA.name })).toHaveCount(1);
    await expect(appPage.getByRole('button', { name: 'New project' })).toBeVisible();
  });

  test('an accountant is strictly blocked from unassigned companies at both UI and API levels', async ({
    appPage,
  }) => {
    const accountant = createUser('perm-acct-iso');
    grantCompany(accountant.email, company.code, 'accountant');

    const isolatedPage = await otherBrowser(appPage.context().browser()!);
    await signIn(isolatedPage, accountant);

    const directApi = await isolatedPage.request.get(
      `${DEPLOY_URL}/api/c/${otherCompany.id}/ledgers`,
    );
    expect(directApi.status()).toBe(403);

    const createApi = await isolatedPage.request.post(
      `${DEPLOY_URL}/api/c/${otherCompany.id}/ledgers`,
      { data: { name: 'Intruder ledger', nature: 'asset' } },
    );
    expect(createApi.status()).toBe(403);

    await isolatedPage.goto(`/c/${otherCompany.id}/ledgers`);
    await expect(isolatedPage.getByText(otherCompany.legalName)).toHaveCount(0);
    await isolatedPage.context().close();
  });

  test('an action the API forbids when access is revoked shows an error in the UI', async ({
    appPage,
  }) => {
    const accountant = createUser('perm-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    await signIn(appPage, accountant);
    await openCompanyLedgers(appPage, company);
    await expect(appPage.getByLabel('Your role')).toHaveText('Accountant');

    await appPage.getByRole('button', { name: 'New ledger' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New ledger' });
    await dialog.getByLabel(/^Ledger name/).fill(`Retention ${randomDigits(5)}`);

    // Meanwhile the Owner removes the Accountant's company access.
    const users = (await (await ownerApi.get('/api/users')).json()) as ManagedUser[];
    const accountantId = users.find((user) => user.email === accountant.email)!.id;
    const revoke = await ownerApi.delete(`/api/users/${accountantId}/memberships/${company.id}`);
    expect(revoke.status()).toBe(204);

    await dialog.getByRole('button', { name: 'Create ledger' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });
});
