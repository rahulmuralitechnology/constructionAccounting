import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { newCompany, type TestCompany } from '../support/companies';
import { createUser, DEPLOY_URL, sql, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openCompanies(page: Page) {
  await page.getByRole('button', { name: 'Companies' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
}

async function choose(page: Page, label: RegExp, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function fillCompany(page: Page, company: TestCompany) {
  await page.getByLabel(/^Company code/).fill(company.code);
  await page.getByLabel(/^Legal name/).fill(company.legalName);
  await page.getByLabel(/^Address line 1/).fill('12 MG Road, Camp');
  await page.getByLabel(/^City/).fill('Pune');
  await choose(page, /^State/, 'Maharashtra');
  await page.getByLabel(/^PIN code/).fill('411001');
  await page.getByLabel(/^PAN/).fill(company.pan);
  await page.getByLabel(/^GSTIN/).fill(company.gstin);
  await page.getByLabel(/^Contact email/).fill('accounts@example.com');
}

async function createCompany(page: Page, company: TestCompany) {
  await openCompanies(page);
  await page.getByRole('button', { name: 'New company' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New company' })).toBeVisible();
  await fillCompany(page, company);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { level: 1, name: company.legalName })).toBeVisible();
}

/** The company's row, after searching for it: the list grows past one page. */
async function companyRow(page: Page, code: string) {
  await page.getByRole('searchbox', { name: 'Search companies' }).fill(code);
  return page.getByRole('grid', { name: 'Companies' }).getByRole('row').filter({ hasText: code });
}

test.describe('F0.06 Company profiles', () => {
  test.skip(({ target }) => target !== 'web', 'Company profiles are verified in the web app.');

  let owner: TestUser;
  test.beforeAll(() => {
    owner = createUser('owner', { owner: true });
  });

  test('owner creates a company and sees it in the list', async ({ appPage }) => {
    const company = newCompany('create');
    await signIn(appPage, owner);

    await createCompany(appPage, company);
    await expect(appPage.getByText('Company created.')).toBeVisible();
    await expect(appPage.getByText('Active', { exact: true })).toBeVisible();

    await appPage.getByRole('button', { name: 'All companies' }).click();
    const row = await companyRow(appPage, company.code);
    await expect(row).toContainText(company.legalName);
    await expect(row).toContainText(company.gstin);
    await expect(row).toContainText('Pune, Maharashtra');
    await expect(row).toContainText('April');
  });

  test('owner edits a company and the changes are saved', async ({ appPage }) => {
    const company = newCompany('edit');
    await signIn(appPage, owner);
    await createCompany(appPage, company);
    await appPage.getByRole('button', { name: 'All companies' }).click();
    await (await companyRow(appPage, company.code)).click();

    await appPage.getByLabel(/^Trade name/).fill('LW Builders');
    await appPage.getByLabel(/^City/).fill('Mumbai');
    await appPage.getByLabel(/^PIN code/).fill('400001');
    await choose(appPage, /^Financial year starts in/, 'January');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Company details saved.')).toBeVisible();

    await appPage.reload();
    await expect(appPage.getByLabel(/^Trade name/)).toHaveValue('LW Builders');
    await expect(appPage.getByLabel(/^City/)).toHaveValue('Mumbai');
    await expect(appPage.getByRole('combobox', { name: /^Financial year starts in/ })).toHaveText(
      'January',
    );
  });

  test('owner deactivates and reactivates a company', async ({ appPage }) => {
    const company = newCompany('deactivate');
    await signIn(appPage, owner);
    await createCompany(appPage, company);

    await appPage.getByRole('button', { name: 'Deactivate company' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Deactivate ${company.legalName}?` });
    await dialog.getByRole('button', { name: 'Deactivate' }).click();

    await expect(appPage.getByText('Inactive', { exact: true })).toBeVisible();
    await expect(appPage.getByRole('alert')).toContainText('This company is inactive.');

    await appPage.getByRole('button', { name: 'All companies' }).click();
    await expect(await companyRow(appPage, company.code)).toHaveCount(0);
    await appPage.getByLabel('Show inactive companies').check();
    await expect(await companyRow(appPage, company.code)).toContainText('Inactive');

    await (await companyRow(appPage, company.code)).click();
    await appPage.getByRole('button', { name: 'Reactivate' }).click();
    await expect(appPage.getByText('Active', { exact: true })).toBeVisible();
    expect(sql(`select status from companies where code = '${company.code}'`)).toBe('active');
  });

  test('required fields are enforced', async ({ appPage }) => {
    await signIn(appPage, owner);
    await openCompanies(appPage);
    await appPage.getByRole('button', { name: 'New company' }).click();

    await appPage.getByRole('button', { name: 'Create company' }).click();

    await expect(appPage.getByRole('alert')).toHaveText('Check the highlighted fields.');
    for (const message of [
      'Enter a short company code.',
      'Enter the legal name.',
      'Enter the registered address.',
      'Enter the city.',
      'Choose the state.',
      'Enter the PIN code.',
    ]) {
      await expect(appPage.getByText(message)).toBeVisible();
    }
    await expect(appPage.getByRole('heading', { level: 1, name: 'New company' })).toBeVisible();
  });

  test('GSTIN format, check digit, state and PAN are validated', async ({ appPage }) => {
    const company = newCompany('gstin');
    await signIn(appPage, owner);
    await openCompanies(appPage);
    await appPage.getByRole('button', { name: 'New company' }).click();
    await fillCompany(appPage, company);
    const gstin = appPage.getByLabel(/^GSTIN/);
    const create = appPage.getByRole('button', { name: 'Create company' });

    await gstin.fill('27ABC');
    await create.click();
    await expect(
      appPage.getByText('Enter a 15-character GSTIN, e.g. 27AAACL1234F1Z5.'),
    ).toBeVisible();

    const wrongCheck = company.gstin.slice(0, 14) + (company.gstin[14] === 'A' ? 'B' : 'A');
    await gstin.fill(wrongCheck);
    await create.click();
    await expect(
      appPage.getByText('This GSTIN is not valid. Check it for typing mistakes.'),
    ).toBeVisible();

    await gstin.fill(company.gstin);
    await choose(appPage, /^State/, 'Karnataka');
    await create.click();
    await expect(
      appPage.getByText('The GSTIN belongs to a different state from the address.'),
    ).toBeVisible();

    await choose(appPage, /^State/, 'Maharashtra');
    await appPage.getByLabel(/^PAN/).fill('AAACL1234F');
    await create.click();
    await expect(appPage.getByText("The GSTIN does not contain the company's PAN.")).toBeVisible();

    await appPage.getByLabel(/^PAN/).fill(company.pan);
    await create.click();
    await expect(appPage.getByRole('heading', { level: 1, name: company.legalName })).toBeVisible();
  });

  test('the server rejects invalid and duplicate companies too', async ({ appPage }) => {
    const company = newCompany('server');
    await signIn(appPage, owner);
    await createCompany(appPage, company);

    const base = {
      ...company,
      code: newCompany('other').code,
      addressLine1: '1 Main Road',
      city: 'Pune',
      stateCode: '27',
      pincode: '411001',
    };
    const invalid = await appPage.request.post(`${DEPLOY_URL}/api/companies`, {
      data: {
        ...base,
        gstin: company.gstin.slice(0, 14) + (company.gstin[14] === 'A' ? 'B' : 'A'),
      },
    });
    expect(invalid.status()).toBe(400);
    expect((await invalid.json()).fieldErrors.gstin).toBe(
      'This GSTIN is not valid. Check it for typing mistakes.',
    );

    await openCompanies(appPage);
    await appPage.getByRole('button', { name: 'New company' }).click();
    await fillCompany(appPage, { ...newCompany('dup'), code: company.code });
    await appPage.getByRole('button', { name: 'Create company' }).click();
    await expect(
      appPage.getByText('Another company already uses this code.').first(),
    ).toBeVisible();
  });

  test('only the owner can manage companies', async ({ appPage, openRoute }) => {
    const user = createUser('not-owner');
    await signIn(appPage, user);

    await expect(appPage.getByRole('button', { name: 'Companies' })).toHaveCount(0);
    await openRoute('/companies');
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
    const response = await appPage.request.get(`${DEPLOY_URL}/api/companies`);
    expect(response.status()).toBe(403);
  });
});
