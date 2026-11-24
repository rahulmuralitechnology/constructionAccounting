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

const history = (page: Page) => page.getByRole('list', { name: 'History' });
const entries = (page: Page) => history(page).getByRole('listitem');

function changeRow(page: Page, entryIndex: number, label: string) {
  return entries(page)
    .nth(entryIndex)
    .getByRole('table', { name: 'Changes' })
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: label, exact: true }) });
}

const today = () => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date());

test.describe('F0.10 Audit history', () => {
  test.skip(({ target }) => target !== 'web', 'Audit history is verified in the web app.');

  let owner: TestUser;
  let ownerApi: APIRequestContext;
  let company: Company;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('audit-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    company = await createCompanyViaApi(ownerApi, 'audit');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  async function createLedger(name: string) {
    const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name, nature: 'asset' },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as Ledger;
  }

  test('editing a ledger records who changed what, when, with old and new values', async ({
    appPage,
    openRoute,
  }) => {
    const accountant = createUser('audit-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const original = `Site cash ${randomDigits(5)}`;
    const renamed = `${original} (Pune)`;
    const ledger = await createLedger(original);

    await signIn(appPage, accountant);
    await openRoute(`/c/${company.id}/ledgers/${ledger.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: original })).toBeVisible();
    await expect(entries(appPage)).toHaveCount(1);
    await expect(entries(appPage).first()).toContainText(`Created by ${owner.displayName}`);

    const startedAt = Date.now();
    await appPage.getByRole('button', { name: 'Edit ledger' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Edit ledger' });
    await dialog.getByLabel(/^Ledger name/).fill(renamed);
    await dialog.getByRole('combobox', { name: 'Group' }).click();
    await appPage.getByRole('option', { name: 'Liabilities', exact: true }).click();
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toBeHidden();
    await expect(appPage.getByText('Ledger saved.')).toBeVisible();
    await expect(appPage.getByRole('heading', { level: 1, name: renamed })).toBeVisible();

    await expect(entries(appPage)).toHaveCount(2);
    const latest = entries(appPage).first();
    await expect(latest).toContainText(`Edited by ${accountant.displayName}`);
    const time = latest.locator('time');
    await expect(time).toContainText(today());
    const recordedAt = Date.parse((await time.getAttribute('datetime'))!);
    expect(recordedAt).toBeGreaterThanOrEqual(startedAt - 5_000);
    expect(recordedAt).toBeLessThanOrEqual(Date.now() + 5_000);

    await expect(changeRow(appPage, 0, 'Ledger name')).toContainText(original);
    await expect(changeRow(appPage, 0, 'Ledger name')).toContainText(renamed);
    await expect(changeRow(appPage, 0, 'Group')).toContainText('Assets');
    await expect(changeRow(appPage, 0, 'Group')).toContainText('Liabilities');
    await expect(changeRow(appPage, 0, 'Nature')).toContainText('Asset');
    await expect(changeRow(appPage, 0, 'Nature')).toContainText('Liability');

    // The history survives a reload and lists the creation underneath.
    await appPage.reload();
    await expect(entries(appPage)).toHaveCount(2);
    await expect(entries(appPage).nth(1)).toContainText(`Created by ${owner.displayName}`);
    await expect(changeRow(appPage, 1, 'Ledger name')).toContainText(original);
  });

  test("editing the company profile shows in the company's history", async ({
    appPage,
    openRoute,
  }) => {
    const tradeName = `Audit Trade ${randomDigits(4)}`;
    await signIn(appPage, owner);
    await openRoute(`/companies/${company.id}`);
    await expect(appPage.getByRole('heading', { level: 1 })).toContainText(company.legalName);
    await expect(entries(appPage).last()).toContainText(`Created by ${owner.displayName}`);

    await appPage.getByLabel('Trade name').fill(tradeName);
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Company details saved.')).toBeVisible();

    await expect(entries(appPage).first()).toContainText(`Edited by ${owner.displayName}`);
    const row = changeRow(appPage, 0, 'Trade name');
    await expect(row).toContainText('—');
    await expect(row).toContainText(tradeName);
  });

  test('audit entries cannot be edited or deleted', async ({ appPage, openRoute }) => {
    const ledger = await createLedger(`Locked ${randomDigits(5)}`);
    const edit = await ownerApi.put(`/api/c/${company.id}/ledgers/${ledger.id}`, {
      data: { name: `${ledger.name} edited`, nature: 'asset' },
    });
    expect(edit.status()).toBe(200);

    await signIn(appPage, owner);
    await openRoute(`/c/${company.id}/ledgers/${ledger.id}`);
    await expect(entries(appPage)).toHaveCount(2);
    // The panel is read-only.
    await expect(history(appPage).getByRole('button')).toHaveCount(0);
    await expect(history(appPage).getByRole('textbox')).toHaveCount(0);

    // The API offers no way to change history.
    const historyUrl = `/api/c/${company.id}/ledgers/${ledger.id}/history`;
    for (const method of ['put', 'patch', 'delete'] as const) {
      const response = await ownerApi[method](historyUrl, { data: {} });
      expect(response.status(), method).toBe(404);
    }

    // Neither the API's database role nor the database owner can rewrite it.
    const where = `where entity_id = '${ledger.id}'`;
    expect(() =>
      sqlAsApp(company.id, `update audit_log set actor_name = 'Someone else' ${where}`),
    ).toThrow(/permission denied/);
    expect(() => sqlAsApp(company.id, `delete from audit_log ${where}`)).toThrow(
      /permission denied/,
    );
    expect(() => sql(`update audit_log set actor_name = 'Someone else' ${where}`)).toThrow(
      /append-only/,
    );
    expect(() => sql(`delete from audit_log ${where}`)).toThrow(/append-only/);
    expect(sql(`select count(*) from audit_log ${where}`)).toBe('2');

    await appPage.reload();
    await expect(entries(appPage)).toHaveCount(2);
    await expect(history(appPage)).not.toContainText('Someone else');
    await expect(entries(appPage).first()).toContainText(`Edited by ${owner.displayName}`);
  });
});
