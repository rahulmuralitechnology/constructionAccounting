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

async function openSection(page: Page, company: Company, section: string, heading = section) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: section }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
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
  let approver: TestUser;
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
    approver = createUser('claim-status-approver');
    grantCompany(approver.email, company.code, 'approver');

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

    const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/claim`, {
      data: {
        steps: [
          {
            name: 'Finance claim review',
            approverRole: 'approver',
            minAmountPaise: null,
            maxAmountPaise: null,
            projectId: null,
          },
        ],
      },
    });
    expect(wfRes.ok()).toBe(true);
  });

  test.afterEach(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('claim moves through draft, submitted, returned for correction (edited and resubmitted), approved, posted, and settled', async ({
    appPage,
  }) => {
    test.setTimeout(60_000);
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const day1 = `${yearMonth}-04`;
    const day2 = `${yearMonth}-05`;
    const settlementDay = `${yearMonth}-08`;

    // 1. Draft: create claim and verify Draft status + status filter on ClaimsPage.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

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

    const heading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(heading).toBeVisible();
    const claimNumber = (await heading.textContent())!.replace('TA/DA claim ', '').trim();

    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Draft');
    await expect(appPage.getByRole('region', { name: 'Claim lifecycle' })).toContainText('Draft');
    await expect(appPage.getByRole('button', { name: 'Edit claim' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Post claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toHaveCount(0);

    // Verify Draft filter on ClaimsPage.
    await appPage.getByRole('button', { name: 'All TA/DA claims' }).click();
    const claimsGrid = appPage.getByRole('grid', { name: 'TA/DA claims' });
    await chooseSelectOption(appPage, 'Filter by status', 'Draft');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toContainText(
      'Draft',
    );
    await chooseSelectOption(appPage, 'Filter by status', 'Submitted');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toHaveCount(0);
    await chooseSelectOption(appPage, 'Filter by status', 'All statuses');
    await claimsGrid.getByRole('row', { name: new RegExp(claimNumber) }).click();
    await expect(heading).toBeVisible();

    // 2. Submitted: submit for approval; verify awaiting-approval claim is not editable or postable.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');
    await expect(appPage.getByRole('button', { name: 'Edit claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Post claim' })).toHaveCount(0);

    await appPage.getByRole('button', { name: 'All TA/DA claims' }).click();
    await chooseSelectOption(appPage, 'Filter by status', 'Submitted');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toContainText(
      'Submitted',
    );
    await signOut(appPage);

    // 3. Returned for correction: approver returns claim with comment from Approvals inbox.
    const returnComment = 'Attach hotel tax breakdown and correct taxi fare';
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const firstInboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(claimNumber) });
    await expect(firstInboxRow).toContainText(formatPaise(435_000));
    await firstInboxRow.click();

    await expect(heading).toBeVisible();
    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Return for correction' }).click();
    const returnDialog = appPage.getByRole('dialog', { name: 'Return claim for correction' });
    await returnDialog.getByLabel('Comment').fill(returnComment);
    await returnDialog.getByRole('button', { name: 'Return' }).click();
    await expect(returnDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText(
      'Returned for correction',
    );
    await signOut(appPage);

    // 4. Edit & resubmit returned claim -> transitions back to Submitted.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await chooseSelectOption(appPage, 'Filter by status', 'Returned for correction');
    const returnedGridRow = claimsGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(returnedGridRow).toContainText('Returned for correction');
    await returnedGridRow.click();

    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText(
      'Returned for correction',
    );
    await expect(appPage.getByRole('region', { name: 'Claim lifecycle' })).toContainText(
      'Returned for correction',
    );
    await expect(appPage.getByLabel('Returned for correction')).toContainText(returnComment);
    await expect(appPage.getByRole('button', { name: 'Edit claim' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Resubmit for approval' })).toBeVisible();

    await appPage.getByRole('button', { name: 'Edit claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Edit TA/DA claim ${claimNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText(
      'Returned for correction',
    );
    await expect(appPage.getByLabel('Returned for correction')).toContainText(returnComment);

    const editLine1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await editLine1.getByLabel(/^Description/).fill('Airport to site shared taxi (corrected)');
    await editLine1.getByLabel(/^Amount \(₹\)/).fill('800');
    const editLine2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await editLine2.getByLabel(/^Description/).fill('Hotel Orange City 1 night (GST verified)');

    // Updated total: ₹800.00 + ₹3,400.00 = ₹4,200.00 (420,000 paise).
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(420_000));
    await appPage.getByRole('button', { name: 'Save changes' }).click();

    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText(
      'Returned for correction',
    );
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(420_000));

    await appPage.getByRole('button', { name: 'Resubmit for approval' }).click();
    await expect(appPage.getByText('Resubmitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');
    await expect(appPage.getByLabel('Returned for correction')).toHaveCount(0);
    await signOut(appPage);

    // 5. Approved: approver approves the resubmitted claim.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const resubmittedInboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(claimNumber) });
    await expect(resubmittedInboxRow).toContainText(formatPaise(420_000));
    await resubmittedInboxRow.click();

    await expect(heading).toBeVisible();
    await appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('button', { name: 'Approve' })
      .click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog.getByLabel('Comment').fill('Corrected taxi fare and hotel bill verified.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Approved');
    await signOut(appPage);

    // 6. Posted: accountant posts approved claim to Employee Reimbursements Payable (liability).
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await chooseSelectOption(appPage, 'Filter by status', 'Approved');
    const approvedGridRow = claimsGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(approvedGridRow).toContainText('Approved');
    await approvedGridRow.click();

    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Approved');
    await expect(appPage.getByRole('button', { name: 'Post claim' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Post claim' }).click();
    const postDialog = appPage.getByRole('dialog', {
      name: `Post TA/DA claim ${claimNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${payableLedger.name} (Liability)` }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Posted');
    await expect(appPage.getByLabel('Voucher', { exact: true })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toBeVisible();

    // Verify expense ledgers and employee payable after posting.
    await openLedger(appPage, company, travelLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(80_000)} Dr`);

    await openLedger(appPage, company, lodgingLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(340_000)} Dr`);

    await openLedger(appPage, company, payableLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(420_000)} Cr`);

    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: new RegExp(employee.name) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: employee.name })).toBeVisible();
    await expect(appPage.getByLabel('Payable to party')).toHaveText(formatPaise(420_000));

    // 7. Settled: accountant settles the posted claim from HDFC bank ledger.
    await openSection(appPage, company, 'TA/DA claims');
    await chooseSelectOption(appPage, 'Filter by status', 'Posted');
    const postedGridRow = claimsGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(postedGridRow).toContainText('Posted');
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
    await appPage.getByRole('button', { name: 'All TA/DA claims' }).click();
    await chooseSelectOption(appPage, 'Filter by status', 'Settled');
    await expect(claimsGrid.getByRole('row', { name: new RegExp(claimNumber) })).toContainText(
      'Settled',
    );

    // Verify employee payable drops back to ₹0.00 and bank ledger reflects reimbursement.
    await openLedger(appPage, company, payableLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatBalance(0, formatPaise));

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(420_000)} Cr`);

    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: new RegExp(employee.name) })
      .click();
    await expect(appPage.getByLabel('Payable to party')).toHaveText(formatPaise(0));
  });

  test('rejected claim cannot be posted, edited, resubmitted, or settled', async ({ appPage }) => {
    const pngBuffer = makeReceiptPng();
    const travelDay = `${todayInIndia().slice(0, 7)}-09`;
    const rejectionReason = 'Personal weekend trip is not eligible for company reimbursement.';

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();

    await fillDate(appPage, appPage, /^From date/, travelDay);
    await fillDate(appPage, appPage, /^To date/, travelDay);
    await appPage.getByLabel(/^Origin/).fill('Pune');
    await appPage.getByLabel(/^Destination/).fill('Lonavala');
    await appPage.getByLabel(/^Purpose/).fill('Unauthorised weekend cab fare');

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, travelDay);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Weekend cab hire');
    await line1.getByLabel(/^Amount \(₹\)/).fill('1500');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'weekend-cab.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    const heading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(heading).toBeVisible();
    const claimNumber = (await heading.textContent())!.replace('TA/DA claim ', '').trim();

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');
    await signOut(appPage);

    // Approver rejects the claim from Approvals inbox.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    await appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(claimNumber) })
      .click();
    await expect(heading).toBeVisible();

    await appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('button', { name: 'Reject' })
      .click();
    const rejectDialog = appPage.getByRole('dialog', { name: 'Reject claim' });
    await rejectDialog.getByLabel('Comment').fill(rejectionReason);
    await rejectDialog.getByRole('button', { name: 'Reject' }).click();
    await expect(rejectDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Rejected');
    await signOut(appPage);

    // Accountant opens the rejected claim: UI displays rejection reason and blocks all actions.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await chooseSelectOption(appPage, 'Filter by status', 'Rejected');
    const claimsGrid = appPage.getByRole('grid', { name: 'TA/DA claims' });
    const rejectedRow = claimsGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(rejectedRow).toContainText('Rejected');
    await rejectedRow.click();

    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Rejected');
    await expect(appPage.getByRole('region', { name: 'Claim lifecycle' })).toContainText(
      'Rejected',
    );
    await expect(appPage.getByLabel('Claim rejected')).toContainText(rejectionReason);

    await expect(appPage.getByRole('button', { name: 'Post claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Edit claim' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Resubmit for approval' })).toHaveCount(0);

    // Server also enforces 409 on post, edit, submit, and settle for a rejected claim.
    const listRes = await accountantApi.get(`/api/c/${company.id}/claims?status=rejected`);
    expect(listRes.ok()).toBe(true);
    const rejectedList = (await listRes.json()) as ExpenseClaimSummary[];
    const rejectedSummary = rejectedList.find((item) => item.claimNumber === claimNumber);
    expect(rejectedSummary).toBeDefined();
    const claimId = rejectedSummary!.id;

    // Direct navigation to /edit redirects back to the read-only claim page.
    await appPage.goto(`/c/${company.id}/claims/${claimId}/edit`);
    await expect(heading).toBeVisible();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Edit TA/DA claim ${claimNumber}` }),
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
        purpose: 'Attempted edit after rejection',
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

    const submitRes = await accountantApi.post(`/api/c/${company.id}/claims/${claimId}/submit`);
    expect(submitRes.status()).toBe(409);

    const settleRes = await accountantApi.post(`/api/c/${company.id}/claims/${claimId}/settle`, {
      data: {
        settlementDate: travelDay,
        settledFromLedgerId: bankLedger.id,
        mode: 'bank_transfer',
      },
    });
    expect(settleRes.status()).toBe(409);
  });
});
