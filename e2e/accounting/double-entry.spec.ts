import type { APIRequestContext, Page } from '@playwright/test';
import {
  defaultVoucherPrefix,
  financialYearDates,
  financialYearStartFor,
  formatPaise,
  todayInIndia,
  type Company,
  type Ledger,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openSection(page: Page, company: Company, section: 'Vouchers' | 'Ledgers') {
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: section })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
  await expect(page.getByLabel('Current company')).toContainText(company.legalName);
}

async function startVoucher(page: Page, company: Company, type: string) {
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await openSection(page, company, 'Vouchers');
  await page.getByRole('button', { name: 'New voucher' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Voucher type' }).click();
  await page.getByRole('option', { name: type, exact: true }).click();
}

async function fillLine(
  page: Page,
  n: number,
  ledger: Ledger,
  side: 'Debit' | 'Credit',
  amount: string,
) {
  const lines = page.getByRole('table', { name: 'Voucher lines' });
  await lines.getByRole('combobox', { name: `Ledger for line ${n}` }).fill(ledger.name);
  await page.getByRole('option', { name: ledger.name, exact: true }).click();
  await lines.getByLabel(`${side} for line ${n}`).fill(amount);
}

const ledgerRow = (page: Page, ledger: Ledger) =>
  page.getByRole('grid', { name: 'Ledgers' }).getByRole('row', { name: new RegExp(ledger.name) });

const today = todayInIndia();
const year = financialYearDates(financialYearStartFor(today, 4), 4);
const jv = defaultVoucherPrefix('journal', year.startDate, year.endDate);
const pv = defaultVoucherPrefix('payment', year.startDate, year.endDate);

test.describe('F1.04 Double-entry vouchers', () => {
  test.skip(({ target }) => target !== 'web', 'Voucher entry is verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let cash: Ledger;
  let revenue: Ledger;
  let wages: Ledger;

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };
    ownerApi = await login(createUser('dbl-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Double Entry');
    accountant = createUser('dbl-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    cash = await ledger('Site cash', 'asset');
    revenue = await ledger('Contract revenue', 'income');
    wages = await ledger('Site wages', 'expense');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('an unbalanced voucher cannot be posted', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await startVoucher(appPage, company, 'Receipt');
    await appPage.getByLabel('Narration').fill('Running bill 3 advance');
    await fillLine(appPage, 1, cash, 'Debit', '25000');
    await fillLine(appPage, 2, revenue, 'Credit', '20000');

    const totals = appPage.getByRole('region', { name: 'Voucher totals' });
    await expect(totals.getByLabel('Total debit')).toHaveText(formatPaise(2_500_000));
    await expect(totals.getByLabel('Total credit')).toHaveText(formatPaise(2_000_000));
    await expect(totals.getByRole('status')).toHaveText(`Difference ${formatPaise(500_000)}`);
    await expect(appPage.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

    // It can still be kept as a draft, which stays unposted.
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
    await expect(appPage.getByLabel('Status')).toHaveText('Draft');
    await expect(appPage.getByRole('button', { name: 'Post voucher' })).toBeDisabled();
    await expect(
      appPage.getByRole('region', { name: 'Voucher totals' }).getByRole('status'),
    ).toHaveText(`Difference ${formatPaise(500_000)}`);

    // The server refuses it too.
    const voucherId = appPage.url().split('/').pop()!;
    const rejected = await accountantApi.post(`/api/c/${company.id}/vouchers/${voucherId}/post`);
    expect(rejected.status()).toBe(422);
    expect((await rejected.json()).message).toBe(
      'Total debits must equal total credits before the voucher can be posted.',
    );

    // Drafts do not move ledger balances.
    await openSection(appPage, company, 'Ledgers');
    await expect(ledgerRow(appPage, cash)).toContainText(formatPaise(0));
    await expect(ledgerRow(appPage, revenue)).toContainText(formatPaise(0));
  });

  test('a balanced voucher posts and updates ledger balances', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await startVoucher(appPage, company, 'Journal');
    await appPage.getByLabel('Narration').fill('Mobilisation advance billed');
    await fillLine(appPage, 1, cash, 'Debit', '25,000.50');
    await fillLine(appPage, 2, revenue, 'Credit', '25000.50');
    await expect(
      appPage.getByRole('region', { name: 'Voucher totals' }).getByRole('status'),
    ).toHaveText('Balanced');

    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0001` })).toBeVisible();
    await expect(appPage.getByLabel('Status')).toHaveText('Posted');
    await expect(appPage.getByRole('button', { name: 'Post voucher' })).toHaveCount(0);
    const lines = appPage.getByRole('table', { name: 'Voucher lines' });
    await expect(lines.getByRole('row', { name: new RegExp(cash.name) })).toContainText(
      formatPaise(2_500_050),
    );

    await openSection(appPage, company, 'Ledgers');
    await expect(ledgerRow(appPage, cash)).toContainText(`${formatPaise(2_500_050)} Dr`);
    await expect(ledgerRow(appPage, revenue)).toContainText(`${formatPaise(2_500_050)} Cr`);

    // A payment split over two wage lines reduces the cash balance.
    await appPage.getByRole('link', { name: 'Home' }).first().click();
    await startVoucher(appPage, company, 'Payment');
    await appPage.getByRole('button', { name: 'Add line' }).click();
    await fillLine(appPage, 1, wages, 'Debit', '3000');
    await fillLine(appPage, 2, wages, 'Debit', '2000');
    await fillLine(appPage, 3, cash, 'Credit', '5000');
    await expect(
      appPage.getByRole('region', { name: 'Voucher totals' }).getByLabel('Total credit'),
    ).toHaveText(formatPaise(500_000));
    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: `${pv}0001` })).toBeVisible();

    await openSection(appPage, company, 'Vouchers');
    const grid = appPage.getByRole('grid', { name: 'Vouchers' });
    await expect(grid.getByRole('row', { name: new RegExp(`${pv}0001`) })).toContainText('Posted');
    await expect(grid.getByRole('row', { name: new RegExp(`${jv}0001`) })).toContainText(
      formatPaise(2_500_050),
    );
    await expect(grid.getByRole('row', { name: /Draft/ }).first()).toContainText('Receipt');

    await openSection(appPage, company, 'Ledgers');
    await ledgerRow(appPage, cash).click();
    await expect(appPage.getByRole('main').getByLabel('Balance', { exact: true })).toHaveText(
      `${formatPaise(2_000_050)} Dr`,
    );
  });
});
