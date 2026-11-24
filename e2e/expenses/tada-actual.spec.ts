import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
  type Ledger,
  type Party,
  type Project,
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
      row[offset] = border ? 30 : 245;
      row[offset + 1] = border ? 90 : 248;
      row[offset + 2] = border ? 70 : 240;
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

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

test.describe('F4.03 TA/DA claims — actual-bill method', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let employee: Party;
  let supplier: Party;
  let project: Project;
  let site: DimensionValue;
  let travelLedger: Ledger;
  let lodgingLedger: Ledger;
  let bankLedger: Ledger;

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

    const owner = createUser('tada-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'TADA actual');

    accountant = createUser('tada-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('tada-approver');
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
    bankLedger = await createLedger('HDFC reimbursement account', 'asset');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ-PUNE-${randomDigits(3)}`, name: 'Pune Metro Depot' },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `SITE-HJW-${randomDigits(3)}`, name: 'Hinjewadi Yard' },
    });
    expect(siteRes.status()).toBe(201);
    site = (await siteRes.json()) as DimensionValue;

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

    const supRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-01',
        name: 'Deccan Travels Agency',
        type: 'supplier',
      },
    });
    expect(supRes.status()).toBe(201);
    supplier = (await supRes.json()) as Party;

    const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/claim`, {
      data: {
        steps: [
          {
            name: 'Admin claim approval',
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

  test('Ex 4 (actual): taxi, hotel, fuel and meal bills total accurately and missing receipts are flagged until attached', async ({
    appPage,
  }) => {
    const pngBuffer = makeReceiptPng();
    const yearMonth = todayInIndia().slice(0, 7);
    const day1 = `${yearMonth}-05`;
    const day2 = `${yearMonth}-06`;
    const day3 = `${yearMonth}-07`;

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');

    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    // Only active employee parties appear in the Employee picker.
    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await expect(
      appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }),
    ).toBeVisible();
    await expect(
      appPage.getByRole('option', { name: `${supplier.code} · ${supplier.name}` }),
    ).toHaveCount(0);
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();

    await fillDate(appPage, appPage, /^From date/, day1);
    await fillDate(appPage, appPage, /^To date/, day3);
    await appPage.getByLabel(/^Origin/).fill('Mumbai');
    await appPage.getByLabel(/^Destination/).fill('Pune');
    await appPage.getByLabel(/^Purpose/).fill('Site inspection at Pune');

    await appPage.getByRole('combobox', { name: /^Project/ }).click();
    await appPage.getByRole('option', { name: `${project.code} · ${project.name}` }).click();

    await appPage.getByRole('combobox', { name: /^Site/ }).click();
    await appPage.getByRole('option', { name: `${site.code} · ${site.name}` }).click();

    // Line 1: Taxi bill ₹850.50 with receipt attached.
    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, day1);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Airport and depot taxi');
    await line1.getByLabel(/^Amount \(₹\)/).fill('850.50');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await expect(line1.getByText('Missing receipt', { exact: true })).toBeVisible();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'taxi-receipt.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(line1.getByText('Receipt attached', { exact: true })).toBeVisible();
    await expect(line1.getByText('taxi-receipt.png', { exact: true })).toBeVisible();
    await expect(line1.getByText('Missing receipt', { exact: true })).toHaveCount(0);

    // Line 2: Accommodation / hotel bill ₹3,200.00 with receipt attached.
    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(line2, appPage, /^Expense date/, day2);
    await line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await line2.getByLabel(/^Description/).fill('Hotel Deccan 2 nights');
    await line2.getByLabel(/^Amount \(₹\)/).fill('3200');
    await line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 2').setInputFiles({
      name: 'hotel-bill.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(line2.getByText('Receipt attached', { exact: true })).toBeVisible();
    await expect(line2.getByText('hotel-bill.png', { exact: true })).toBeVisible();

    // Line 3: Fuel bill ₹600.00 with receipt attached.
    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line3 = appPage.getByRole('region', { name: 'Expense line 3' });
    await fillDate(line3, appPage, /^Expense date/, day2);
    await line3.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Fuel', exact: true }).click();
    await line3.getByLabel(/^Description/).fill('Site vehicle diesel top-up');
    await line3.getByLabel(/^Amount \(₹\)/).fill('600');
    await appPage.getByLabel('Receipt file for line 3').setInputFiles({
      name: 'fuel-slip.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(line3.getByText('Receipt attached', { exact: true })).toBeVisible();

    // Line 4: Meals ₹449.50 left WITHOUT a receipt -> flagged on line & claim summary.
    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line4 = appPage.getByRole('region', { name: 'Expense line 4' });
    await fillDate(line4, appPage, /^Expense date/, day3);
    await line4.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Meals', exact: true }).click();
    await line4.getByLabel(/^Description/).fill('Working lunch at site');
    await line4.getByLabel(/^Amount \(₹\)/).fill('449.50');
    await expect(line4.getByText('Missing receipt', { exact: true })).toBeVisible();

    // Live total: 850.50 + 3,200.00 + 600.00 + 449.50 = ₹5,100.00 (510,000 paise).
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(510_000));
    await expect(appPage.getByLabel('Missing receipt warning')).toContainText(
      'Missing receipt on 1 expense line (line 4)',
    );
    await expect(appPage.getByText('Missing receipt (1)', { exact: true })).toBeVisible();

    await appPage.getByRole('button', { name: 'Save claim' }).click();

    // Claim detail page verifies saved totals, route, dimensions, receipts, and missing-receipt flag.
    const heading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(heading).toBeVisible();
    const claimNumber = (await heading.textContent())!.replace('TA/DA claim ', '').trim();

    await expect(appPage.getByLabel('Claim status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Missing receipt (1)');
    await expect(appPage.getByLabel('Missing receipt warning')).toContainText(
      'Missing receipt on 1 expense line (line 4)',
    );
    await expect(appPage.getByLabel('Employee', { exact: true })).toHaveText(
      `${employee.code} · ${employee.name}`,
    );
    await expect(appPage.getByLabel('Route', { exact: true })).toHaveText('Mumbai → Pune');
    await expect(appPage.getByLabel('Purpose', { exact: true })).toHaveText(
      'Site inspection at Pune',
    );
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveText(
      `${project.code} · ${project.name}`,
    );
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveText(
      `${site.code} · ${site.name}`,
    );

    const linesTable = appPage.getByRole('table', { name: 'Claim expense lines' });
    const taxiRow = linesTable.getByRole('row', { name: /Airport and depot taxi/ });
    await expect(taxiRow).toContainText('Taxi');
    await expect(taxiRow).toContainText('Receipt attached');
    await expect(taxiRow).toContainText('taxi-receipt.png');
    await expect(taxiRow).toContainText(formatPaise(85_050));

    const hotelRow = linesTable.getByRole('row', { name: /Hotel Deccan 2 nights/ });
    await expect(hotelRow).toContainText('Accommodation');
    await expect(hotelRow).toContainText('Receipt attached');
    await expect(hotelRow).toContainText('hotel-bill.png');
    await expect(hotelRow).toContainText(formatPaise(320_000));

    const fuelRow = linesTable.getByRole('row', { name: /Site vehicle diesel top-up/ });
    await expect(fuelRow).toContainText('Fuel');
    await expect(fuelRow).toContainText('Receipt attached');
    await expect(fuelRow).toContainText(formatPaise(60_000));

    const mealRow = linesTable.getByRole('row', { name: /Working lunch at site/ });
    await expect(mealRow).toContainText('Meals');
    await expect(mealRow).toContainText('Missing receipt');
    await expect(mealRow).toContainText(formatPaise(44_950));

    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(510_000));

    // Preview attached taxi receipt directly from the expense line.
    await taxiRow.getByRole('button', { name: 'View taxi-receipt.png' }).click();
    const previewDialog = appPage.getByRole('dialog', { name: 'taxi-receipt.png' });
    await expect(previewDialog).toBeVisible();
    const previewImg = previewDialog.getByRole('img', { name: 'taxi-receipt.png' });
    await expect
      .poll(() => previewImg.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBe(16);
    await previewDialog.getByRole('button', { name: 'Close' }).click();
    await expect(previewDialog).toHaveCount(0);

    // List grid also surfaces total and missing-receipt flag.
    await appPage.getByRole('button', { name: 'All TA/DA claims' }).click();
    const gridRow = appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: new RegExp(claimNumber) });
    await expect(gridRow).toContainText(`${employee.code} · ${employee.name}`);
    await expect(gridRow).toContainText('Mumbai → Pune');
    await expect(gridRow).toContainText('Missing receipt (1)');
    await expect(gridRow).toContainText(formatPaise(510_000));
    await gridRow.click();
    await expect(heading).toBeVisible();

    // Attach the missing receipt on line 4 and verify the missing-receipt flag clears.
    await appPage.getByLabel('Receipt file for line 4').setInputFiles({
      name: 'meals-receipt.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(mealRow).toContainText('Receipt attached');
    await expect(mealRow).toContainText('meals-receipt.png');
    await expect(mealRow.getByText('Missing receipt', { exact: true })).toHaveCount(0);
    await expect(appPage.getByLabel('Missing receipt warning')).toHaveCount(0);
    await expect(appPage.getByLabel('Receipt status')).toHaveText('All receipts attached');

    // Submit, approve, and post the claim end-to-end.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Submitted');
    await signOut(appPage);

    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(claimNumber) });
    await expect(inboxRow).toContainText('Employee claims');
    await expect(inboxRow).toContainText(formatPaise(510_000));
    await inboxRow.click();

    await expect(heading).toBeVisible();
    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog.getByLabel('Comment').fill('Travel bills verified against site visit log.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await signOut(appPage);

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: new RegExp(claimNumber) })
      .click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post claim' }).click();

    const postDialog = appPage.getByRole('dialog', {
      name: `Post TA/DA claim ${claimNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Travel expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${bankLedger.name} (Asset)` }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status')).toHaveText('Posted');

    // Verify ledger postings: ₹3,200.00 Dr to Lodging, ₹1,900.00 Dr to Travel, ₹5,100.00 Cr to Bank.
    await openLedger(appPage, company, lodgingLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(320_000)} Dr`);

    await openLedger(appPage, company, travelLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(190_000)} Dr`);

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(510_000)} Cr`);
  });
});
