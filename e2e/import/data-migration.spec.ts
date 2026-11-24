import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import type { APIRequestContext, Download, Page } from '@playwright/test';
import { parseCsv, parseXlsx, type Company, type TrialBalance } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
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

async function openCompanySection(page: Page, company: Company, linkLabel: string) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: linkLabel, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: linkLabel })).toBeVisible();
}

async function readDownloadBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  return readFile(filePath!);
}

test.describe('F8.03 Data migration', () => {
  test.skip(({ target }) => target !== 'web', 'Data migration is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let owner: TestUser;
  let accountant: TestUser;
  let auditor: TestUser;
  let excelCompany: Company;
  let tallyCompany: Company;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('mig-owner', { owner: true });
    ownerApi = await loginApi(playwright.request, owner);
    excelCompany = await createCompanyViaApi(ownerApi, 'Excel Migration Co');
    tallyCompany = await createCompanyViaApi(ownerApi, 'Tally Migration Co');

    accountant = createUser('mig-accountant');
    auditor = createUser('mig-auditor');
    grantCompany(accountant.email, excelCompany.code, 'accountant');
    grantCompany(auditor.email, excelCompany.code, 'auditor');
    grantCompany(accountant.email, tallyCompany.code, 'accountant');
  });

  test.afterAll(async () => {
    await ownerApi?.dispose();
  });

  test('imports sample Excel migration workbook and reconciles Trial Balance to source totals', async ({
    appPage,
  }) => {
    await signIn(appPage, owner);
    await openCompanySection(appPage, excelCompany, 'Data migration');

    await appPage.getByRole('tab', { name: /Excel \/ CSV workbook/i }).click();

    const dlPromise = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: /Download Excel sample/i }).click();
    const download = await dlPromise;
    const sampleBytes = await readDownloadBytes(download);

    await appPage.getByLabel('Migration upload file').setInputFiles({
      name: download.suggestedFilename() || 'legacy-migration.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: sampleBytes,
    });

    await expect(appPage.getByText(/Validated .*5 new ledgers, 2 new parties, 1 new projects/)).toBeVisible();
    await expect(appPage.getByText(/Dr .*13,00,000\.00/)).toBeVisible();
    await expect(appPage.getByText(/Dr .*14,25,000\.00/)).toBeVisible();

    await appPage.getByRole('button', { name: 'Commit migration & reconcile' }).click();

    await expect(
      appPage.getByText(/Reconciled: Trial balance equals source totals .* \(0 variance across 5 ledgers\)\./),
    ).toBeVisible({ timeout: 15_000 });

    const recDlPromise = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Export XLSX' }).click();
    const recDownload = await recDlPromise;
    const recBytes = await readDownloadBytes(recDownload);
    const parsedWorkbook = parseXlsx(recBytes, {
      inflateRaw: (b) => Uint8Array.from(inflateRawSync(b)),
    });
    const recSheet = parsedWorkbook.sheets.find((s) => s.name === 'Reconciliation');
    expect(recSheet).toBeTruthy();
    expect(recSheet!.rows.some((r) => r.includes('RECONCILED'))).toBe(true);

    // Navigate directly to Trial Balance and verify live Trial Balance matches source totals
    await appPage.getByRole('link', { name: 'Open Trial Balance' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
    await expect(appPage.getByText('Legacy Axis Bank').first()).toBeVisible();
    await expect(appPage.getByText('Site Earthworks Cost').first()).toBeVisible();

    // Auditor should be able to view persisted reconciliation read-only
    await sideNav(appPage).getByRole('link', { name: 'Home' }).click();
    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await signIn(appPage, auditor);
    await openCompanySection(appPage, excelCompany, 'Data migration');
    await expect(
      appPage.getByText(/Reconciled: Trial balance equals source totals .* \(0 variance across 5 ledgers\)\./),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Commit migration & reconcile' })).toHaveCount(0);
  });

  test('validates broken XML and imports sample Tally XML with zero Trial Balance variance', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openCompanySection(appPage, tallyCompany, 'Data migration');

    const badTallyXml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE>
      <LEDGER NAME="Cash"><PARENT>Cash-in-Hand</PARENT><OPENINGBALANCE>-1000.00</OPENINGBALANCE></LEDGER>
      <LEDGER NAME="Unbalanced Equity"><PARENT>Capital Account</PARENT><OPENINGBALANCE>200.00</OPENINGBALANCE></LEDGER>
    </TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;

    await appPage.getByLabel('Migration upload file').setInputFiles({
      name: 'unbalanced-tally.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(badTallyXml, 'utf8'),
    });

    await expect(appPage.getByText(/Opening balances are out of balance/)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Commit migration & reconcile' })).toBeDisabled();

    const dlPromise = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: /Download Tally XML sample/i }).click();
    const xmlDownload = await dlPromise;
    const xmlBytes = await readDownloadBytes(xmlDownload);

    await appPage.getByLabel('Migration upload file').setInputFiles({
      name: xmlDownload.suggestedFilename() || 'tally-sample.xml',
      mimeType: 'application/xml',
      buffer: xmlBytes,
    });

    await expect(appPage.getByText(/Validated .*5 new ledgers, 2 new parties, 0 new projects/)).toBeVisible();
    await appPage.getByRole('button', { name: 'Commit migration & reconcile' }).click();

    await expect(
      appPage.getByText(/Reconciled: Trial balance equals source totals .* \(0 variance across 5 ledgers\)\./),
    ).toBeVisible({ timeout: 15_000 });

    const csvDlPromise = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Export CSV' }).click();
    const csvDownload = await csvDlPromise;
    const csvText = (await readDownloadBytes(csvDownload)).toString('utf8');
    const csvRows = parseCsv(csvText);
    expect(csvRows.some((r) => r.includes('RECONCILED'))).toBe(true);

    // Cross-check API Trial Balance matches source totals
    const tbRes = await ownerApi.get(`/api/c/${tallyCompany.id}/trial-balance`);
    expect(tbRes.ok()).toBe(true);
    const tb = (await tbRes.json()) as TrialBalance;
    const totalClosingDebit = tb.rows
      .filter((r) => r.closingPaise > 0)
      .reduce((sum, r) => sum + r.closingPaise, 0);
    const totalClosingCredit = tb.rows
      .filter((r) => r.closingPaise < 0)
      .reduce((sum, r) => sum + -r.closingPaise, 0);
    expect(totalClosingDebit).toBe(totalClosingCredit);
    expect(totalClosingDebit).toBe(178_000_000);
  });
});
