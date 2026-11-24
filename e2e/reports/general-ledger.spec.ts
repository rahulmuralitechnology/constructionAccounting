import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  defaultVoucherPrefix,
  formatBalance,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
  type FinancialYear,
  type Ledger,
  type LedgerStatement,
  type LineDimensions,
  type Project,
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

async function openGeneralLedger(page: Page, company: Company) {
  const sideNav = page.getByRole('navigation', { name: 'Side navigation' });
  await sideNav.getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav.getByRole('link', { name: 'General ledger' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'General ledger' })).toBeVisible();
}

async function chooseLedger(page: Page, ledger: Ledger) {
  await page.getByRole('combobox', { name: 'Ledger', exact: true }).fill(ledger.name);
  await page.getByRole('option', { name: ledger.name }).click();
}

/** Types a date into an MUI date field, section by section (DD/MM/YYYY). */
async function fillDate(page: Page, label: string, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

const rupees = (amount: number) => amount * 100;
const balance = (paise: number) => formatBalance(paise, formatPaise);

test.describe('F1.10 General ledger report', () => {
  test.skip(({ target }) => target !== 'web', 'The general ledger is verified in the web app.');

  let ownerApi: APIRequestContext;
  let owner: TestUser;
  let company: Company;
  let year: FinancialYear;
  let bank: Ledger;
  let materials: Ledger;
  let capital: Ledger;
  let towerA: Project;
  let towerB: Project;
  let concrete: DimensionValue;
  let jv: string;

  const entries = (page: Page) => page.getByRole('grid', { name: 'Ledger entries' });
  const entryRow = (page: Page, number: number) =>
    entries(page).getByRole('row', { name: new RegExp(`${jv}${String(number).padStart(4, '0')}`) });
  /** Date, Voucher, Type, Narration, Dimensions, Debit, Credit, Running balance. */
  const runningBalance = (page: Page, number: number) =>
    entryRow(page, number).getByRole('gridcell').nth(7);

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('gl-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    const login = await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    expect(login.ok()).toBe(true);
    company = await createCompanyViaApi(ownerApi, 'General Ledger');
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
    bank = await ledger('HDFC current account', 'asset');
    materials = await ledger('Site materials', 'expense');
    capital = await ledger('Partner capital', 'equity');

    const project = async (name: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/projects`, {
        data: { code: `P${randomDigits(5)}`, name },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Project;
    };
    towerA = await project('Tower A');
    towerB = await project('Tower B');
    const costCode = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'cost_code', code: `CC${randomDigits(4)}`, name: 'Concrete works' },
    });
    expect(costCode.status()).toBe(201);
    concrete = (await costCode.json()) as DimensionValue;

    const openings = await ownerApi.put(`/api/c/${company.id}/opening-balances`, {
      data: {
        lines: [
          { ledgerId: bank.id, debitPaise: rupees(50_000), creditPaise: 0 },
          { ledgerId: capital.id, debitPaise: 0, creditPaise: rupees(50_000) },
        ],
      },
    });
    expect(openings.status(), await openings.text()).toBe(200);

    const journal = async (
      voucherDate: string,
      narration: string,
      amount: number,
      debit: [Ledger, LineDimensions],
      credit: [Ledger, LineDimensions],
      post = true,
    ) => {
      const created = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration,
          lines: [
            {
              ledgerId: debit[0].id,
              debitPaise: rupees(amount),
              creditPaise: 0,
              dimensions: debit[1],
            },
            {
              ledgerId: credit[0].id,
              debitPaise: 0,
              creditPaise: rupees(amount),
              dimensions: credit[1],
            },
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
    await journal(
      first!.startDate,
      'Ready-mix concrete for Tower A',
      10_000,
      [materials, { project: towerA.id, cost_code: concrete.id }],
      [bank, { project: towerA.id, cost_code: concrete.id }],
    );
    await journal(
      first!.endDate,
      'Partner funds for Tower B',
      20_000,
      [bank, { project: towerB.id }],
      [capital, {}],
    );
    await journal(
      second!.startDate,
      'Shuttering for Tower B',
      4_000,
      [materials, { project: towerB.id }],
      [bank, { project: towerB.id }],
    );
    await journal(second!.startDate, 'Unposted cheque', 7_777, [bank, {}], [capital, {}], false);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('ledger lists posted entries with the right running balance', async ({ appPage }) => {
    await signIn(appPage, owner);
    await openGeneralLedger(appPage, company);
    await expect(
      appPage.getByText('Choose a ledger to see its posted entries and running balance.'),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Show entries' }).click();
    await expect(appPage.getByText('Choose a ledger.')).toBeVisible();

    await chooseLedger(appPage, bank);
    await appPage.getByRole('button', { name: 'Show entries' }).click();
    await expect(appPage.getByRole('heading', { level: 2, name: bank.name })).toBeVisible();
    await expect(appPage.getByLabel('Entries period')).toHaveText(
      `${formatIsoDate(year.startDate)} to ${formatIsoDate(year.endDate)}, posted vouchers only`,
    );
    await expect(appPage.getByLabel('Opening balance')).toHaveText(balance(rupees(50_000)));
    await expect(entries(appPage).getByRole('row')).toHaveCount(4);
    await expect(entryRow(appPage, 1)).toContainText('Ready-mix concrete for Tower A');
    await expect(entryRow(appPage, 1)).toContainText(`Project: ${towerA.code}`);
    await expect(entryRow(appPage, 1)).toContainText(`Cost code: ${concrete.code}`);
    await expect(runningBalance(appPage, 1)).toHaveText(balance(rupees(40_000)));
    await expect(runningBalance(appPage, 2)).toHaveText(balance(rupees(60_000)));
    await expect(runningBalance(appPage, 3)).toHaveText(balance(rupees(56_000)));
    await expect(appPage.getByLabel('Closing balance')).toHaveText(balance(rupees(56_000)));
    await expect(entries(appPage)).not.toContainText('Unposted cheque');

    // The API gives the same statement.
    const statement = (await (
      await ownerApi.get(`/api/c/${company.id}/ledgers/${bank.id}/entries`)
    ).json()) as LedgerStatement;
    expect(statement.entries.map((entry) => entry.balancePaise)).toEqual([
      rupees(40_000),
      rupees(60_000),
      rupees(56_000),
    ]);

    // A line opens its voucher.
    await entryRow(appPage, 2).getByRole('gridcell').nth(3).click();
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0002` })).toBeVisible();
    await expect(appPage.getByLabel('Narration', { exact: true })).toHaveText(
      'Partner funds for Tower B',
    );
  });

  test('entries can be filtered by date and dimension', async ({ appPage }) => {
    const second = year.periods[1]!;
    await signIn(appPage, owner);
    await openGeneralLedger(appPage, company);
    await chooseLedger(appPage, bank);

    // By date: earlier entries roll into the opening balance.
    await fillDate(appPage, 'From', second.startDate);
    await fillDate(appPage, 'To', second.endDate);
    await appPage.getByRole('button', { name: 'Show entries' }).click();
    await expect(appPage.getByLabel('Entries period')).toHaveText(
      `${formatIsoDate(second.startDate)} to ${formatIsoDate(second.endDate)}, posted vouchers only`,
    );
    await expect(appPage.getByLabel('Opening balance')).toHaveText(balance(rupees(60_000)));
    await expect(entries(appPage).getByRole('row')).toHaveCount(2);
    await expect(runningBalance(appPage, 3)).toHaveText(balance(rupees(56_000)));

    // By project, across the whole year: only Tower B lines, and no untagged opening.
    await fillDate(appPage, 'From', year.startDate);
    await fillDate(appPage, 'To', year.endDate);
    await selectOption(appPage, 'Filter by', 'Project');
    await selectOption(appPage, 'Project', new RegExp(towerB.code));
    await appPage.getByRole('button', { name: 'Show entries' }).click();
    await expect(appPage.getByLabel('Opening balance')).toHaveText(balance(0));
    await expect(entries(appPage).getByRole('row')).toHaveCount(3);
    await expect(runningBalance(appPage, 2)).toHaveText(balance(rupees(20_000)));
    await expect(runningBalance(appPage, 3)).toHaveText(balance(rupees(16_000)));
    await expect(entryRow(appPage, 1)).toHaveCount(0);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(balance(rupees(16_000)));

    // By cost code: only the concrete line.
    await selectOption(appPage, 'Filter by', 'Cost code');
    await selectOption(appPage, 'Cost code', new RegExp(concrete.code));
    await appPage.getByRole('button', { name: 'Show entries' }).click();
    await expect(entries(appPage).getByRole('row')).toHaveCount(2);
    await expect(runningBalance(appPage, 1)).toHaveText(balance(-rupees(10_000)));
    await expect(appPage.getByLabel('Closing balance')).toHaveText(balance(-rupees(10_000)));
    expect(new URL(appPage.url()).searchParams.get('dimension')).toBe('cost_code');
  });
});
