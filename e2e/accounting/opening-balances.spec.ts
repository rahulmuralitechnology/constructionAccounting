import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  financialYearDates,
  financialYearStartFor,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type Company,
  type Ledger,
  type Project,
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

async function openSection(page: Page, company: Company, section: string) {
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Home' })
    .click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: section })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

async function fillRow(
  page: Page,
  n: number,
  ledger: Ledger,
  side: 'Debit' | 'Credit',
  amount: string,
) {
  const table = page.getByRole('table', { name: 'Opening balances' });
  await table.getByRole('combobox', { name: `Ledger for row ${n}` }).fill(ledger.name);
  await page.getByRole('option', { name: ledger.name, exact: true }).click();
  await table.getByLabel(`${side} for row ${n}`).fill(amount);
}

const balanceStatus = (page: Page) =>
  page.getByRole('region', { name: 'Opening totals' }).getByRole('status');

const tbCell = (page: Page, ledger: Ledger, field: string) =>
  page
    .getByRole('grid', { name: 'Trial balance' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .locator(`[data-field="${field}"]`);

const totalsRow = (page: Page, label: string) =>
  page.getByRole('table', { name: 'Trial balance totals' }).getByRole('row', { name: label });

const today = todayInIndia();
const year = financialYearDates(financialYearStartFor(today, 4), 4);

test.describe('F1.06 Opening balances', () => {
  test.skip(({ target }) => target !== 'web', 'Opening balances are verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let cash: Ledger;
  let capital: Ledger;
  let supplier: Ledger;
  let revenue: Ledger;
  let project: Project;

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
    ownerApi = await login(createUser('ob-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Opening');
    accountant = createUser('ob-accountant');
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
    capital = await ledger('Partners capital', 'equity');
    supplier = await ledger('Shree Cement', 'liability');
    revenue = await ledger('Contract revenue', 'income');
    const created = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `OB${randomDigits(4)}`, name: 'Hinjewadi tower' },
    });
    expect(created.status()).toBe(201);
    project = (await created.json()) as Project;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('balances are entered, and a mismatch cannot be saved', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Opening balances');
    await expect(appPage.getByLabel('Opening date')).toContainText(formatIsoDate(year.startDate));

    await fillRow(appPage, 1, cash, 'Debit', '1,00,000');
    await fillRow(appPage, 2, capital, 'Credit', '80000');
    await expect(balanceStatus(appPage)).toHaveText(`Difference ${formatPaise(2_000_000)}`);
    const save = appPage.getByRole('button', { name: 'Save opening balances' });
    await expect(save).toBeDisabled();

    // The server refuses a mismatched set too.
    const rejected = await accountantApi.put(`/api/c/${company.id}/opening-balances`, {
      data: {
        lines: [
          { ledgerId: cash.id, projectId: null, debitPaise: 10_000_000, creditPaise: 0 },
          { ledgerId: capital.id, projectId: null, debitPaise: 0, creditPaise: 8_000_000 },
        ],
      },
    });
    expect(rejected.status()).toBe(422);
    expect((await rejected.json()).message).toBe(
      `Opening debits (${formatPaise(10_000_000)}) and credits (${formatPaise(8_000_000)}) must be equal. The difference is ${formatPaise(2_000_000)}.`,
    );

    // A supplier balance on the project makes it balance.
    await appPage.getByRole('button', { name: 'Add row' }).click();
    await fillRow(appPage, 3, supplier, 'Credit', '20000');
    await appPage.getByRole('combobox', { name: 'Project for row 3' }).click();
    await appPage.getByRole('option', { name: new RegExp(`^${project.code}`) }).click();
    await expect(balanceStatus(appPage)).toHaveText('Balanced');
    await save.click();
    await expect(appPage.getByText('Opening balances saved.')).toBeVisible();
    await expect(
      appPage.getByRole('list', { name: 'History' }).getByRole('listitem').first(),
    ).toContainText(`3 rows, ${formatPaise(10_000_000)} each side`);

    await appPage.reload();
    await expect(appPage.getByLabel('Debit for row 1')).toHaveValue('100000.00');
    await expect(appPage.getByRole('combobox', { name: 'Project for row 3' })).toContainText(
      project.code,
    );
    const saved = await (await accountantApi.get(`/api/c/${company.id}/ledgers/${cash.id}`)).json();
    expect((saved as Ledger).balancePaise).toBe(10_000_000);
  });

  test('the balanced set appears in the trial balance as opening', async ({ appPage }) => {
    const draft = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration: 'First running bill',
        lines: [
          { ledgerId: cash.id, debitPaise: 500_000, creditPaise: 0 },
          { ledgerId: revenue.id, debitPaise: 0, creditPaise: 500_000 },
        ],
      },
    });
    const { id } = (await draft.json()) as { id: string };
    expect((await accountantApi.post(`/api/c/${company.id}/vouchers/${id}/post`)).status()).toBe(
      200,
    );

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Trial balance');
    await expect(appPage.getByRole('combobox', { name: 'Financial year' })).toHaveText(year.label);
    await expect(tbCell(appPage, cash, 'openingPaise')).toHaveText(`${formatPaise(10_000_000)} Dr`);
    await expect(tbCell(appPage, cash, 'debitPaise')).toHaveText(formatPaise(500_000));
    await expect(tbCell(appPage, cash, 'closingPaise')).toHaveText(`${formatPaise(10_500_000)} Dr`);
    await expect(tbCell(appPage, capital, 'openingPaise')).toHaveText(
      `${formatPaise(8_000_000)} Cr`,
    );
    await expect(tbCell(appPage, supplier, 'openingPaise')).toHaveText(
      `${formatPaise(2_000_000)} Cr`,
    );
    await expect(tbCell(appPage, revenue, 'openingPaise')).toHaveText(formatPaise(0));
    await expect(tbCell(appPage, revenue, 'closingPaise')).toHaveText(`${formatPaise(500_000)} Cr`);
    await expect(totalsRow(appPage, 'Opening')).toHaveText(
      `Opening${formatPaise(10_000_000)}${formatPaise(10_000_000)}`,
    );
    await expect(totalsRow(appPage, 'Closing')).toHaveText(
      `Closing${formatPaise(10_500_000)}${formatPaise(10_500_000)}`,
    );
    await expect(appPage.getByRole('status', { name: 'Totals check' })).toHaveText(
      'Debits equal credits',
    );
  });

  test('balances can be imported from the template', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Opening balances');

    const downloading = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Download template' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`opening-balances-${company.code}.csv`);
    const template = await readFile((await download.path())!, 'utf8');
    expect(template.split('\r\n')[0]).toBe('Ledger,Project code,Debit,Credit');
    expect(template).toContain(`${cash.name},,,`);
    expect(template).toContain(`${supplier.name},,,`);

    const upload = (name: string, body: string) =>
      appPage.getByLabel('Opening balances file').setInputFiles({
        name,
        mimeType: 'text/csv',
        buffer: Buffer.from(body),
      });

    // Problems are listed by spreadsheet row, and nothing is replaced.
    await upload(
      'opening.csv',
      [
        'Ledger,Project code,Debit,Credit',
        `${cash.name},,"1,20,000",`,
        `Unknown ledger,,,5000`,
        `${supplier.name},NOPE,,20000`,
      ].join('\n'),
    );
    const problems = appPage.getByRole('alert', { name: 'Import problems' });
    await expect(problems).toContainText('Row 3: there is no ledger named "Unknown ledger".');
    await expect(problems).toContainText('Row 4: there is no project with code "NOPE".');
    await expect(appPage.getByLabel('Debit for row 1')).toHaveValue('100000.00');

    await upload(
      'opening.csv',
      [
        'Ledger,Project code,Debit,Credit',
        `${cash.name},,"1,20,000",`,
        `${capital.name},,,"1,00,000"`,
        `${supplier.name},${project.code},,20000`,
      ].join('\n'),
    );
    await expect(problems).toBeHidden();
    await expect(
      appPage.getByText('Imported 3 rows from opening.csv. Check them, then save.'),
    ).toBeVisible();
    await expect(appPage.getByLabel('Debit for row 1')).toHaveValue('1,20,000');
    await expect(balanceStatus(appPage)).toHaveText('Balanced');
    await appPage.getByRole('button', { name: 'Save opening balances' }).click();
    await expect(appPage.getByText('Opening balances saved.')).toBeVisible();

    await openSection(appPage, company, 'Trial balance');
    await expect(tbCell(appPage, cash, 'openingPaise')).toHaveText(`${formatPaise(12_000_000)} Dr`);
    await expect(tbCell(appPage, capital, 'openingPaise')).toHaveText(
      `${formatPaise(10_000_000)} Cr`,
    );
  });
});
