import type { APIRequestContext, Page } from '@playwright/test';
import type { Company, Ledger } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sql, sqlAsApp, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

function companyList(page: Page) {
  return page.getByRole('list', { name: 'Your companies' });
}

async function openCompany(page: Page, company: Company) {
  await companyList(page).getByRole('button', { name: company.legalName }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
  await expect(page.getByLabel('Current company')).toHaveText(company.legalName);
}

function ledgerRows(page: Page) {
  return page.getByRole('grid', { name: 'Ledgers' }).getByRole('row');
}

async function createLedgerViaApi(request: APIRequestContext, company: Company, name: string) {
  const response = await request.post(`${DEPLOY_URL}/api/c/${company.id}/ledgers`, {
    data: { name, nature: 'asset' },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Ledger;
}

test.describe('F0.07 Separate company data and isolation', () => {
  test.skip(({ target }) => target !== 'web', 'Company isolation is verified in the web app.');

  let owner: TestUser;
  test.beforeAll(() => {
    owner = createUser('iso-owner', { owner: true });
  });

  test('a record created in Company A is not visible in Company B', async ({
    appPage,
    openRoute,
  }) => {
    await signIn(appPage, owner);
    const companyA = await createCompanyViaApi(appPage.request, 'iso-a');
    const companyB = await createCompanyViaApi(appPage.request, 'iso-b');
    const ledgerName = `Site cash ${randomDigits(5)}`;
    await appPage.reload();

    await openCompany(appPage, companyA);
    await appPage.getByRole('button', { name: 'New ledger' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New ledger' });
    await dialog.getByLabel(/^Ledger name/).fill(ledgerName);
    await dialog.getByRole('button', { name: 'Create ledger' }).click();
    await expect(dialog).toBeHidden();
    await expect(ledgerRows(appPage).filter({ hasText: ledgerName })).toHaveCount(1);
    await ledgerRows(appPage).filter({ hasText: ledgerName }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: ledgerName })).toBeVisible();
    const ledgerUrl = appPage.url();

    await appPage.getByRole('button', { name: 'All ledgers' }).click();
    await appPage.getByRole('button', { name: 'Back to home' }).click();
    await openCompany(appPage, companyB);
    await expect(ledgerRows(appPage).filter({ hasText: ledgerName })).toHaveCount(0);
    await expect(appPage.getByText('No ledgers in this company yet.')).toBeVisible();

    // Company A's ledger opened under Company B's address is not found.
    const ledgerId = ledgerUrl.split('/').at(-1)!;
    await openRoute(`/c/${companyB.id}/ledgers/${ledgerId}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible();
    await expect(appPage.getByRole('alert')).toHaveText('Ledger not found.');
  });

  test("a user with access only to Company B cannot open Company A's record by URL", async ({
    appPage,
    openRoute,
    playwright,
  }) => {
    const ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    const companyA = await createCompanyViaApi(ownerApi, 'iso-a');
    const companyB = await createCompanyViaApi(ownerApi, 'iso-b');
    const ledgerA = await createLedgerViaApi(ownerApi, companyA, `A bank ${randomDigits(5)}`);
    const ledgerB = await createLedgerViaApi(ownerApi, companyB, `B bank ${randomDigits(5)}`);
    await ownerApi.dispose();

    const member = createUser('iso-member');
    grantCompany(member.email, companyB.code);
    await signIn(appPage, member);

    await expect(companyList(appPage).getByRole('button')).toHaveCount(1);
    await expect(companyList(appPage)).toContainText(companyB.legalName);
    await expect(companyList(appPage)).not.toContainText(companyA.legalName);

    await openCompany(appPage, companyB);
    await expect(ledgerRows(appPage).filter({ hasText: ledgerB.name })).toHaveCount(1);

    await openRoute(`/c/${companyA.id}/ledgers/${ledgerA.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
    await expect(appPage.getByRole('alert')).toHaveText('You do not have access to this company.');
    await expect(appPage.getByText(ledgerA.name)).toHaveCount(0);

    await openRoute(`/c/${companyA.id}/ledgers`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();

    const direct = await appPage.request.get(
      `${DEPLOY_URL}/api/c/${companyA.id}/ledgers/${ledgerA.id}`,
    );
    expect(direct.status()).toBe(403);
    const crossCompany = await appPage.request.get(
      `${DEPLOY_URL}/api/c/${companyB.id}/ledgers/${ledgerA.id}`,
    );
    expect(crossCompany.status()).toBe(404);
  });

  test('row-level security limits the API database role to the current company', async ({
    playwright,
  }) => {
    const ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    const companyA = await createCompanyViaApi(ownerApi, 'rls-a');
    const companyB = await createCompanyViaApi(ownerApi, 'rls-b');
    const ledgerA = await createLedgerViaApi(ownerApi, companyA, `RLS ledger ${randomDigits(5)}`);
    await ownerApi.dispose();

    const countA = `select count(*) from ledgers where id = '${ledgerA.id}'`;
    expect(sqlAsApp(companyA.id, countA)).toBe('1');
    expect(sqlAsApp(companyB.id, countA)).toBe('0');
    expect(sqlAsApp(null, countA)).toBe('0');

    expect(() =>
      sqlAsApp(
        companyB.id,
        `insert into ledgers (id, company_id, name, nature)
         values (gen_random_uuid(), '${companyA.id}', 'Smuggled', 'asset')`,
      ),
    ).toThrow(/row-level security/);
    expect(sql(`select count(*) from ledgers where name = 'Smuggled'`)).toBe('0');
  });
});
