import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatBalance,
  formatPaise,
  todayInIndia,
  type Company,
  type ExpenseClaimSummary,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanySection, signInUi } from '../support/ui';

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
      const offset = 1 + x * 3;
      row[offset] = 35;
      row[offset + 1] = 105;
      row[offset + 2] = 85;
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

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompanySection(page, company, 'All Accounts');
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function chooseSelectOption(page: Page, label: RegExp | string, optionName: RegExp | string) {
  await page.getByRole('combobox', { name: label }).click();
  await page
    .getByRole('option', {
      name: optionName,
      ...(typeof optionName === 'string' ? { exact: true } : {}),
    })
    .click();
}

/** Fill a MUI X v8 DatePicker cleanly across segmented spinbutton or textbox modes. */
async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  const ddmmyyyy = `${day}${month}${year}`;
  const group = scope.getByRole('group', { name: label });
  if ((await group.count()) > 0) {
    await group.getByRole('spinbutton', { name: 'Day' }).click();
    await page.keyboard.type(ddmmyyyy);
    return;
  }
  const input = scope.getByLabel(label);
  await input.click();
  await input.fill(`${day}/${month}/${year}`);
}

test.describe('F4.06 — Claim status tracking', () => {
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let accountant: TestUser;
  let company: Company;
  let travelLedger: Ledger;
  let lodgingLedger: Ledger;
  let payableLedger: Ledger;
  let bankLedger: Ledger;
  let employee: Party;

  test.beforeEach(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        extraHTTPHeaders: { origin: DEPLOY_URL },
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };

    const owner = createUser('claim-status-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'TADA lifecycle');

    accountant = createUser('claim-status-accountant');
    grantCompany(accountant.email, company.code, 'accountant');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    travelLedger = await createLedger('Travel and conveyance', 'expense');
    lodgingLedger = await createLedger('Lodging and boarding', 'expense');
    payableLedger = await createLedger('Employee reimbursements payable', 'liability');
    bankLedger = await createLedger('HDFC reimbursement account', 'asset');

    const empRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-01',
        name: 'Rajesh Kumar',
        type: 'employee',
      },
    });
    expect(empRes.status()).toBe(201);
    employee = (await empRes.json()) as Party;
  });

  test.afterEach(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('claim moves through draft, edit, posted (confirmed), and settled', async ({ appPage }) => {
    test.setTimeout(60_000);
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const day1 = `${yearMonth}-04`;
    const day2 = `${yearMonth}-05`;
    const settlementDay = `${yearMonth}-08`;

    // 1. Draft: create claim and verify Draft status + status filter on ClaimsPage.
    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Travel & Site Claims');
    await appPage.getByRole('button', { name: 'New travel claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New Travel & Site Claim' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();

    await fillDate(appPage, appPage, /^From date/, day1);
    await fillDate(appPage, appPage, /^To date/, day2);
    await appPage.getByLabel(/^Origin/).fill('Mumbai');
    await appPage.getByLabel(/^Destination/).fill('Nagpur');
    await appPage.getByLabel(/^Purpose/).fill('Substation foundation inspection');

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, day1);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Airport to site taxi');
    await line1.getByLabel(/^Amount \(₹\)/).fill('950');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'taxi-slip.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(line2, appPage, /^Expense date/, day2);
    await line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await line2.getByLabel(/^Description/).fill('Hotel Orange City 1 night');
    await line2.getByLabel(/^Amount \(₹\)/).fill('3400');
    await line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 2').setInputFiles({
      name: 'hotel-bill.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(435_000));
    await appPage.getByRole('button', { name: 'Save claim' }).click();

    const heading = appPage.getByRole('heading', {
      level: 1,
      name: /^Travel & site claim CLM-\d+$/,
    });
    await expect(heading).toBeVisible();
    const claimNumber = (await heading.textContent())!.replace('Travel & site claim ', '').trim();

    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Draft');
    await expect(appPage.getByRole('region', { name: 'Claim lifecycle' })).toContainText('Draft');
    await expect(appPage.getByRole('button', { name: 'Edit claim' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Post claim' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toHaveCount(0);

    // Verify Draft filter on ClaimsPage.
    await appPage.getByRole('button', { name: 'All travel & site claims' }).click();
    const claimsGrid = appPage.getByRole('grid', { name: 'TA/DA claims' });
    await chooseSelectOption(appPage, 'Filter by status', 'Draft');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toContainText(
      'Draft',
    );
    await chooseSelectOption(appPage, 'Filter by status', 'Posted');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toHaveCount(0);
    await chooseSelectOption(appPage, 'Filter by status', 'All statuses');
    await claimsGrid.getByRole('row', { name: new RegExp(claimNumber) }).click();
    await expect(heading).toBeVisible();

    // 2. Edit draft claim and save changes.
    await appPage.getByRole('button', { name: 'Edit claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Edit Travel & Site Claim ${claimNumber}` }),
    ).toBeVisible();

    const editLine1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await editLine1.getByLabel(/^Description/).fill('Airport to site shared taxi (corrected)');
    await editLine1.getByLabel(/^Amount \(₹\)/).fill('800');
    const editLine2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await editLine2.getByLabel(/^Description/).fill('Hotel Orange City 1 night (GST verified)');

    // Updated total: ₹800.00 + ₹3,400.00 = ₹4,200.00 (420,000 paise).
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(420_000));
    await appPage.getByRole('button', { name: 'Save changes' }).click();

    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Draft');
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(420_000));

    // 3. Posted: post draft claim to Employee Reimbursements Payable (liability).
    await appPage.getByRole('button', { name: 'Post claim' }).click();
    const postDialog = appPage.getByRole('dialog', {
      name: `Post TA/DA claim ${claimNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${payableLedger.name} (Liability)` }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Confirmed');
    await expect(appPage.getByLabel('Voucher', { exact: true })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toBeVisible();

    // Verify expense ledgers and employee payable after posting.
    await openLedger(appPage, company, travelLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(80_000)} Dr`);

    await openLedger(appPage, company, lodgingLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(340_000)} Dr`);

    await openLedger(appPage, company, payableLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(420_000)} Cr`);

    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: new RegExp(employee.name) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: employee.name })).toBeVisible();
    await expect(appPage.getByLabel('Payable to party')).toHaveText(formatPaise(420_000));

    // 7. Settled: accountant settles the posted claim from HDFC bank ledger.
    await openCompanySection(appPage, company, 'Travel & Site Claims');
    await chooseSelectOption(appPage, 'Filter by status', 'Posted');
    const postedGridRow = claimsGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(postedGridRow).toContainText('Confirmed');
    await postedGridRow.click();

    await expect(heading).toBeVisible();
    await appPage.getByRole('button', { name: 'Settle claim' }).click();
    const settleDialog = appPage.getByRole('dialog', {
      name: `Settle TA/DA claim ${claimNumber}`,
    });
    await fillDate(settleDialog, appPage, /^Settlement date/, settlementDay);
    await settleDialog
      .getByRole('combobox', { name: /^Paid from \(cash or bank ledger\)/ })
      .click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await settleDialog.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer', exact: true }).click();
    await settleDialog.getByLabel(/^UTR \/ reference number/).fill('UTR88442211');
    await settleDialog.getByLabel(/^Settlement notes/).fill('NEFT reimbursement paid to employee');
    await settleDialog.getByRole('button', { name: 'Settle' }).click();
    await expect(settleDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Settled');
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Post claim' })).toHaveCount(0);
    await expect(appPage.getByLabel('Settled from ledger', { exact: true })).toHaveText(
      bankLedger.name,
    );
    await expect(appPage.getByLabel('Settlement mode', { exact: true })).toHaveText(
      'Bank transfer',
    );
    await expect(appPage.getByLabel('Settlement reference', { exact: true })).toHaveText(
      'UTR88442211',
    );
    await expect(appPage.getByLabel('Settlement voucher')).toBeVisible();

    // Verify Settled filter on ClaimsPage.
    await appPage.getByRole('button', { name: 'All travel & site claims' }).click();
    await chooseSelectOption(appPage, 'Filter by status', 'Settled');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toContainText(
      'Settled',
    );

    // Verify employee payable drops back to ₹0.00 and bank ledger reflects reimbursement.
    await openLedger(appPage, company, payableLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatBalance(0, formatPaise));

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(420_000)} Cr`);

    await openCompanySection(appPage, company, 'Contacts');
    await appPage
      .getByRole('grid', { name: 'Contacts' })
      .getByRole('row', { name: new RegExp(employee.name) })
      .click();
    await expect(appPage.getByLabel('Payable to party')).toHaveText(formatPaise(0));
  });

  test('draft claim cannot be settled before posting, and posted claim cannot be edited or re-posted', async ({
    appPage,
  }) => {
    const pngBuffer = makeReceiptPng();
    const travelDay = `${todayInIndia().slice(0, 7)}-09`;

    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Travel & Site Claims');
    await appPage.getByRole('button', { name: 'New travel claim' }).click();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();

    await fillDate(appPage, appPage, /^From date/, travelDay);
    await fillDate(appPage, appPage, /^To date/, travelDay);
    await appPage.getByLabel(/^Origin/).fill('Pune');
    await appPage.getByLabel(/^Destination/).fill('Lonavala');
    await appPage.getByLabel(/^Purpose/).fill('Bridge site cab fare');

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, travelDay);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Site cab hire');
    await line1.getByLabel(/^Amount \(₹\)/).fill('1500');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'site-cab.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    const heading = appPage.getByRole('heading', {
      level: 1,
      name: /^Travel & site claim CLM-\d+$/,
    });
    await expect(heading).toBeVisible();
    const claimNumber = (await heading.textContent())!.replace('Travel & site claim ', '').trim();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Draft');

    const draftListRes = await accountantApi.get(`/api/c/${company.id}/claims?status=draft`);
    expect(draftListRes.ok()).toBe(true);
    const draftList = (await draftListRes.json()) as ExpenseClaimSummary[];
    const draftSummary = draftList.find((item) => item.claimNumber === claimNumber);
    expect(draftSummary).toBeDefined();
    const claimId = draftSummary!.id;

    // Draft claim cannot be settled before posting (409).
    const settleDraftRes = await accountantApi.post(
      `/api/c/${company.id}/claims/${claimId}/settle`,
      {
        data: {
          settlementDate: travelDay,
          settledFromLedgerId: bankLedger.id,
          mode: 'bank_transfer',
        },
      },
    );
    expect(settleDraftRes.status()).toBe(409);

    // Post claim directly from cash/bank ledger (immediately settled).
    await appPage.getByRole('button', { name: 'Post claim' }).click();
    const postDialog = appPage.getByRole('dialog', {
      name: `Post TA/DA claim ${claimNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${bankLedger.name} (Asset)` }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Confirmed');

    // Posted claim paid from bank cannot be edited or re-posted.
    await expect(appPage.getByRole('button', { name: 'Post claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Edit claim' })).toHaveCount(0);

    // Direct navigation to /edit redirects back to the read-only claim page.
    await appPage.goto(`/c/${company.id}/claims/${claimId}/edit`);
    await expect(heading).toBeVisible();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Edit Travel & Site Claim ${claimNumber}` }),
    ).toHaveCount(0);

    const postRes = await accountantApi.post(`/api/c/${company.id}/claims/${claimId}/post`, {
      data: { paidFromLedgerId: bankLedger.id },
    });
    expect(postRes.status()).toBe(409);

    const editRes = await accountantApi.put(`/api/c/${company.id}/claims/${claimId}`, {
      data: {
        employeeId: employee.id,
        method: 'actual',
        fromDate: travelDay,
        toDate: travelDay,
        purpose: 'Attempted edit after posting',
        origin: 'Pune',
        destination: 'Lonavala',
        lines: [
          {
            expenseDate: travelDay,
            lineType: 'taxi',
            description: 'Attempted edit',
            amountPaise: 100_000,
            ledgerId: travelLedger.id,
          },
        ],
      },
    });
    expect(editRes.status()).toBe(409);
  });
});
