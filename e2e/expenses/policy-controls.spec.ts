import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Company,
  type EmployeeGrade,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeReceiptPng(): Buffer {
  const width = 16;
  const height = 16;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0;
    for (let x = 0; x < width; x += 1) {
      const border = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      const offset = 1 + x * 3;
      row[offset] = border ? 25 : 246;
      row[offset + 1] = border ? 85 : 248;
      row[offset + 2] = border ? 120 : 242;
    }
    rawRows.push(row);
  }

  const compressed = deflateSync(Buffer.concat(rawRows));
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, linkName: string, heading = linkName) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: linkName }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

test.describe('F4.12 Expense policy controls', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let gradeG1: EmployeeGrade;
  let employeeG1: Party;
  let travelLedger: Ledger;
  let lodgingLedger: Ledger;
  let suppliesLedger: Ledger;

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

    const owner = createUser('pol-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Expense policies');

    accountant = createUser('pol-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('pol-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    travelLedger = await createLedger('Travel conveyance', 'expense');
    lodgingLedger = await createLedger('Lodging and hotel', 'expense');
    suppliesLedger = await createLedger('Site office supplies', 'expense');

    const gradeRes = await accountantApi.post(`/api/c/${company.id}/tada-grades`, {
      data: {
        code: 'G1',
        name: 'Senior Engineer',
        perKmRatePaise: 1_200,
        dailyAllowancePaise: 150_000,
        allowActual: true,
        allowRate: true,
      },
    });
    expect(gradeRes.status()).toBe(201);
    gradeG1 = (await gradeRes.json()) as EmployeeGrade;

    const empRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-G1',
        name: 'Vikram Deshmukh',
        type: 'employee',
        gradeId: gradeG1.id,
      },
    });
    expect(empRes.status()).toBe(201);
    employeeG1 = (await empRes.json()) as Party;

    for (const docType of ['claim', 'expense'] as const) {
      const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/${docType}`, {
        data: {
          steps: [
            {
              name: 'Policy review approval',
              approverRole: 'approver',
              minAmountPaise: null,
              maxAmountPaise: null,
              projectId: null,
            },
          ],
        },
      });
      expect(wfRes.ok()).toBe(true);
    }
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('claim missing required receipt cannot be submitted; over-limit claim with receipt submits and shows policy flag to approver', async ({
    appPage,
  }) => {
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const day1 = `${yearMonth}-08`;
    const day2 = `${yearMonth}-09`;

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Expense policies');

    // 1. Configure Grade G1 Accommodation rule: ₹3,000 limit, receipt required from ₹500.
    await appPage.getByRole('button', { name: 'New policy rule' }).click();
    const ruleDialog1 = appPage.getByRole('dialog', { name: 'New policy rule' });
    await ruleDialog1.getByRole('combobox', { name: /^Policy scope/ }).click();
    await appPage.getByRole('option', { name: 'TA/DA claim line', exact: true }).click();
    await ruleDialog1.getByRole('combobox', { name: /^Expense line type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await ruleDialog1.getByRole('combobox', { name: /^Employee grade/ }).click();
    await appPage.getByRole('option', { name: 'G1 · Senior Engineer', exact: true }).click();
    await ruleDialog1.getByLabel('Spending limit (₹)').fill('3000');
    await ruleDialog1.getByRole('checkbox', { name: 'Require receipt' }).check();
    await ruleDialog1.getByLabel('Receipt required from (₹)').fill('500');
    await ruleDialog1.getByRole('button', { name: 'Create rule' }).click();
    await expect(ruleDialog1).toHaveCount(0);

    const policiesGrid = appPage.getByRole('grid', { name: 'Expense policies' });
    const accommRow = policiesGrid.getByRole('row', { name: /Accommodation/ });
    await expect(accommRow).toContainText('G1 · Senior Engineer');
    await expect(accommRow).toContainText(formatPaise(300_000));
    await expect(accommRow).toContainText(`Required from ${formatPaise(50_000)}`);

    // 2. Configure All-grades Taxi rule: ₹1,000 limit, receipt required from ₹500.
    await appPage.getByRole('button', { name: 'New policy rule' }).click();
    const ruleDialog2 = appPage.getByRole('dialog', { name: 'New policy rule' });
    await ruleDialog2.getByRole('combobox', { name: /^Expense line type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await ruleDialog2.getByLabel('Spending limit (₹)').fill('1000');
    await ruleDialog2.getByRole('checkbox', { name: 'Require receipt' }).check();
    await ruleDialog2.getByLabel('Receipt required from (₹)').fill('500');
    await ruleDialog2.getByRole('button', { name: 'Create rule' }).click();
    await expect(ruleDialog2).toHaveCount(0);

    const taxiRow = policiesGrid.getByRole('row', { name: /Taxi/ });
    await expect(taxiRow).toContainText('All grades');
    await expect(taxiRow).toContainText(formatPaise(100_000));
    await expect(taxiRow).toContainText(`Required from ${formatPaise(50_000)}`);

    // 3. Configure Office expense category rule for Supplies: ₹5,000 limit, receipt always required.
    await appPage.getByRole('button', { name: 'New policy rule' }).click();
    const ruleDialog3 = appPage.getByRole('dialog', { name: 'New policy rule' });
    await ruleDialog3.getByRole('combobox', { name: /^Policy scope/ }).click();
    await appPage.getByRole('option', { name: 'Office expense category', exact: true }).click();
    await ruleDialog3.getByRole('combobox', { name: /^Expense category/ }).click();
    await appPage.getByRole('option', { name: 'Supplies', exact: true }).click();
    await ruleDialog3.getByLabel('Spending limit (₹)').fill('5000');
    await ruleDialog3.getByRole('checkbox', { name: 'Require receipt' }).check();
    await ruleDialog3.getByLabel('Receipt required from (₹)').fill('0');
    await ruleDialog3.getByRole('button', { name: 'Create rule' }).click();
    await expect(ruleDialog3).toHaveCount(0);

    const suppliesRow = policiesGrid.getByRole('row', { name: /Supplies/ });
    await expect(suppliesRow).toContainText('Office expense category');
    await expect(suppliesRow).toContainText(formatPaise(500_000));
    await expect(suppliesRow).toContainText('Always required');

    // Verify audit history dialog on Accommodation policy rule.
    await appPage.getByRole('button', { name: 'History for Accommodation' }).click();
    const historyDialog = appPage.getByRole('dialog', { name: 'History — Accommodation' });
    await expect(historyDialog).toContainText('Created');
    await historyDialog.getByRole('button', { name: 'Close' }).click();
    await expect(historyDialog).toHaveCount(0);

    // 4. Create a TA/DA claim for G1 employee with:
    //    - Line 1: Accommodation ₹4,500 (over ₹3,000 G1 cap AND missing mandatory receipt >= ₹500)
    //    - Line 2: Taxi ₹300 (under ₹1,000 cap AND below ₹500 receipt threshold -> no policy violation)
    await appPage.getByRole('button', { name: 'TA/DA claims' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'TA/DA claims' })).toBeVisible();
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage
      .getByRole('option', { name: `${employeeG1.code} · ${employeeG1.name}` })
      .click();

    await fillDate(appPage, appPage, /^From date/, day1);
    await fillDate(appPage, appPage, /^To date/, day2);
    await appPage.getByLabel(/^Origin/).fill('Pune');
    await appPage.getByLabel(/^Destination/).fill('Nagpur');
    await appPage.getByLabel(/^Purpose/).fill('Bridge pier foundation audit');

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, day1);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Hotel Orange City 1 night');
    await line1.getByLabel(/^Amount \(₹\)/).fill('4500');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();

    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(line2, appPage, /^Expense date/, day2);
    await line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line2.getByLabel(/^Description/).fill('Station transfer');
    await line2.getByLabel(/^Amount \(₹\)/).fill('300');
    await line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    const overLimitMsg = `Line 1: Accommodation ${formatPaise(450_000)} exceeds Grade G1 limit of ${formatPaise(300_000)}`;
    const receiptReqMsg = `Line 1: Receipt required for Grade G1 Accommodation expenses of ${formatPaise(50_000)} or more (${formatPaise(450_000)} claimed)`;

    // Live policy evaluation on the draft form flags Line 1 for both over-limit and missing receipt, while Line 2 is clean.
    const livePolicyAlert = appPage.getByLabel('Policy flags', { exact: true });
    await expect(livePolicyAlert).toContainText(overLimitMsg);
    await expect(livePolicyAlert).toContainText(receiptReqMsg);
    await expect(livePolicyAlert).not.toContainText('Line 2');

    await appPage.getByRole('button', { name: 'Save claim' }).click();

    const claimHeading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(claimHeading).toBeVisible();
    const claimNumber = (await claimHeading.textContent())!.replace('TA/DA claim ', '').trim();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Draft');

    // Verify detail page shows both policy flags on Line 1 and none on Line 2.
    const detailPolicyAlert = appPage.getByLabel('Policy flags', { exact: true });
    await expect(detailPolicyAlert).toContainText(overLimitMsg);
    await expect(detailPolicyAlert).toContainText(receiptReqMsg);

    const linesTable = appPage.getByRole('table', { name: 'Claim expense lines' });
    const savedLine1Row = linesTable.getByRole('row', { name: /Hotel Orange City 1 night/ });
    const savedLine2Row = linesTable.getByRole('row', { name: /Station transfer/ });
    await expect(savedLine1Row).toContainText('Over policy limit');
    await expect(savedLine1Row).toContainText('Receipt required');
    await expect(savedLine2Row).not.toContainText('Over policy limit');
    await expect(savedLine2Row).not.toContainText('Receipt required');

    // 5. Attempting to submit the claim missing a required receipt is blocked (HTTP 400 POLICY_VIOLATION).
    const blockedSubmitPromise = appPage.waitForResponse(
      (res) => res.url().includes('/claims/') && res.url().endsWith('/submit'),
    );
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    const blockedSubmitRes = await blockedSubmitPromise;
    expect(blockedSubmitRes.status()).toBe(400);
    const blockedBody = (await blockedSubmitRes.json()) as { code: string; message: string };
    expect(blockedBody.code).toBe('POLICY_VIOLATION');
    expect(blockedBody.message).toContain(receiptReqMsg);

    await expect(appPage.getByRole('alert').filter({ hasText: receiptReqMsg }).first()).toBeVisible();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Draft');

    // 6. Attach hotel receipt to Line 1 -> mandatory receipt block clears, over-limit warning flag remains!
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'hotel-orange-city.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(savedLine1Row).toContainText('Receipt attached');
    await expect(savedLine1Row).not.toContainText('Receipt required');
    await expect(savedLine1Row).toContainText('Over policy limit');
    await expect(detailPolicyAlert).toContainText(overLimitMsg);
    await expect(detailPolicyAlert).not.toContainText(receiptReqMsg);

    // Submitting now succeeds even though Line 1 exceeds the ₹3,000 cap.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Submitted');

    // Verify the Claims list also surfaces the Over policy limit chip.
    await appPage.getByRole('button', { name: 'All TA/DA claims' }).click();
    const claimsGrid = appPage.getByRole('grid', { name: 'TA/DA claims' });
    const claimListRow = claimsGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(claimListRow).toContainText('Over policy limit');

    // 7. Sign in as Approver -> verify policy flag is shown both in Approvals inbox AND on Claim review panel.
    await signOut(appPage);
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');

    const inboxGrid = appPage.getByRole('grid', { name: 'Approval inbox' });
    const inboxRow = inboxGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(inboxRow).toContainText('Over policy limit');
    await expect(inboxRow).toContainText(overLimitMsg);

    await inboxRow.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `TA/DA claim ${claimNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Policy flags', { exact: true })).toContainText(overLimitMsg);
    await expect(appPage.getByLabel('Approval policy flags', { exact: true })).toContainText(
      overLimitMsg,
    );

    await appPage.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog.getByLabel('Comment').fill('Approved exception for emergency site stay');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await signOut(appPage);
  });

  test('office expense category policy blocks unreceipted submission and flags over-limit expense to approver', async ({
    appPage,
  }) => {
    const pngBuffer = makeReceiptPng();

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Office expenses');

    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Supplies', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: suppliesLedger.name }).click();
    await appPage.getByLabel(/^Description/).fill('Plotter paper rolls and laser toner');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('6200');
    await appPage.getByLabel(/^Vendor or payee/).fill('Vidarbha Stationers');

    const overLimitMsg = `Supplies ${formatPaise(620_000)} exceeds policy limit of ${formatPaise(500_000)}`;
    const receiptReqMsg = `Receipt required for Supplies expenses (${formatPaise(620_000)})`;

    await expect(appPage.getByLabel('Policy flags', { exact: true })).toContainText(overLimitMsg);
    await expect(appPage.getByLabel('Policy flags', { exact: true })).toContainText(receiptReqMsg);

    await appPage.getByRole('button', { name: 'Save expense' }).click();

    const expHeading = appPage.getByRole('heading', {
      level: 1,
      name: /^Office expense EXP-\d+$/,
    });
    await expect(expHeading).toBeVisible();
    const expenseNumber = (await expHeading.textContent())!.replace('Office expense ', '').trim();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');

    // Submitting without receipt is rejected with 400 POLICY_VIOLATION.
    const blockedResPromise = appPage.waitForResponse(
      (res) => res.url().includes('/expenses/') && res.url().endsWith('/submit'),
    );
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    const blockedRes = await blockedResPromise;
    expect(blockedRes.status()).toBe(400);
    await expect(appPage.getByRole('alert').filter({ hasText: receiptReqMsg }).first()).toBeVisible();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');

    // Upload supporting receipt in Attachments -> mandatory receipt clears, over-limit warning stays.
    await appPage.getByLabel('Document file').setInputFiles({
      name: 'supplies-invoice.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await appPage.getByRole('button', { name: 'Upload document' }).click();
    await expect(appPage.getByText('supplies-invoice.png uploaded.')).toBeVisible();
    await expect(appPage.getByLabel('Policy flags', { exact: true })).toContainText(overLimitMsg);
    await expect(appPage.getByLabel('Policy flags', { exact: true })).not.toContainText(
      receiptReqMsg,
    );

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');

    // Approver sees policy flag in Approvals inbox and on OfficeExpensePage.
    await signOut(appPage);
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');

    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(expenseNumber) });
    await expect(inboxRow).toContainText('Over policy limit');
    await expect(inboxRow).toContainText(overLimitMsg);

    await inboxRow.click();
    await expect(appPage.getByLabel('Policy flags', { exact: true })).toContainText(overLimitMsg);
    await expect(appPage.getByLabel('Approval policy flags', { exact: true })).toContainText(
      overLimitMsg,
    );

    await appPage.getByRole('button', { name: 'Approve' }).click();
    await appPage
      .getByRole('dialog', { name: 'Approve expense' })
      .getByRole('button', { name: 'Approve' })
      .click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Approved');
    await signOut(appPage);
  });
});
