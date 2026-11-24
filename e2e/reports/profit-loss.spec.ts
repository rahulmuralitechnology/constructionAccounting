import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  formatIsoDate,
  formatPaise,
  previousMonth,
  todayInIndia,
  type Company,
  type FinancialYear,
  type Ledger,
  type ProfitLoss,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openProfitLoss(page: Page, company: Company) {
  const sideNav = page.getByRole('navigation', { name: 'Side navigation' });
  await sideNav.getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav.getByRole('link', { name: 'Profit and loss' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profit and loss' })).toBeVisible();
}

async function choosePeriod(page: Page, label: string) {
  await page.getByRole('combobox', { name: /^Period/ }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await expect(page.getByRole('combobox', { name: /^Period/ })).toHaveText(label);
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

/** Ledger, Group, amount and (when comparing) the comparison amount. */
async function expectLine(page: Page, section: string, ledger: Ledger, amounts: number[]) {
  const cells = page
    .getByRole('grid', { name: section })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .getByRole('gridcell');
  for (const [index, amount] of amounts.entries()) {
    await expect(cells.nth(2 + index)).toHaveText(money(amount));
  }
}

async function expectSummary(page: Page, rows: Record<string, number[]>) {
  const table = page.getByRole('table', { name: 'Profit and loss summary' });
  for (const [label, amounts] of Object.entries(rows)) {
    await expect(table.getByRole('row', { name: new RegExp(`^${label}`) })).toHaveText(
      `${label}${amounts.map(money).join('')}`,
    );
  }
}

test.describe('F1.11 Profit and loss', () => {
  test.skip(({ target }) => target !== 'web', 'Profit and loss is verified in the web app.');

  let ownerApi: APIRequestContext;
  let owner: TestUser;
  let company: Company;
  let year: FinancialYear;
  let bank: Ledger;
  let revenue: Ledger;
  let otherIncome: Ledger;
  let materials: Ledger;
  let wages: Ledger;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('pl-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(login.ok()).toBe(true);
    company = await createCompanyViaApi(ownerApi, 'Profit Loss');
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    year = currentPeriod(years, todayInIndia())!.year;

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    bank = await ledger('SBI current account', 'asset');
    revenue = await ledger('Contract revenue', 'income');
    otherIncome = await ledger('Scrap sales', 'income');
    materials = await ledger('Materials consumed', 'expense');
    wages = await ledger('Labour wages', 'expense');

    const journal = async (
      voucherDate: string,
      debit: Ledger,
      credit: Ledger,
      amount: number,
      post = true,
    ) => {
      const created = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration: `${debit.name} / ${credit.name}`,
          lines: [
            { ledgerId: debit.id, debitPaise: rupees(amount), creditPaise: 0 },
            { ledgerId: credit.id, debitPaise: 0, creditPaise: rupees(amount) },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const voucher = (await created.json()) as Voucher;
      if (post) {
        const posted = await ownerApi.post(`/api/c/${company.id}/vouchers/${voucher.id}/post`);
        expect(posted.status(), await posted.text()).toBe(200);
      }
    };
    const [first, second] = year.periods;
    // First month: billing and materials.
    await journal(first!.startDate, bank, revenue, 100_000);
    await journal(first!.endDate, materials, bank, 30_000);
    // Second month: more billing, a credit note, wages and scrap.
    await journal(second!.startDate, bank, revenue, 50_000);
    await journal(second!.startDate, revenue, bank, 10_000);
    await journal(second!.endDate, wages, bank, 20_000);
    await journal(second!.endDate, bank, otherIncome, 5_000);
    // Drafts do not count.
    await journal(second!.endDate, bank, revenue, 777_777, false);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('totals match the posted sample data', async ({ appPage }) => {
    await signIn(appPage, owner);
    await openProfitLoss(appPage, company);
    await expect(appPage.getByRole('combobox', { name: /^Financial year/ })).toHaveText(year.label);
    await expect(appPage.getByRole('combobox', { name: /^Period/ })).toHaveText('Whole year');
    await expect(appPage.getByLabel('Report period')).toHaveText(
      `${formatIsoDate(year.startDate)} to ${formatIsoDate(year.endDate)}, posted vouchers only`,
    );

    await expectLine(appPage, 'Income', revenue, [140_000]);
    await expectLine(appPage, 'Income', otherIncome, [5_000]);
    await expectLine(appPage, 'Expenses', materials, [30_000]);
    await expectLine(appPage, 'Expenses', wages, [20_000]);
    await expect(
      appPage.getByRole('grid', { name: 'Income' }).getByRole('row', { name: bank.name }),
    ).toHaveCount(0);
    await expectSummary(appPage, {
      'Total income': [145_000],
      'Total expenses': [50_000],
      'Net profit': [95_000],
    });

    const report = (await (
      await ownerApi.get(`/api/c/${company.id}/profit-and-loss?year=${year.id}`)
    ).json()) as ProfitLoss;
    expect(report.income.totalPaise).toBe(rupees(145_000));
    expect(report.expenses.totalPaise).toBe(rupees(50_000));
    expect(report.netPaise).toBe(rupees(95_000));

    // A ledger name opens its entries in the general ledger.
    await appPage
      .getByRole('grid', { name: 'Expenses' })
      .getByRole('link', { name: wages.name })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'General ledger' })).toBeVisible();
    await expect(appPage.getByRole('heading', { level: 2, name: wages.name })).toBeVisible();
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${money(20_000)} Dr`);
  });

  test('the period filter and comparison change the figures', async ({ appPage }) => {
    const [first, second] = year.periods;
    await signIn(appPage, owner);
    await openProfitLoss(appPage, company);

    await choosePeriod(appPage, second!.label);
    await expect(appPage.getByLabel('Report period')).toHaveText(
      `${formatIsoDate(second!.startDate)} to ${formatIsoDate(second!.endDate)}, posted vouchers only`,
    );
    await expectLine(appPage, 'Income', revenue, [40_000]);
    await expect(
      appPage.getByRole('grid', { name: 'Expenses' }).getByRole('row', { name: materials.name }),
    ).toHaveCount(0);
    await expectSummary(appPage, {
      'Total income': [45_000],
      'Total expenses': [20_000],
      'Net profit': [25_000],
    });

    // Against the month before: both columns, and ledgers that moved in either month.
    const compare = appPage.getByRole('checkbox', { name: 'Compare with previous month' });
    await compare.click();
    await expect(compare).toBeChecked();
    await expect(
      appPage.getByRole('table', { name: 'Profit and loss summary' }).getByRole('columnheader'),
    ).toHaveText(['', second!.label, first!.label]);
    await expectLine(appPage, 'Income', revenue, [40_000, 100_000]);
    await expectLine(appPage, 'Income', otherIncome, [5_000, 0]);
    await expectLine(appPage, 'Expenses', materials, [0, 30_000]);
    await expectLine(appPage, 'Expenses', wages, [20_000, 0]);
    await expectSummary(appPage, {
      'Total income': [45_000, 100_000],
      'Total expenses': [20_000, 30_000],
      'Net profit': [25_000, 70_000],
    });

    // The first month compares with a month before the year, which has no entries.
    await choosePeriod(appPage, first!.label);
    await expect(
      appPage.getByRole('checkbox', { name: 'Compare with previous month' }),
    ).toBeChecked();
    await expectSummary(appPage, {
      'Total income': [100_000, 0],
      'Total expenses': [30_000, 0],
      'Net profit': [70_000, 0],
    });
    const comparison = previousMonth(first!.startDate);
    const report = (await (
      await ownerApi.get(
        `/api/c/${company.id}/profit-and-loss?year=${year.id}&period=${first!.id}&compare=previous`,
      )
    ).json()) as ProfitLoss;
    expect(report.comparison).toEqual(comparison);
    expect(report.compareNetPaise).toBe(0);
  });
});
