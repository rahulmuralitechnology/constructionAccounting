import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatBalance,
  formatPaise,
  todayInIndia,
  type Company,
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

async function openParty(page: Page, company: Company, party: Party) {
  await openSection(page, company, 'Parties');
  await page
    .getByRole('grid', { name: 'Parties' })
    .getByRole('row', { name: new RegExp(`^${party.code}\\s+${party.name}`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: party.name })).toBeVisible();
}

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

test.describe('F4.09 — Employee reimbursements', () => {
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let accountant: TestUser;
  let approver: TestUser;
  let company: Company;
  let travelLedger: Ledger;
  let lodgingLedger: Ledger;
  let payableLedger: Ledger;
  let bankLedger: Ledger;
  let employee1: Party;
  let employee2: Party;

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
        extraHTTPHeaders: { origin: DEPLOY_URL },
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };

    const owner = createUser('reimb-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Employee reimbursements');

    accountant = createUser('reimb-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('reimb-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    travelLedger = await createLedger('Travel and Conveyance', 'expense');
    lodgingLedger = await createLedger('Lodging and Boarding', 'expense');
    payableLedger = await createLedger('Employee Reimbursements Payable', 'liability');
    bankLedger = await createLedger('HDFC Reimbursement Account', 'asset');

    const emp1Res = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-R01',
        name: 'Priya Nair',
        type: 'employee',
      },
    });
    expect(emp1Res.status()).toBe(201);
    employee1 = (await emp1Res.json()) as Party;

    const emp2Res = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-R02',
        name: 'Arjun Deshmukh',
        type: 'employee',
      },
    });
    expect(emp2Res.status()).toBe(201);
    employee2 = (await emp2Res.json()) as Party;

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

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('approved out-of-pocket claim appears as payable to employee; paying it links payment to claim and marks claim settled', async ({
    appPage,
  }) => {
    test.setTimeout(90_000);
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const day1 = `${yearMonth}-03`;
    const day2 = `${yearMonth}-04`;
    const paymentDay = `${yearMonth}-08`;

    // 1. Create an out-of-pocket TA/DA claim (₹1,800 + ₹4,600 = ₹6,400.00) in Draft.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee1.code} · ${employee1.name}` }).click();
    await fillDate(appPage, appPage, /^From date/, day1);
    await fillDate(appPage, appPage, /^To date/, day2);
    await appPage.getByLabel(/^Origin/).fill('Bengaluru');
    await appPage.getByLabel(/^Destination/).fill('Hyderabad');
    await appPage.getByLabel(/^Purpose/).fill('Metro viaduct bearing inspection');

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, day1);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Airport and depot cab transfers');
    await line1.getByLabel(/^Amount \(₹\)/).fill('1800');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'cab-receipt.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(line2, appPage, /^Expense date/, day2);
    await line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await line2.getByLabel(/^Description/).fill('Hotel Deccan Residency 2 nights');
    await line2.getByLabel(/^Amount \(₹\)/).fill('4600');
    await line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 2').setInputFiles({
      name: 'hotel-receipt.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(640_000));
    await appPage.getByRole('button', { name: 'Save claim' }).click();

    const claimHeading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(claimHeading).toBeVisible();
    const claimNumber = (await claimHeading.textContent())!.replace('TA/DA claim ', '').trim();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Draft');

    // While Draft, claim is NOT payable in Employee reimbursements.
    await openSection(appPage, company, 'Employee reimbursements');
    await expect(appPage.getByLabel('Total payable to employees')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Paid reimbursements')).toHaveText(formatPaise(0));
    await expect(
      appPage.getByRole('grid', { name: 'Payable claims' }).getByRole('row', {
        name: new RegExp(claimNumber),
      }),
    ).toHaveCount(0);

    // Submit claim for approval; while Submitted (unapproved), still NOT payable.
    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: new RegExp(claimNumber) })
      .click();
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');

    await openSection(appPage, company, 'Employee reimbursements');
    await expect(appPage.getByLabel('Total payable to employees')).toHaveText(formatPaise(0));
    await signOut(appPage);

    // 2. Approver approves the claim.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    await appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(claimNumber) })
      .click();
    await appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('button', { name: 'Approve' })
      .click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog.getByLabel('Comment').fill('Out-of-pocket travel bills approved.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Approved');
    await signOut(appPage);

    // 3. Approved out-of-pocket claim immediately appears as payable in Employee reimbursements!
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Employee reimbursements');
    await expect(appPage.getByLabel('Total payable to employees')).toHaveText(formatPaise(640_000));
    const payableGrid = appPage.getByRole('grid', { name: 'Payable claims' });
    const approvedPayableRow = payableGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(approvedPayableRow).toContainText(employee1.name);
    await expect(approvedPayableRow).toContainText('Approved');
    await expect(approvedPayableRow).toContainText(formatPaise(640_000));

    // Post the approved claim to Employee Reimbursements Payable (liability) and verify Party Ledger payable.
    await approvedPayableRow.getByRole('link', { name: claimNumber }).click();
    await expect(claimHeading).toBeVisible();
    await appPage.getByRole('button', { name: 'Post claim' }).click();
    const postDialog = appPage.getByRole('dialog', {
      name: `Post TA/DA claim ${claimNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${payableLedger.name} (Liability)` }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Posted');

    // Employee Party page shows ₹6,400.00 in both Payable to party and Employee payable reimbursements.
    await openParty(appPage, company, employee1);
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Payable to party'),
    ).toHaveText(formatPaise(640_000));
    await expect(appPage.getByLabel('Employee payable reimbursements')).toHaveText(
      formatPaise(640_000),
    );

    // 4. Pay the reimbursement from Employee reimbursements register.
    await openSection(appPage, company, 'Employee reimbursements');
    await expect(appPage.getByLabel('Total payable to employees')).toHaveText(formatPaise(640_000));
    const postedPayableRow = payableGrid.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(postedPayableRow).toContainText('Posted');
    await postedPayableRow.getByRole('button', { name: `Pay ${claimNumber}` }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Pay employee reimbursement' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Total reimbursement amount')).toHaveText(formatPaise(640_000));

    await fillDate(appPage, appPage, /^Payment date/, paymentDay);
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer', exact: true }).click();
    await appPage.getByLabel(/^UTR \/ reference number/).fill('UTR640011');
    await appPage.getByRole('combobox', { name: /^Paid from ledger/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await appPage.getByLabel(/^Narration/).fill('NEFT reimbursement for Hyderabad viaduct visit');
    await appPage.getByRole('button', { name: 'Pay reimbursement' }).click();

    // 5. Verify Reimbursement RMB-00001 detail view &双向 links.
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Reimbursement RMB-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Reimbursement status')).toHaveText('Paid');
    await expect(appPage.getByLabel('Amount paid')).toHaveText(formatPaise(640_000));
    await expect(appPage.getByLabel('Claims settled')).toHaveText('1 claim');
    await expect(appPage.getByLabel('Paid from')).toHaveText(bankLedger.name);
    await expect(appPage.getByLabel('Voucher').getByRole('link', { name: /^PV\// })).toBeVisible();

    const settledTable = appPage.getByRole('table', { name: 'Settled claims table' });
    const settledClaimRow = settledTable.getByRole('row', { name: new RegExp(claimNumber) });
    await expect(settledClaimRow).toContainText(formatPaise(640_000));

    // Click claim link on ReimbursementPage -> ClaimPage shows Settled & link back to RMB-00001!
    await settledClaimRow.getByRole('link', { name: claimNumber }).click();
    await expect(claimHeading).toBeVisible();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Settled');
    await expect(appPage.getByRole('button', { name: 'Pay reimbursement' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Settle claim' })).toHaveCount(0);
    const reimbLink = appPage.getByLabel('Reimbursement payment');
    await expect(reimbLink).toHaveText('RMB-00001');
    await reimbLink.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Reimbursement RMB-00001' }),
    ).toBeVisible();

    // 6. Verify Employee reimbursements register, Party Ledger, and GL balances after payment.
    await appPage.getByRole('button', { name: 'All employee reimbursements' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Employee reimbursements' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Total payable to employees')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Paid reimbursements')).toHaveText(formatPaise(640_000));
    await expect(
      appPage.getByRole('grid', { name: 'Payable claims' }).getByRole('row', {
        name: new RegExp(claimNumber),
      }),
    ).toHaveCount(0);

    await appPage.getByRole('tab', { name: /^Reimbursement payments/ }).click();
    const paymentsGrid = appPage.getByRole('grid', { name: 'Reimbursement payments' });
    const rmbRow = paymentsGrid.getByRole('row', { name: /RMB-00001/ });
    await expect(rmbRow).toContainText(claimNumber);
    await expect(rmbRow).toContainText(formatPaise(640_000));

    await openParty(appPage, company, employee1);
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Payable to party'),
    ).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Employee payable reimbursements')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Employee paid reimbursements')).toHaveText(
      formatPaise(640_000),
    );
    await expect(
      appPage
        .getByRole('region', { name: 'Employee reimbursements' })
        .getByRole('row', { name: /RMB-00001/ }),
    ).toContainText(formatPaise(640_000));

    await openLedger(appPage, company, payableLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(0, formatPaise),
    );
    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(-640_000, formatPaise),
    );

    await signOut(appPage);
  });

  test('paying two approved out-of-pocket claims of an employee in a single reimbursement settles and links both claims', async ({
    appPage,
  }) => {
    test.setTimeout(90_000);
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const trip1Day = `${yearMonth}-05`;
    const trip2Day = `${yearMonth}-07`;
    const batchPayDay = `${yearMonth}-10`;

    const createAndSubmitClaim = async (params: {
      date: string;
      destination: string;
      purpose: string;
      lineType: 'Taxi' | 'Accommodation';
      description: string;
      amountRupees: string;
      ledgerName: string;
    }) => {
      await openSection(appPage, company, 'TA/DA claims');
      await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
      await appPage.getByRole('combobox', { name: /^Employee/ }).click();
      await appPage.getByRole('option', { name: `${employee2.code} · ${employee2.name}` }).click();
      await fillDate(appPage, appPage, /^From date/, params.date);
      await fillDate(appPage, appPage, /^To date/, params.date);
      await appPage.getByLabel(/^Origin/).fill('Pune');
      await appPage.getByLabel(/^Destination/).fill(params.destination);
      await appPage.getByLabel(/^Purpose/).fill(params.purpose);

      const line = appPage.getByRole('region', { name: 'Expense line 1' });
      await fillDate(line, appPage, /^Expense date/, params.date);
      await line.getByRole('combobox', { name: /^Expense type/ }).click();
      await appPage.getByRole('option', { name: params.lineType, exact: true }).click();
      await line.getByLabel(/^Description/).fill(params.description);
      await line.getByLabel(/^Amount \(₹\)/).fill(params.amountRupees);
      await line.getByRole('combobox', { name: /^Expense ledger/ }).click();
      await appPage.getByRole('option', { name: params.ledgerName }).click();
      await appPage.getByLabel('Receipt file for line 1').setInputFiles({
        name: 'receipt.png',
        mimeType: 'image/png',
        buffer: pngBuffer,
      });

      await appPage.getByRole('button', { name: 'Save claim' }).click();
      const heading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
      await expect(heading).toBeVisible();
      const claimNo = (await heading.textContent())!.replace('TA/DA claim ', '').trim();
      await appPage.getByRole('button', { name: 'Submit for approval' }).click();
      await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');
      return claimNo;
    };

    await signIn(appPage, accountant);
    const claimA = await createAndSubmitClaim({
      date: trip1Day,
      destination: 'Satara',
      purpose: 'Satara quarry aggregate testing',
      lineType: 'Taxi',
      description: 'Highway cab & toll receipts',
      amountRupees: '2100',
      ledgerName: travelLedger.name,
    });
    const claimB = await createAndSubmitClaim({
      date: trip2Day,
      destination: 'Kolhapur',
      purpose: 'Kolhapur canal lining audit',
      lineType: 'Accommodation',
      description: 'Site guest house & lodging',
      amountRupees: '3500',
      ledgerName: lodgingLedger.name,
    });
    await signOut(appPage);

    // Approver approves both claims.
    await signIn(appPage, approver);
    for (const claimNo of [claimA, claimB]) {
      await openSection(appPage, company, 'Approvals');
      await appPage
        .getByRole('grid', { name: 'Approval inbox' })
        .getByRole('row', { name: new RegExp(claimNo) })
        .click();
      await appPage
        .getByRole('region', { name: 'Approval' })
        .getByRole('button', { name: 'Approve' })
        .click();
      const dialog = appPage.getByRole('dialog', { name: 'Approve claim' });
      await dialog.getByRole('button', { name: 'Approve' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Approved');
    }
    await signOut(appPage);

    // Accountant pays both approved claims in a single reimbursement (₹2,100 + ₹3,500 = ₹5,600.00).
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Employee reimbursements');
    await appPage.getByRole('combobox', { name: 'Filter by employee' }).click();
    await appPage
      .getByRole('option', { name: `${employee2.code} · ${employee2.name}`, exact: true })
      .click();
    await expect(appPage.getByLabel('Total payable to employees')).toHaveText(formatPaise(560_000));

    await appPage.getByRole('button', { name: 'Pay reimbursement' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Pay employee reimbursement' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }).click();
    await appPage.getByRole('option', { name: `${employee2.code} · ${employee2.name}` }).click();

    await expect(appPage.getByLabel('Total reimbursement amount')).toHaveText(formatPaise(560_000));
    await fillDate(appPage, appPage, /^Payment date/, batchPayDay);
    await appPage.getByLabel(/^UTR \/ reference number/).fill('UTR560022');
    await appPage.getByRole('combobox', { name: /^Paid from ledger/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await appPage.getByRole('button', { name: 'Pay reimbursement' }).click();

    const rmbHeading = appPage.getByRole('heading', { level: 1, name: /^Reimbursement RMB-\d+$/ });
    await expect(rmbHeading).toBeVisible();
    const rmbNumber = (await rmbHeading.textContent())!.replace('Reimbursement ', '').trim();
    await expect(appPage.getByLabel('Amount paid')).toHaveText(formatPaise(560_000));
    await expect(appPage.getByLabel('Claims settled')).toHaveText('2 claims');

    const settledTable = appPage.getByRole('table', { name: 'Settled claims table' });
    await expect(settledTable.getByRole('link', { name: claimA })).toBeVisible();
    await expect(settledTable.getByRole('link', { name: claimB })).toBeVisible();

    // Both claims are marked Settled and linked to rmbNumber.
    await settledTable.getByRole('link', { name: claimA }).click();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Settled');
    await expect(appPage.getByLabel('Reimbursement payment')).toHaveText(rmbNumber);

    await appPage.getByLabel('Reimbursement payment').click();
    await settledTable.getByRole('link', { name: claimB }).click();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Settled');
    await expect(appPage.getByLabel('Reimbursement payment')).toHaveText(rmbNumber);

    await openParty(appPage, company, employee2);
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Payable to party'),
    ).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Employee payable reimbursements')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Employee paid reimbursements')).toHaveText(
      formatPaise(560_000),
    );
  });
});
