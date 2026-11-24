import type { APIRequestContext, Browser, Page } from '@playwright/test';
import type { Company, ManagedUser, Project } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openProjects(page: Page) {
  await page.getByRole('tab', { name: 'Projects' }).click();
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

test.describe('F0.09 Role-based permissions per company and project', () => {
  test.skip(({ target }) => target !== 'web', 'Permissions are verified in the web app.');

  let owner: TestUser;
  let ownerApi: APIRequestContext;
  let company: Company;
  let ledgerName: string;
  let towerA: Project;
  let towerB: Project;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('perm-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    company = await createCompanyViaApi(ownerApi, 'perm');
    ledgerName = `Site cash ${randomDigits(5)}`;
    const ledger = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: ledgerName, nature: 'asset' },
    });
    expect(ledger.status()).toBe(201);
    towerA = await createProjectViaApi(ownerApi, company, `Tower A ${randomDigits(4)}`);
    towerB = await createProjectViaApi(ownerApi, company, `Tower B ${randomDigits(4)}`);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('an auditor sees records but no create or edit actions', async ({ appPage }) => {
    const auditor = createUser('perm-auditor');
    grantCompany(auditor.email, company.code, 'auditor');
    await signIn(appPage, auditor);
    await openCompany(appPage, company);

    await expect(appPage.getByLabel('Your role')).toHaveText('Read-only Auditor');
    await expect(rows(appPage, 'Ledgers').filter({ hasText: ledgerName })).toHaveCount(1);
    await expect(appPage.getByRole('button', { name: 'New ledger' })).toHaveCount(0);

    await openProjects(appPage);
    await expect(rows(appPage, 'Projects').filter({ hasText: towerA.name })).toHaveCount(1);
    await expect(rows(appPage, 'Projects').filter({ hasText: towerB.name })).toHaveCount(1);
    await expect(appPage.getByRole('button', { name: 'New project' })).toHaveCount(0);

    await rows(appPage, 'Projects').filter({ hasText: towerA.name }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: towerA.name })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Add to project' })).toHaveCount(0);
    await expect(appPage.getByLabel(/^Person/)).toHaveCount(0);

    // The API refuses even if the request is made directly.
    const create = await appPage.request.post(`${DEPLOY_URL}/api/c/${company.id}/ledgers`, {
      data: { name: 'Auditor ledger', nature: 'asset' },
    });
    expect(create.status()).toBe(403);
    expect(((await create.json()) as { message: string }).message).toBe(
      'Your role (Read-only Auditor) does not allow you to create accounting records in this company.',
    );
  });

  test('a project manager only sees the projects they are assigned to', async ({ appPage }) => {
    const manager = createUser('perm-pm');
    grantCompany(manager.email, company.code, 'project_manager');

    // The owner puts the manager on Tower A's team.
    await signIn(appPage, owner);
    await openCompany(appPage, company);
    await openProjects(appPage);
    await rows(appPage, 'Projects').filter({ hasText: towerA.name }).click();
    await appPage.getByRole('combobox', { name: /^Person/ }).click();
    await appPage.getByRole('option', { name: new RegExp(`^${manager.displayName}`) }).click();
    await appPage.getByRole('button', { name: 'Add to project' }).click();
    const team = appPage.getByRole('list', { name: 'Project team' });
    await expect(team).toContainText(manager.displayName);
    await expect(team).toContainText('Project Manager');

    const managerPage = await otherBrowser(appPage.context().browser()!);
    await signIn(managerPage, manager);
    await openCompany(managerPage, company);
    await openProjects(managerPage);
    await expect(
      managerPage.getByText('You see only the projects you are assigned to.'),
    ).toBeVisible();
    await expect(rows(managerPage, 'Projects').filter({ hasText: towerA.name })).toHaveCount(1);
    await expect(rows(managerPage, 'Projects').filter({ hasText: towerB.name })).toHaveCount(0);
    await expect(managerPage.getByRole('button', { name: 'New project' })).toHaveCount(0);

    await rows(managerPage, 'Projects').filter({ hasText: towerA.name }).click();
    await expect(managerPage.getByRole('heading', { level: 1, name: towerA.name })).toBeVisible();

    await managerPage.goto(`/c/${company.id}/projects/${towerB.id}`);
    await expect(
      managerPage.getByRole('heading', { level: 1, name: 'Access denied' }),
    ).toBeVisible();
    await expect(managerPage.getByRole('alert')).toHaveText(
      'You are not assigned to this project.',
    );
    await expect(managerPage.getByText(towerB.name)).toHaveCount(0);
    const direct = await managerPage.request.get(
      `${DEPLOY_URL}/api/c/${company.id}/projects/${towerB.id}`,
    );
    expect(direct.status()).toBe(403);

    // Removing the manager from the team removes their access.
    await appPage
      .getByRole('button', { name: `Remove ${manager.displayName} from the project` })
      .click();
    await expect(appPage.getByText('Nobody is assigned to this project yet.')).toBeVisible();
    await managerPage.goto(`/c/${company.id}/projects`);
    await expect(
      managerPage.getByText('You have not been assigned to any project yet.'),
    ).toBeVisible();
    await managerPage.context().close();
  });

  test('an action the API forbids shows the error message in the UI', async ({ appPage }) => {
    const accountant = createUser('perm-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    await signIn(appPage, accountant);
    await openCompany(appPage, company);
    await expect(appPage.getByLabel('Your role')).toHaveText('Accountant');

    await appPage.getByRole('button', { name: 'New ledger' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New ledger' });
    await dialog.getByLabel(/^Ledger name/).fill(`Retention ${randomDigits(5)}`);

    // Meanwhile an administrator reduces the accountant to read-only.
    const users = (await (await ownerApi.get('/api/users')).json()) as ManagedUser[];
    const accountantId = users.find((user) => user.email === accountant.email)!.id;
    const downgrade = await ownerApi.put(`/api/users/${accountantId}/memberships`, {
      data: { companyId: company.id, role: 'auditor' },
    });
    expect(downgrade.status()).toBe(200);

    await dialog.getByRole('button', { name: 'Create ledger' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'Your role (Read-only Auditor) does not allow you to create accounting records in this company.',
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await appPage.reload();
    await expect(appPage.getByLabel('Your role')).toHaveText('Read-only Auditor');
    await expect(appPage.getByRole('button', { name: 'New ledger' })).toHaveCount(0);
  });
});
