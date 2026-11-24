import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  defaultVoucherPrefix,
  formatBalance,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type Company,
  type FinancialYear,
  type Ledger,
  type TrialBalance,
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

async function openTrialBalance(page: Page, company: Company) {
  const sideNav = page.getByRole('navigation', { name: 'Side navigation' });
  await sideNav.getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav.getByRole('link', { name: 'Trial balance' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
}

async function choosePeriod(page: Page, label: string) {
  await page.getByRole('combobox', { name: 'Period' }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Period' })).toHaveText(label);
}

const rupees = (amount: number) => amount * 100;
const balance = (paise: number) => formatBalance(paise, formatPaise);
const amountCell = (paise: number) => (paise ? formatPaise(paise) : '');

/** Checks a trial balance row: opening, debit, credit and closing. */
async function expectRow(
  page: Page,
  ledger: Ledger,
  [opening, debit, credit, closing]: [number, number, number, number],
) {
  const cells = page
    .getByRole('grid', { name: 'Trial balance' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .getByRole('gridcell');
  await expect(cells.nth(2)).toHaveText(balance(opening));
  await expect(cells.nth(3)).toHaveText(amountCell(debit));
  await expect(cells.nth(4)).toHaveText(amountCell(credit));
  await expect(cells.nth(5)).toHaveText(balance(closing));
}

async function expectTotals(page: Page, rows: Record<string, [number, number]>) {
  const table = page.getByRole('table', { name: 'Trial balance totals' });
  for (const [label, [debit, credit]] of Object.entries(rows)) {
    await expect(table.getByRole('row', { name: new RegExp(`^${label}`) })).toHaveText(
      `${label}${formatPaise(debit)}${formatPaise(credit)}`,
    );
  }
  await expect(page.getByRole('status', { name: 'Totals check' })).toHaveText(
    'Debits equal credits',
  );
}

test.describe('F1.09 Trial balance', () => {
  test.skip(({ target }) => target !== 'web', 'The trial balance is verified in the web app.');

  let ownerApi: APIRequestContext;
  let owner: TestUser;
  let company: Company;
  let year: FinancialYear;
  let cash: Ledger;
  let capital: Ledger;
  let materials: Ledger;
  let revenue: Ledger;
  let jv: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('tb-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(login.ok()).toBe(true);
    company = await createCompanyViaApi(ownerApi, 'Trial Balance');
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    year = currentPeriod(years, todayInIndia())!.year;
    jv = defaultVoucherPrefix('journal', year.startDate, year.endDate);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    cash = await ledger('Head office cash', 'asset');
    capital = await ledger('Owner capital', 'equity');
    materials = await ledger('Cement and steel', 'expense');
    revenue = await ledger('Running bill revenue', 'income');

    const openings = await ownerApi.put(`/api/c/${company.id}/opening-balances`, {
      data: {
        lines: [
          { ledgerId: cash.id, debitPaise: rupees(100_000), creditPaise: 0 },
          { ledgerId: capital.id, debitPaise: 0, creditPaise: rupees(100_000) },
        ],
      },
    });
    expect(openings.status(), await openings.text()).toBe(200);

    const journal = async (
      voucherDate: string,
      debit: Ledger,
      credit: Ledger,
      amount: number,
      narration: string,
      post = true,
    ) => {
      const created = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration,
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
    await journal(first!.startDate, materials, cash, 25_000, 'Cement for Tower A');
    await journal(second!.startDate, cash, revenue, 60_000, 'Running bill 1 received');
    await journal(second!.endDate, materials, cash, 5_000, 'Steel offcuts');
    await journal(second!.endDate, cash, revenue, 999_999, 'Unapproved bill', false);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('totals match after posting sample vouchers', async ({ appPage }) => {
    const [first, second] = year.periods;
    await signIn(appPage, owner);
    await openTrialBalance(appPage, company);
    await expect(appPage.getByRole('combobox', { name: 'Financial year' })).toHaveText(year.label);
    await expect(appPage.getByRole('combobox', { name: 'Period' })).toHaveText('Whole year');
    await expect(appPage.getByLabel('Report period')).toHaveText(
      `${formatIsoDate(year.startDate)} to ${formatIsoDate(year.endDate)}, posted vouchers only`,
    );

    // Whole year: openings plus every posted voucher; the draft is left out.
    await expectRow(appPage, cash, [
      rupees(100_000),
      rupees(60_000),
      rupees(30_000),
      rupees(130_000),
    ]);
    await expectRow(appPage, capital, [-rupees(100_000), 0, 0, -rupees(100_000)]);
    await expectRow(appPage, materials, [0, rupees(30_000), 0, rupees(30_000)]);
    await expectRow(appPage, revenue, [0, 0, rupees(60_000), -rupees(60_000)]);
    await expectTotals(appPage, {
      Opening: [rupees(100_000), rupees(100_000)],
      Transactions: [rupees(90_000), rupees(90_000)],
      Closing: [rupees(160_000), rupees(160_000)],
    });

    // One month: earlier months roll into the opening balance.
    await choosePeriod(appPage, second!.label);
    await expect(appPage.getByLabel('Report period')).toHaveText(
      `${formatIsoDate(second!.startDate)} to ${formatIsoDate(second!.endDate)}, posted vouchers only`,
    );
    await expectRow(appPage, cash, [
      rupees(75_000),
      rupees(60_000),
      rupees(5_000),
      rupees(130_000),
    ]);
    await expectRow(appPage, materials, [rupees(25_000), rupees(5_000), 0, rupees(30_000)]);
    await expectRow(appPage, revenue, [0, 0, rupees(60_000), -rupees(60_000)]);
    await expectTotals(appPage, {
      Opening: [rupees(100_000), rupees(100_000)],
      Transactions: [rupees(65_000), rupees(65_000)],
      Closing: [rupees(160_000), rupees(160_000)],
    });

    await choosePeriod(appPage, first!.label);
    await expectRow(appPage, cash, [rupees(100_000), 0, rupees(25_000), rupees(75_000)]);
    await expectTotals(appPage, {
      Opening: [rupees(100_000), rupees(100_000)],
      Transactions: [rupees(25_000), rupees(25_000)],
      Closing: [rupees(100_000), rupees(100_000)],
    });
    await expect(
      appPage.getByRole('grid', { name: 'Trial balance' }).getByRole('row', { name: revenue.name }),
    ).toHaveCount(0);

    // The API agrees with the screen.
    const report = (await (
      await ownerApi.get(`/api/c/${company.id}/trial-balance?year=${year.id}&period=${second!.id}`)
    ).json()) as TrialBalance;
    expect(report.from).toBe(second!.startDate);
    expect(report.rows.find((row) => row.ledgerId === cash.id)).toMatchObject({
      openingPaise: rupees(75_000),
      debitPaise: rupees(60_000),
      creditPaise: rupees(5_000),
      closingPaise: rupees(130_000),
    });
  });

  test('drill-down opens ledger detail', async ({ appPage }) => {
    const second = year.periods[1]!;
    await signIn(appPage, owner);
    await openTrialBalance(appPage, company);
    await choosePeriod(appPage, second.label);
    await appPage
      .getByRole('grid', { name: 'Trial balance' })
      .getByRole('link', { name: cash.name })
      .click();

    await expect(appPage.getByRole('heading', { level: 1, name: cash.name })).toBeVisible();
    await expect(appPage.getByLabel('Entries period')).toHaveText(
      `${formatIsoDate(second.startDate)} to ${formatIsoDate(second.endDate)}, posted vouchers only`,
    );
    await expect(appPage.getByLabel('Opening balance')).toHaveText(balance(rupees(75_000)));
    await expect(appPage.getByLabel('Closing balance')).toHaveText(balance(rupees(130_000)));
    const entries = appPage.getByRole('grid', { name: 'Ledger entries' });
    await expect(entries.getByRole('row')).toHaveCount(3);
    const received = entries.getByRole('row', { name: new RegExp(`${jv}0002`) });
    await expect(received).toContainText('Running bill 1 received');
    await expect(received.getByRole('gridcell').nth(5)).toHaveText(formatPaise(rupees(60_000)));
    await expect(received.getByRole('gridcell').nth(7)).toHaveText(balance(rupees(135_000)));
    const steel = entries.getByRole('row', { name: new RegExp(`${jv}0003`) });
    await expect(steel.getByRole('gridcell').nth(6)).toHaveText(formatPaise(rupees(5_000)));
    await expect(steel.getByRole('gridcell').nth(7)).toHaveText(balance(rupees(130_000)));
    await expect(entries).not.toContainText('Unapproved bill');

    // An entry opens its voucher.
    await received.click();
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0002` })).toBeVisible();

    // From the whole-year report the ledger shows every entry in the year.
    await openTrialBalance(appPage, company);
    await appPage
      .getByRole('grid', { name: 'Trial balance' })
      .getByRole('link', { name: cash.name })
      .click();
    await expect(appPage.getByLabel('Opening balance')).toHaveText(balance(rupees(100_000)));
    await expect(entries.getByRole('row')).toHaveCount(4);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(balance(rupees(130_000)));
  });
});
