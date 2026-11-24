import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import type { APIRequestContext, Download, Page } from '@playwright/test';
import {
  BULK_IMPORT_TEMPLATE_HEADERS,
  buildXlsx,
  formatPaise,
  gstinCheckCharacter,
  parseCsv,
  parseXlsx,
  type Company,
  type Ledger,
  type OpeningBalances,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function loginApi(
  requestFactory: {
    newContext: (options?: {
      baseURL?: string;
      ignoreHTTPSErrors?: boolean;
    }) => Promise<APIRequestContext>;
  },
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await requestFactory.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok()).toBe(true);
  return api;
}

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openSection(page: Page, company: Company, section: string) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

async function readDownloadBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  return readFile(filePath!);
}

function validGstin(stateCode: string, pan: string): string {
  const first14 = `${stateCode}${pan}1Z`;
  return first14 + gstinCheckCharacter(first14);
}

test.describe('F7.10 Bulk import', () => {
  test.skip(({ target }) => target !== 'web', 'Bulk import is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let cashierApi: APIRequestContext;
  let auditorApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;
  let pm: TestUser;
  let cashier: TestUser;
  let auditor: TestUser;
  let company: Company;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('imp-owner', { owner: true });
    ownerApi = await loginApi(playwright.request, owner);
    company = await createCompanyViaApi(ownerApi, 'Bulk Import');

    accountant = createUser('imp-accountant');
    pm = createUser('imp-pm');
    cashier = createUser('imp-cashier');
    auditor = createUser('imp-auditor');
    grantCompany(accountant.email, company.code, 'accountant');
    grantCompany(pm.email, company.code, 'project_manager');
    grantCompany(cashier.email, company.code, 'cashier');
    grantCompany(auditor.email, company.code, 'auditor');

    accountantApi = await loginApi(playwright.request, accountant);
    cashierApi = await loginApi(playwright.request, cashier);
    auditorApi = await loginApi(playwright.request, auditor);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await cashierApi.dispose();
    await auditorApi.dispose();
  });

  test('downloads CSV and XLSX templates for parties, ledgers, opening balances, and projects', async ({
    appPage,
  }) => {
    await signIn(appPage, owner);
    await openSection(appPage, company, 'Bulk import');

    const tabs = [
      { label: 'Parties', kind: 'parties' as const },
      { label: 'Ledgers', kind: 'ledgers' as const },
      { label: 'Opening balances', kind: 'opening_balances' as const },
      { label: 'Projects', kind: 'projects' as const },
    ];

    for (const tab of tabs) {
      await appPage
        .getByRole('tablist', { name: 'Import type' })
        .getByRole('tab', { name: tab.label })
        .click();

      const csvDlPromise = appPage.waitForEvent('download');
      await appPage.getByRole('button', { name: 'Download CSV template' }).click();
      const csvDl = await csvDlPromise;
      expect(csvDl.suggestedFilename()).toMatch(/\.csv$/);
      const csvText = (await readDownloadBytes(csvDl)).toString('utf8');
      const csvRows = parseCsv(csvText);
      expect(csvRows[0]).toEqual([...BULK_IMPORT_TEMPLATE_HEADERS[tab.kind]]);
      expect(csvRows.length).toBeGreaterThanOrEqual(2);

      const xlsxDlPromise = appPage.waitForEvent('download');
      await appPage.getByRole('button', { name: 'Download Excel (.xlsx) template' }).click();
      const xlsxDl = await xlsxDlPromise;
      expect(xlsxDl.suggestedFilename()).toMatch(/\.xlsx$/);
      const xlsxBytes = await readDownloadBytes(xlsxDl);
      const workbook = parseXlsx(xlsxBytes, { inflateRaw: inflateRawSync });
      expect(workbook.sheets.length).toBe(2);
      expect(workbook.sheets[1]!.name).toBe('Instructions');
      expect(workbook.sheets[0]!.rows[0]).toEqual([...BULK_IMPORT_TEMPLATE_HEADERS[tab.kind]]);
      expect(workbook.sheets[0]!.rows.length).toBeGreaterThanOrEqual(2);
    }
  });

  test('parties: file with errors shows row-level messages, blocks import, and imports zero rows; clean xlsx imports all rows', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Bulk import');

    const validPan = `AAPFU${randomDigits(4)}F`;
    const goodGstin = validGstin('27', validPan);
    const badGstin = `${goodGstin.slice(0, 14)}${goodGstin[14] === 'A' ? 'B' : 'A'}`;

    const errorCsv = [
      BULK_IMPORT_TEMPLATE_HEADERS.parties.join(','),
      `IMP-VALID-1,Valid Supplier Ltd,supplier,Ramesh,+91 9820012345,valid@example.com,Pune,27,411001,${validPan},${goodGstin},30,100000.00,,194C,TRUE`,
      `IMP-BAD-2,,supplier,,,,,99,123,,${badGstin},-5,-10,,,TRUE`,
      `IMP-VALID-1,Duplicate Code Ltd,invalid_type,,,,,,,,,,,,,,,,TRUE`,
    ].join('\n');

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'parties-with-errors.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(errorCsv, 'utf8'),
    });

    await expect(appPage.getByText('Total rows: 3')).toBeVisible();
    await expect(appPage.getByText('Valid: 1')).toBeVisible();
    await expect(appPage.getByText('Errors: 2')).toBeVisible();

    const summary = appPage.getByRole('alert', { name: 'Validation summary' });
    await expect(summary).toContainText('Import blocked: fix all errors before importing.');

    const grid = appPage.getByRole('grid', { name: 'Validation preview' });
    const row2 = grid.getByRole('row').filter({ hasText: 'Valid Supplier Ltd' });
    await expect(row2).toContainText('Valid');
    const row3 = grid.getByRole('row').filter({ hasText: 'IMP-BAD-2' });
    await expect(row3).toContainText('Error');
    await expect(row3).toContainText('name:');
    await expect(row3).toContainText('gstin:');
    await expect(row3).toContainText('state_code:');

    const row4 = grid.getByRole('row').filter({ hasText: 'Duplicate Code Ltd' });
    await expect(row4).toContainText('Error');
    await expect(row4).toContainText('code:');
    await expect(row4).toContainText('type:');

    const errReportPromise = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Download error report CSV' }).click();
    const errReportDl = await errReportPromise;
    const errReportCsv = parseCsv((await readDownloadBytes(errReportDl)).toString('utf8'));
    expect(errReportCsv[0]!.slice(0, 3)).toEqual(['row_number', 'status', 'errors']);
    expect(errReportCsv.length).toBe(3);
    expect(errReportCsv[1]![0]).toBe('3');

    const importBtn = appPage.getByRole('button', { name: 'Import valid rows' });
    await expect(importBtn).toBeDisabled();

    // Direct API commit with the same error file must reject 400 and leave DB untouched (all-or-nothing).
    const rejectedCommit = await accountantApi.post(`/api/c/${company.id}/import/parties/commit`, {
      data: {
        fileName: 'parties-with-errors.csv',
        format: 'csv',
        csvText: errorCsv,
      },
    });
    expect(rejectedCommit.status()).toBe(400);
    const rejectedBody = (await rejectedCommit.json()) as { code: string; preview: { valid: boolean } };
    expect(rejectedBody.code).toBe('VALIDATION_FAILED');
    expect(rejectedBody.preview.valid).toBe(false);

    const partiesBeforeRes = await accountantApi.get(`/api/c/${company.id}/parties`);
    expect(partiesBeforeRes.ok()).toBe(true);
    expect((await partiesBeforeRes.json()) as Party[]).toHaveLength(0);

    // Now upload a clean 3-row .xlsx file and import all rows.
    const cusPan = `AAACL${randomDigits(4)}F`;
    const cusGstin = validGstin('27', cusPan);
    const supPan = `AABCS${randomDigits(4)}K`;
    const supGstin = validGstin('29', supPan);

    const cleanXlsx = buildXlsx([
      [...BULK_IMPORT_TEMPLATE_HEADERS.parties],
      [
        'IMP-CUS-1',
        'Sahyadri Towers Pvt Ltd',
        'customer',
        'Meera Joshi',
        '+91 9822011111',
        'meera@sahyadri.example',
        'Baner Road, Pune',
        '27',
        '411045',
        cusPan,
        cusGstin,
        '30',
        '2500000.00',
        '',
        '',
        'TRUE',
      ],
      [
        'IMP-SUP-1',
        'Deccan Steel Works',
        'supplier',
        'Vikram Rao',
        '+91 9845022222',
        'sales@deccansteel.example',
        'Peenya, Bengaluru',
        '29',
        '560058',
        supPan,
        supGstin,
        '45',
        '1500000.00',
        '',
        '194C',
        'TRUE',
      ],
      [
        'IMP-EMP-1',
        'Rohan Kulkarni',
        'employee',
        'Rohan Kulkarni',
        '+91 9823033333',
        'rohan@company.example',
        'Pune',
        '27',
        '411001',
        '',
        '',
        '',
        '',
        '',
        '',
        'TRUE',
      ],
    ]);

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'parties-clean.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(cleanXlsx),
    });

    await expect(appPage.getByText('Total rows: 3')).toBeVisible();
    await expect(appPage.getByText('Valid: 3')).toBeVisible();
    await expect(appPage.getByText('Errors: 0')).toBeVisible();
    await expect(importBtn).toBeEnabled();

    await importBtn.click();
    await expect(appPage.getByText('Imported 3 parties cleanly.')).toBeVisible();

    await appPage.getByRole('link', { name: 'View Parties' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Parties' })).toBeVisible();
    const partiesGrid = appPage.getByRole('grid', { name: 'Parties' });
    await expect(partiesGrid).toContainText('IMP-CUS-1');
    await expect(partiesGrid).toContainText('IMP-SUP-1');
    await expect(partiesGrid).toContainText('IMP-EMP-1');

    const partiesAfter = (await (
      await accountantApi.get(`/api/c/${company.id}/parties`)
    ).json()) as Party[];
    expect(partiesAfter).toHaveLength(3);
    const cus = partiesAfter.find((p) => p.code === 'IMP-CUS-1');
    const sup = partiesAfter.find((p) => p.code === 'IMP-SUP-1');
    expect(cus?.gstin).toBe(cusGstin);
    expect(cus?.stateCode).toBe('27');
    expect(sup?.gstin).toBe(supGstin);
    expect(sup?.stateCode).toBe('29');
  });

  test('ledgers: rejects invalid group without partial insert, then imports clean CSV', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Bulk import');
    await appPage
      .getByRole('tablist', { name: 'Import type' })
      .getByRole('tab', { name: 'Ledgers' })
      .click();

    const badLedgersCsv = [
      BULK_IMPORT_TEMPLATE_HEADERS.ledgers.join(','),
      'Import Site Cash,Cash-in-Hand,asset,,,',
      'Bad Group Ledger,Nonexistent Group,expense,,,',
    ].join('\n');

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'ledgers-error.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(badLedgersCsv, 'utf8'),
    });

    await expect(appPage.getByText('Valid: 1')).toBeVisible();
    await expect(appPage.getByText('Errors: 1')).toBeVisible();
    await expect(
      appPage.getByRole('grid', { name: 'Validation preview' }),
    ).toContainText('Unknown ledger group "Nonexistent Group".');
    await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();

    const badCommit = await accountantApi.post(`/api/c/${company.id}/import/ledgers/commit`, {
      data: { fileName: 'ledgers-error.csv', format: 'csv', csvText: badLedgersCsv },
    });
    expect(badCommit.status()).toBe(400);
    expect((await (await accountantApi.get(`/api/c/${company.id}/ledgers`)).json()) as Ledger[])
      .toHaveLength(0);

    const cleanLedgersCsv = [
      BULK_IMPORT_TEMPLATE_HEADERS.ledgers.join(','),
      'Import Site Cash,Cash-in-Hand,asset,,,',
      'Import Share Capital,Share Capital,equity,,,',
      'Import Cement Expense,Materials Consumed,expense,project,material,',
    ].join('\n');

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'ledgers-clean.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(cleanLedgersCsv, 'utf8'),
    });

    await expect(appPage.getByText('Valid: 3')).toBeVisible();
    await expect(appPage.getByText('Errors: 0')).toBeVisible();
    await appPage.getByRole('button', { name: 'Import valid rows' }).click();
    await expect(appPage.getByText('Imported 3 ledgers cleanly.')).toBeVisible();

    await appPage.getByRole('link', { name: 'View Ledgers' }).click();
    const ledgersGrid = appPage.getByRole('grid', { name: 'Ledgers' });
    await expect(ledgersGrid).toContainText('Import Site Cash');
    await expect(ledgersGrid).toContainText('Import Share Capital');
    await expect(ledgersGrid).toContainText('Import Cement Expense');
  });

  test('projects: enforces permissions, blocks error files, and imports clean xlsx with budgets', async ({
    appPage,
  }) => {
    // Permission checks via API.
    const accForbidden = await accountantApi.post(`/api/c/${company.id}/import/projects/commit`, {
      data: {
        fileName: 'p.csv',
        csvText: 'code,name\nPRJ-X,Test',
      },
    });
    expect(accForbidden.status()).toBe(403);

    const cashForbidden = await cashierApi.post(
      `/api/c/${company.id}/import/opening_balances/commit`,
      {
        data: {
          fileName: 'ob.csv',
          csvText: 'ledger_name,project_code,debit,credit\nImport Site Cash,,100,0\nImport Share Capital,,0,100',
        },
      },
    );
    expect(cashForbidden.status()).toBe(403);

    const audForbidden = await auditorApi.post(`/api/c/${company.id}/import/parties/preview`, {
      data: {
        fileName: 'parties.csv',
        csvText: 'code,name,type\nP1,Test,customer',
      },
    });
    expect(audForbidden.status()).toBe(403);

    await signIn(appPage, owner);
    await openSection(appPage, company, 'Bulk import');
    await appPage
      .getByRole('tablist', { name: 'Import type' })
      .getByRole('tab', { name: 'Projects' })
      .click();

    const errorProjectsXlsx = buildXlsx([
      [...BULK_IMPORT_TEMPLATE_HEADERS.projects],
      [
        'IMP-PRJ-VALID',
        'Valid Project',
        'IMP-CUS-1',
        'Pune',
        pm.email,
        '1000000.00',
        '2026-04-01',
        '2027-03-31',
        'active',
        '100000.00',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      [
        'IMP-PRJ-BAD',
        'Bad Dates Project',
        'NO-SUCH-CLIENT',
        'Pune',
        '',
        '100000.00',
        '2026-10-10',
        '2026-10-01',
        'active',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    ]);

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'projects-error.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(errorProjectsXlsx),
    });

    await expect(appPage.getByText('Valid: 1')).toBeVisible();
    await expect(appPage.getByText('Errors: 1')).toBeVisible();
    await expect(appPage.getByRole('grid', { name: 'Validation preview' })).toContainText(
      'End date must be on or after the start date.',
    );
    await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();

    const errRes = await ownerApi.post(`/api/c/${company.id}/import/projects/commit`, {
      data: {
        fileName: 'projects-error.xlsx',
        format: 'xlsx',
        contentBase64: Buffer.from(errorProjectsXlsx).toString('base64'),
      },
    });
    expect(errRes.status()).toBe(400);
    expect((await (await ownerApi.get(`/api/c/${company.id}/projects`)).json()) as Project[])
      .toHaveLength(0);

    const cleanProjectsXlsx = buildXlsx([
      [...BULK_IMPORT_TEMPLATE_HEADERS.projects],
      [
        'IMP-PRJ-1',
        'Baner Commercial Hub',
        'IMP-CUS-1',
        'Pune',
        pm.email,
        '15000000.00',
        '2026-04-01',
        '2027-03-31',
        'active',
        '2500000.00',
        '0.00',
        '4000000.00',
        '0.00',
        '0.00',
        '0.00',
        'Imported Phase 1',
      ],
      [
        'IMP-PRJ-2',
        'Kothrud Annex',
        '',
        'Pune',
        '',
        '5000000.00',
        '2026-06-01',
        '2026-12-31',
        'on_hold',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '',
      ],
    ]);

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'projects-clean.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(cleanProjectsXlsx),
    });

    await expect(appPage.getByText('Valid: 2')).toBeVisible();
    await expect(appPage.getByText('Errors: 0')).toBeVisible();
    await appPage.getByRole('button', { name: 'Import valid rows' }).click();
    await expect(appPage.getByText('Imported 2 projects cleanly.')).toBeVisible();

    await appPage.getByRole('link', { name: 'View Projects' }).click();
    const projectsGrid = appPage.getByRole('grid', { name: 'Projects' });
    await expect(projectsGrid).toContainText('IMP-PRJ-1');
    await expect(projectsGrid).toContainText('Baner Commercial Hub');
    await expect(projectsGrid).toContainText(pm.displayName);
    await expect(projectsGrid).toContainText(formatPaise(650_000_000));
    await expect(projectsGrid).toContainText('IMP-PRJ-2');
  });

  test('opening balances: blocks unbalanced file importing zero rows, then imports balanced CSV into Trial balance', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Bulk import');
    await appPage
      .getByRole('tablist', { name: 'Import type' })
      .getByRole('tab', { name: 'Opening balances' })
      .click();

    const unbalancedCsv = [
      BULK_IMPORT_TEMPLATE_HEADERS.opening_balances.join(','),
      'Import Site Cash,,100000.00,0.00',
      'Import Share Capital,,0.00,80000.00',
    ].join('\n');

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'opening-unbalanced.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(unbalancedCsv, 'utf8'),
    });

    const summary = appPage.getByRole('alert', { name: 'Validation summary' });
    await expect(summary).toContainText('must be equal');
    await expect(summary).toContainText('20,000.00');
    await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();

    const unbalancedRes = await accountantApi.post(
      `/api/c/${company.id}/import/opening_balances/commit`,
      {
        data: { fileName: 'opening-unbalanced.csv', format: 'csv', csvText: unbalancedCsv },
      },
    );
    expect(unbalancedRes.status()).toBe(400);

    const obBefore = (await (
      await accountantApi.get(`/api/c/${company.id}/opening-balances`)
    ).json()) as OpeningBalances;
    expect(obBefore.lines).toHaveLength(0);

    const balancedCsv = [
      BULK_IMPORT_TEMPLATE_HEADERS.opening_balances.join(','),
      'Import Site Cash,,75000.00,0.00',
      'Import Cement Expense,IMP-PRJ-1,25000.00,0.00',
      'Import Share Capital,,0.00,100000.00',
    ].join('\n');

    await appPage.getByLabel('Bulk import file').setInputFiles({
      name: 'opening-balanced.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(balancedCsv, 'utf8'),
    });

    await expect(appPage.getByText('Valid: 3')).toBeVisible();
    await expect(appPage.getByText('Errors: 0')).toBeVisible();
    await appPage.getByRole('button', { name: 'Import valid rows' }).click();
    await expect(appPage.getByText('Imported 3 opening balances cleanly.')).toBeVisible();

    await appPage.getByRole('link', { name: 'View Trial balance' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
    const tbGrid = appPage.getByRole('grid', { name: 'Trial balance' });
    await expect(tbGrid).toContainText('Import Site Cash');
    await expect(tbGrid).toContainText(`${formatPaise(7_500_000)} Dr`);
    await expect(tbGrid).toContainText('Import Cement Expense');
    await expect(tbGrid).toContainText(`${formatPaise(2_500_000)} Dr`);
    await expect(tbGrid).toContainText('Import Share Capital');
    await expect(tbGrid).toContainText(`${formatPaise(10_000_000)} Cr`);
    await expect(appPage.getByRole('status', { name: 'Totals check' })).toHaveText(
      'Debits equal credits',
    );
  });
});
