import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type BalanceSheet,
  type Company,
  type FinancialYear,
  type Ledger,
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

async function openBalanceSheet(page: Page, company: Company) {
  const sideNav = page.getByRole('navigation', { name: 'Side navigation' });
  await sideNav.getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav.getByRole('link', { name: 'Balance sheet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Balance sheet' })).toBeVisible();
}

/** Types the "As at" date (DD/MM/YYYY) and shows the sheet for it. */
async function showAsAt(page: Page, iso: string, yearLabel: string) {
  const [year, month, day] = iso.split('-');
  await page
    .getByRole('group', { name: /^As at/ })
    .getByRole('spinbutton')
    .first()
    .click();
  await page.keyboard.type(`${day}${month}${year}`);
  await page.getByRole('button', { name: 'Show balance sheet' }).click();
  await expect(page.getByLabel('Report date')).toHaveText(
    `As at ${formatIsoDate(iso)} in ${yearLabel}, posted vouchers only`,
  );
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

async function expectSection(page: Page, section: string, rows: [string, number][], total: number) {
  const grid = page.getByRole('grid', { name: section });
  await expect(grid.getByRole('row')).toHaveCount(rows.length + 1);
  for (const [name, amount] of rows) {
    await expect(
      grid
        .getByRole('row', { name: new RegExp(name) })
        .getByRole('gridcell')
        .nth(2),
    ).toHaveText(money(amount));
  }
  await expect(page.getByLabel(`Total ${section.toLowerCase()}`)).toHaveText(money(total));
}

async function expectBalanced(page: Page, total: number) {
  await expect(page.getByRole('status', { name: 'Balance check' })).toHaveText(
    'Assets equal liabilities and equity',
  );
  const totals = page.getByRole('table', { name: 'Balance sheet totals' });
  await expect(totals.getByRole('row', { name: /^Total assets/ })).toHaveText(
    `Total assets${money(total)}`,
  );
  await expect(totals.getByRole('row', { name: /^Liabilities and equity/ })).toHaveText(
    `Liabilities and equity${money(total)}`,
  );
}

test.describe('F1.12 Balance sheet', () => {
  test.skip(({ target }) => target !== 'web', 'The balance sheet is verified in the web app.');

  let ownerApi: APIRequestContext;
  let owner: TestUser;
  let company: Company;
  let year: FinancialYear;
  let previousYear: FinancialYear;
  let bank: Ledger;
  let equipment: Ledger;
  let loan: Ledger;
  let capital: Ledger;
  let revenue: Ledger;
  let materials: Ledger;
  let wages: Ledger;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('bs-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(login.ok()).toBe(true);
    company = await createCompanyViaApi(ownerApi, 'Balance Sheet');
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    year = currentPeriod(years, todayInIndia())!.year;
    const created = await ownerApi.post(`/api/c/${company.id}/financial-years`, {
      data: { startYear: Number(year.startDate.slice(0, 4)) - 1 },
    });
    expect(created.status(), await created.text()).toBe(201);
    previousYear = (await created.json()) as FinancialYear;

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    bank = await ledger('ICICI current account', 'asset');
    equipment = await ledger('Tower crane', 'asset');
    loan = await ledger('Equipment loan', 'liability');
    capital = await ledger('Proprietor capital', 'equity');
    revenue = await ledger('Contract revenue', 'income');
    materials = await ledger('Materials consumed', 'expense');
    wages = await ledger('Site wages', 'expense');

    // Openings sit in the earliest year, now the previous one.
    const openings = await ownerApi.put(`/api/c/${company.id}/opening-balances`, {
      data: {
        lines: [
          { ledgerId: bank.id, debitPaise: rupees(200_000), creditPaise: 0 },
          { ledgerId: capital.id, debitPaise: 0, creditPaise: rupees(150_000) },
          { ledgerId: loan.id, debitPaise: 0, creditPaise: rupees(50_000) },
        ],
      },
    });
    expect(openings.status(), await openings.text()).toBe(200);

    const journal = async (
      voucherDate: string,
      debit: Ledger,
      credit: Ledger,
      amount: number,
      post = true,
    ) => {
      const response = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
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
      expect(response.status(), await response.text()).toBe(201);
      const voucher = (await response.json()) as Voucher;
      if (post) {
        const posted = await ownerApi.post(`/api/c/${company.id}/vouchers/${voucher.id}/post`);
        expect(posted.status(), await posted.text()).toBe(200);
      }
    };
    const [first, second] = year.periods;
    // Last year's profit.
    await journal(previousYear.periods[5]!.startDate, bank, revenue, 20_000);
    // This year: billing, materials, a loan-financed crane, then wages.
    await journal(first!.startDate, bank, revenue, 100_000);
    await journal(first!.endDate, materials, bank, 30_000);
    await journal(first!.endDate, equipment, loan, 40_000);
    await journal(second!.endDate, wages, bank, 10_000);
    await journal(second!.endDate, bank, capital, 999_999, false);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('assets equal liabilities plus equity for the sample data', async ({ appPage }) => {
    const [first, second] = year.periods;
    await signIn(appPage, owner);
    await openBalanceSheet(appPage, company);
    await expect(appPage.getByLabel('Report date')).toContainText(
      `As at ${formatIsoDate(todayInIndia())}`,
    );

    // End of the second month: profit so far this year, and last year's brought forward.
    await showAsAt(appPage, second!.endDate, year.label);
    await expectSection(
      appPage,
      'Assets',
      [
        [bank.name, 280_000],
        [equipment.name, 40_000],
      ],
      320_000,
    );
    await expectSection(appPage, 'Liabilities', [[loan.name, 90_000]], 90_000);
    await expectSection(
      appPage,
      'Equity',
      [
        [capital.name, 150_000],
        ['Profit brought forward', 20_000],
        ['Profit for the current year', 60_000],
      ],
      230_000,
    );
    await expectBalanced(appPage, 320_000);

    // End of the first month: before the wages.
    await showAsAt(appPage, first!.endDate, year.label);
    await expectSection(
      appPage,
      'Equity',
      [
        [capital.name, 150_000],
        ['Profit brought forward', 20_000],
        ['Profit for the current year', 70_000],
      ],
      240_000,
    );
    await expectBalanced(appPage, 330_000);

    // Last year end: that year's profit is the current year's.
    await showAsAt(appPage, previousYear.endDate, previousYear.label);
    await expectSection(appPage, 'Assets', [[bank.name, 220_000]], 220_000);
    await expectSection(
      appPage,
      'Equity',
      [
        [capital.name, 150_000],
        ['Profit for the current year', 20_000],
      ],
      170_000,
    );
    await expectBalanced(appPage, 220_000);

    // The API agrees, and a ledger opens its entries up to the date.
    const sheet = (await (
      await ownerApi.get(`/api/c/${company.id}/balance-sheet?asAt=${second!.endDate}`)
    ).json()) as BalanceSheet;
    expect(sheet.balanced).toBe(true);
    expect(sheet.assets.totalPaise).toBe(rupees(320_000));
    expect(sheet.liabilitiesAndEquityPaise).toBe(rupees(320_000));
    await appPage
      .getByRole('grid', { name: 'Assets' })
      .getByRole('link', { name: bank.name })
      .click();
    await expect(appPage.getByRole('heading', { level: 2, name: bank.name })).toBeVisible();
  });
});
