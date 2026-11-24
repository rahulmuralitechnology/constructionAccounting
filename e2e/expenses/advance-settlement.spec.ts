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

test.describe('F4.08 — Advance settlement (Ex 3)', () => {
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let accountant: TestUser;
  let approver: TestUser;
  let company: Company;
  let cashLedger: Ledger;
  let bankLedger: Ledger;
  let advanceLedger: Ledger;
  let travelLedger: Ledger;
  let lodgingLedger: Ledger;
  let payableLedger: Ledger;
  let employeeReturn: Party;
  let employeePayable: Party;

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

    const owner = createUser('adv-settle-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Advance settlement');

    accountant = createUser('adv-settle-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('adv-settle-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    cashLedger = await createLedger('Site Cash-in-Hand', 'asset');
    bankLedger = await createLedger('HDFC Current Account', 'asset');
    advanceLedger = await createLedger('Employee Advances', 'asset');
    travelLedger = await createLedger('Travel and Conveyance', 'expense');
    lodgingLedger = await createLedger('Lodging and Boarding', 'expense');
    payableLedger = await createLedger('Employee Reimbursements Payable', 'liability');

    const emp1Res = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-EX3A',
        name: 'Suresh Menon',
        type: 'employee',
      },
    });
    expect(emp1Res.status()).toBe(201);
    employeeReturn = (await emp1Res.json()) as Party;

    const emp2Res = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-EX3B',
        name: 'Kavita Joshi',
        type: 'employee',
      },
    });
    expect(emp2Res.status()).toBe(201);
    employeePayable = (await emp2Res.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('Ex 3 — ₹5,000 advance with ₹4,200 expenses shows ₹800 to return; with ₹5,700 shows ₹700 payable', async ({
    appPage,
  }) => {
    test.setTimeout(120_000);
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const advanceDate = `${yearMonth}-02`;
    const travelDay1 = `${yearMonth}-04`;
    const travelDay2 = `${yearMonth}-05`;
    const returnDay = `${yearMonth}-06`;
    const settlementDay = `${yearMonth}-07`;

    // =========================================================================
    // Part A (Ex 3a): ₹5,000 advance + ₹4,200 expenses -> ₹800.00 to return
    // =========================================================================
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Employee advances');
    await appPage.getByRole('button', { name: 'Issue advance' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Issue employee advance' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }).click();
    await appPage
      .getByRole('option', { name: `${employeeReturn.code} · ${employeeReturn.name}` })
      .click();
    await fillDate(appPage, appPage, /^Advance date/, advanceDate);
    await appPage.getByLabel(/^Purpose/).fill('Pune bridge site visit advance');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('5000');
    await appPage.getByRole('combobox', { name: /^Paid from ledger/ }).click();
    await appPage.getByRole('option', { name: cashLedger.name }).click();
    await appPage.getByRole('button', { name: 'Issue advance' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Advance status')).toHaveText('Outstanding');
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(500_000));

    // Create & submit ₹4,200 TA/DA claim for Employee 1 (₹900 taxi + ₹3,300 hotel = ₹4,200)
    await openSection(appPage, company, 'TA/DA claims');
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage
      .getByRole('option', { name: `${employeeReturn.code} · ${employeeReturn.name}` })
      .click();
    await fillDate(appPage, appPage, /^From date/, travelDay1);
    await fillDate(appPage, appPage, /^To date/, travelDay2);
    await appPage.getByLabel(/^Origin/).fill('Mumbai');
    await appPage.getByLabel(/^Destination/).fill('Pune');
    await appPage.getByLabel(/^Purpose/).fill('Pune bridge pier inspection');

    const claim1Line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(claim1Line1, appPage, /^Expense date/, travelDay1);
    await claim1Line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await claim1Line1.getByLabel(/^Description/).fill('Highway cab to Pune site');
    await claim1Line1.getByLabel(/^Amount \(₹\)/).fill('900');
    await claim1Line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'pune-cab.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const claim1Line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(claim1Line2, appPage, /^Expense date/, travelDay2);
    await claim1Line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await claim1Line2.getByLabel(/^Description/).fill('Hotel stay in Pune');
    await claim1Line2.getByLabel(/^Amount \(₹\)/).fill('3300');
    await claim1Line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 2').setInputFiles({
      name: 'pune-hotel.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TA/DA claim CLM-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(420_000));

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');
    await signOut(appPage);

    // Approver approves CLM-00001 through the Approvals UI
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    await appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: /CLM-00001/ })
      .click();
    await appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('button', { name: 'Approve' })
      .click();
    const approveDialog1 = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog1.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog1).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Approved');
    await signOut(appPage);

    // Accountant opens CLM-00001 and links it to ADV-00001
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: /CLM-00001/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TA/DA claim CLM-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Open advance available')).toContainText('ADV-00001');
    await expect(appPage.getByLabel('Open advance available')).toContainText(formatPaise(500_000));

    await appPage.getByRole('button', { name: 'Settle against advance' }).click();
    const advDialog1 = appPage.getByRole('dialog', {
      name: 'Settle TA/DA claim CLM-00001 against advance',
    });
    const preview1 = advDialog1.getByRole('region', { name: 'Advance settlement preview' });
    await expect(preview1.getByLabel('Preview advance available')).toHaveText(formatPaise(500_000));
    await expect(preview1.getByLabel('Preview claim expenses')).toHaveText(formatPaise(420_000));
    await expect(preview1.getByLabel('Preview applied from advance')).toHaveText(
      formatPaise(420_000),
    );
    await expect(preview1.getByLabel('Preview amount to return')).toHaveText(formatPaise(80_000));
    await expect(preview1.getByLabel('Preview reimbursement payable')).toHaveText(formatPaise(0));
    await expect(preview1).toContainText(`${formatPaise(80_000)} to return`);

    await advDialog1.getByRole('button', { name: 'Apply advance' }).click();
    await expect(advDialog1).toHaveCount(0);

    // Saved Claim view shows Settled status + ₹800.00 to return on ADV-00001
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Settled');
    const savedSettlement1 = appPage.getByRole('region', { name: 'Advance settlement' });
    await expect(savedSettlement1.getByLabel('Linked advance')).toHaveText('ADV-00001');
    await expect(savedSettlement1.getByLabel('Advance available')).toHaveText(formatPaise(500_000));
    await expect(savedSettlement1.getByLabel('Claim expenses')).toHaveText(formatPaise(420_000));
    await expect(savedSettlement1.getByLabel('Applied from advance')).toHaveText(
      formatPaise(420_000),
    );
    await expect(savedSettlement1.getByLabel('Amount to return')).toHaveText(formatPaise(80_000));
    await expect(savedSettlement1.getByLabel('Additional reimbursement payable')).toHaveText(
      formatPaise(0),
    );
    await expect(savedSettlement1.getByLabel('Advance settlement outcome')).toContainText(
      `${formatPaise(80_000)} to return`,
    );

    // Follow Linked advance link to ADV-00001 and verify Part settled + ₹800.00 outstanding
    await savedSettlement1.getByRole('link', { name: 'ADV-00001' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Advance status')).toHaveText('Part settled');
    await expect(appPage.getByLabel('Issued amount')).toHaveText(formatPaise(500_000));
    await expect(appPage.getByLabel('Settled amount')).toHaveText(formatPaise(420_000));
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(80_000));
    await expect(appPage.getByLabel('Balance to return notice')).toContainText(
      `${formatPaise(80_000)} to return`,
    );

    const linkedClaimsSection1 = appPage.getByRole('region', { name: 'Linked claim settlements' });
    const linkedClaimRow1 = linkedClaimsSection1.getByRole('row', { name: /CLM-00001/ });
    await expect(linkedClaimRow1).toContainText(formatPaise(420_000));
    await expect(linkedClaimRow1).toContainText(formatPaise(80_000));

    // Employee 1 Party Ledger shows ₹800.00 receivable from party and ₹0.00 payable
    await openParty(appPage, company, employeeReturn);
    const emp1PartyLedger = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(emp1PartyLedger.getByLabel('Receivable from party')).toHaveText(
      formatPaise(80_000),
    );
    await expect(emp1PartyLedger.getByLabel('Payable to party')).toHaveText(formatPaise(0));

    // Record the ₹800 cash return on ADV-00001 and verify advance becomes Settled (₹0.00)
    await appPage
      .getByRole('region', { name: 'Employee advances' })
      .getByRole('grid', { name: 'Employee advances' })
      .getByRole('row', { name: /ADV-00001/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00001' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Record return' }).click();
    const returnDialog = appPage.getByRole('dialog', { name: 'Record return for ADV-00001' });
    await expect(returnDialog.getByLabel(/^Return amount \(₹\)/)).toHaveValue('800');
    await fillDate(returnDialog, appPage, /^Return date/, returnDay);
    await returnDialog.getByRole('button', { name: 'Record return' }).click();
    await expect(returnDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Advance status')).toHaveText('Settled');
    await expect(appPage.getByLabel('Settled amount')).toHaveText(formatPaise(500_000));
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(0));
    await expect(appPage.getByRole('button', { name: 'Record return' })).toHaveCount(0);
    await expect(
      appPage.getByRole('region', { name: 'Advance returns' }).getByRole('row', { name: /RV\// }),
    ).toContainText(formatPaise(80_000));

    await openParty(appPage, company, employeeReturn);
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Receivable from party'),
    ).toHaveText(formatPaise(0));

    // =========================================================================
    // Part B (Ex 3b): ₹5,000 advance + ₹5,700 expenses -> ₹700.00 payable
    // =========================================================================
    await openSection(appPage, company, 'Employee advances');
    await appPage.getByRole('button', { name: 'Issue advance' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Issue employee advance' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }).click();
    await appPage
      .getByRole('option', { name: `${employeePayable.code} · ${employeePayable.name}` })
      .click();
    await fillDate(appPage, appPage, /^Advance date/, advanceDate);
    await appPage.getByLabel(/^Purpose/).fill('Nashik highway survey advance');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('5000');
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer' }).click();
    await appPage.getByLabel('UTR / reference number').fill('UTR50002');
    await appPage.getByRole('combobox', { name: /^Paid from ledger/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await appPage.getByRole('button', { name: 'Issue advance' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00002' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Advance status')).toHaveText('Outstanding');
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(500_000));

    // Create & submit ₹5,700 TA/DA claim for Employee 2 (₹1,500 taxi + ₹4,200 hotel = ₹5,700)
    await openSection(appPage, company, 'TA/DA claims');
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage
      .getByRole('option', { name: `${employeePayable.code} · ${employeePayable.name}` })
      .click();
    await fillDate(appPage, appPage, /^From date/, travelDay1);
    await fillDate(appPage, appPage, /^To date/, travelDay2);
    await appPage.getByLabel(/^Origin/).fill('Mumbai');
    await appPage.getByLabel(/^Destination/).fill('Nashik');
    await appPage.getByLabel(/^Purpose/).fill('Nashik alignment & quarry survey');

    const claim2Line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(claim2Line1, appPage, /^Expense date/, travelDay1);
    await claim2Line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await claim2Line1.getByLabel(/^Description/).fill('Site vehicle hire in Nashik');
    await claim2Line1.getByLabel(/^Amount \(₹\)/).fill('1500');
    await claim2Line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'nashik-cab.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const claim2Line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(claim2Line2, appPage, /^Expense date/, travelDay2);
    await claim2Line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await claim2Line2.getByLabel(/^Description/).fill('Two-night stay in Nashik');
    await claim2Line2.getByLabel(/^Amount \(₹\)/).fill('4200');
    await claim2Line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 2').setInputFiles({
      name: 'nashik-hotel.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TA/DA claim CLM-00002' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(570_000));

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Submitted');
    await signOut(appPage);

    // Approver approves CLM-00002 through the Approvals UI
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    await appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: /CLM-00002/ })
      .click();
    await appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('button', { name: 'Approve' })
      .click();
    const approveDialog2 = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog2.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog2).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Approved');
    await signOut(appPage);

    // Accountant links CLM-00002 (₹5,700) against ADV-00002 (₹5,000) -> ₹700.00 payable
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: /CLM-00002/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TA/DA claim CLM-00002' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Settle against advance' }).click();
    const advDialog2 = appPage.getByRole('dialog', {
      name: 'Settle TA/DA claim CLM-00002 against advance',
    });
    const preview2 = advDialog2.getByRole('region', { name: 'Advance settlement preview' });
    await expect(preview2.getByLabel('Preview advance available')).toHaveText(formatPaise(500_000));
    await expect(preview2.getByLabel('Preview claim expenses')).toHaveText(formatPaise(570_000));
    await expect(preview2.getByLabel('Preview applied from advance')).toHaveText(
      formatPaise(500_000),
    );
    await expect(preview2.getByLabel('Preview amount to return')).toHaveText(formatPaise(0));
    await expect(preview2.getByLabel('Preview reimbursement payable')).toHaveText(
      formatPaise(70_000),
    );
    await expect(preview2).toContainText(`${formatPaise(70_000)} payable`);

    // Missing Employee payable ledger is rejected by validation
    await advDialog2.getByRole('button', { name: 'Apply advance' }).click();
    await expect(
      advDialog2.getByText(
        'Select an employee payable (liability) ledger for the additional reimbursement payable.',
      ),
    ).toBeVisible();

    await advDialog2.getByRole('combobox', { name: /^Employee payable ledger/ }).click();
    await appPage.getByRole('option', { name: payableLedger.name }).click();
    await advDialog2.getByRole('button', { name: 'Apply advance' }).click();
    await expect(advDialog2).toHaveCount(0);

    // Saved Claim view shows Posted status + ₹700.00 payable
    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Posted');
    const savedSettlement2 = appPage.getByRole('region', { name: 'Advance settlement' });
    await expect(savedSettlement2.getByLabel('Linked advance')).toHaveText('ADV-00002');
    await expect(savedSettlement2.getByLabel('Advance available')).toHaveText(formatPaise(500_000));
    await expect(savedSettlement2.getByLabel('Claim expenses')).toHaveText(formatPaise(570_000));
    await expect(savedSettlement2.getByLabel('Applied from advance')).toHaveText(
      formatPaise(500_000),
    );
    await expect(savedSettlement2.getByLabel('Amount to return')).toHaveText(formatPaise(0));
    await expect(savedSettlement2.getByLabel('Additional reimbursement payable')).toHaveText(
      formatPaise(70_000),
    );
    await expect(savedSettlement2.getByLabel('Advance settlement outcome')).toContainText(
      `${formatPaise(70_000)} payable`,
    );

    // Follow Linked advance link to ADV-00002 -> advance is fully Settled (₹0.00 outstanding)
    await savedSettlement2.getByRole('link', { name: 'ADV-00002' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00002' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Advance status')).toHaveText('Settled');
    await expect(appPage.getByLabel('Settled amount')).toHaveText(formatPaise(500_000));
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(0));
    const linkedClaimRow2 = appPage
      .getByRole('region', { name: 'Linked claim settlements' })
      .getByRole('row', { name: /CLM-00002/ });
    await expect(linkedClaimRow2).toContainText(formatPaise(570_000));
    await expect(linkedClaimRow2).toContainText(formatPaise(70_000));

    // Employee 2 Party Ledger shows ₹0.00 receivable and ₹700.00 payable
    await openParty(appPage, company, employeePayable);
    const emp2PartyLedger = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(emp2PartyLedger.getByLabel('Receivable from party')).toHaveText(formatPaise(0));
    await expect(emp2PartyLedger.getByLabel('Payable to party')).toHaveText(formatPaise(70_000));

    // Employee Reimbursements Payable ledger shows ₹700.00 Cr; Employee Advances ledger is ₹0.00
    await openLedger(appPage, company, payableLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(-70_000, formatPaise),
    );
    await openLedger(appPage, company, advanceLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(0, formatPaise),
    );

    // Settle the remaining ₹700.00 payable on CLM-00002 from Bank and verify ₹0.00 payable
    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: /CLM-00002/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TA/DA claim CLM-00002' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Settle claim' }).click();
    const settleDialog = appPage.getByRole('dialog', {
      name: 'Settle TA/DA claim CLM-00002',
    });
    await expect(settleDialog).toContainText(formatPaise(70_000));
    await fillDate(settleDialog, appPage, /^Settlement date/, settlementDay);
    await settleDialog
      .getByRole('combobox', { name: /^Paid from \(cash or bank ledger\)/ })
      .click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();
    await settleDialog.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer', exact: true }).click();
    await settleDialog.getByLabel(/^UTR \/ reference number/).fill('UTR70099');
    await settleDialog.getByRole('button', { name: 'Settle' }).click();
    await expect(settleDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Claim status', { exact: true })).toHaveText('Settled');

    await openParty(appPage, company, employeePayable);
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Payable to party'),
    ).toHaveText(formatPaise(0));
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Receivable from party'),
    ).toHaveText(formatPaise(0));
  });
});
