import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatFileSize,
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

/** Builds a valid 24x18 RGB PNG receipt image so Chromium decodes it with naturalWidth === 24. */
function makeReceiptPng(): Buffer {
  const width = 24;
  const height = 18;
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
      const stripe = y % 4 === 2 && x >= 3 && x <= width - 4;
      const offset = 1 + x * 3;
      row[offset] = border ? 28 : stripe ? 45 : 248;
      row[offset + 1] = border ? 86 : stripe ? 114 : 246;
      row[offset + 2] = border ? 68 : stripe ? 92 : 239;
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

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Builds a valid 1-page %PDF-1.4 document with exact xref byte offsets so PDFium renders cleanly. */
function makeReceiptPdf(lines: string[]): Buffer {
  const textOps = [
    'BT',
    '/F1 16 Tf',
    '48 780 Td',
    `(${escapePdfText(lines[0] ?? 'Tax Invoice / Receipt')}) Tj`,
    '/F1 12 Tf',
    ...lines.slice(1).flatMap((line) => ['0 -22 Td', `(${escapePdfText(line)}) Tj`]),
    'ET',
  ].join('\n');
  const streamBytes = Buffer.from(textOps, 'ascii');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${textOps}\nendstream\nendobj\n`,
  ];

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets: number[] = [];
  let offset = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(offset);
    const buf = Buffer.from(obj, 'ascii');
    chunks.push(buf);
    offset += buf.length;
  }

  const xrefOffset = offset;
  const xrefEntries = [
    '0000000000 65535 f \n',
    ...offsets.map((pos) => `${String(pos).padStart(10, '0')} 00000 n \n`),
  ].join('');
  const trailer = `xref\n0 ${objects.length + 1}\n${xrefEntries}trailer\n<< /Size ${
    objects.length + 1
  } /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, 'ascii'));
  return Buffer.concat(chunks);
}

/** Installs a live synthetic camera stream on navigator.mediaDevices.getUserMedia for photo capture. */
async function installMockCamera(page: Page, receiptText: string) {
  await page.evaluate((label) => {
    const mediaDevices = navigator.mediaDevices ?? ({} as MediaDevices);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        ...mediaDevices,
        getUserMedia: async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 320;
          canvas.height = 240;
          const ctx = canvas.getContext('2d')!;
          const paint = () => {
            ctx.fillStyle = '#faf8f2';
            ctx.fillRect(0, 0, 320, 240);
            ctx.fillStyle = '#1f5f4a';
            ctx.fillRect(16, 16, 288, 44);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 16px sans-serif';
            ctx.fillText(label, 28, 44);
            ctx.fillStyle = '#2b2b2b';
            ctx.font = '14px sans-serif';
            ctx.fillText('GSTIN: 27AABCC1234D1Z5', 28, 96);
            ctx.fillText('Paid in full', 28, 126);
          };
          paint();
          const stream = canvas.captureStream(15);
          const timer = window.setInterval(() => {
            if (stream.getTracks().every((track) => track.readyState === 'ended')) {
              window.clearInterval(timer);
              return;
            }
            paint();
          }, 50);
          return stream;
        },
      },
    });
  }, receiptText);
}

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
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

test.describe('F4.05 Receipt attachments — photo capture/upload, PDF attach, and preview', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let employee: Party;
  let travelLedger: Ledger;
  let lodgingLedger: Ledger;
  let electricityLedger: Ledger;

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

    const owner = createUser('rcpt-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Receipt attachments');

    accountant = createUser('rcpt-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    travelLedger = await createLedger('Site travel conveyance', 'expense');
    lodgingLedger = await createLedger('Hotel and lodging', 'expense');
    electricityLedger = await createLedger('Site office electricity', 'expense');

    const empRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-RCPT',
        name: 'Anita Deshmukh',
        type: 'employee',
      },
    });
    expect(empRes.status()).toBe(201);
    employee = (await empRes.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('attaches, captures, and previews image and PDF receipts on a TA/DA claim', async ({
    appPage,
    target,
  }) => {
    const pngBuffer = makeReceiptPng();
    const hotelPdfBuffer = makeReceiptPdf([
      'HOTEL SAHYADRI PUNE - TAX INVOICE',
      'Guest: Anita Deshmukh',
      'Stay: 2 Nights Deluxe Room',
      'Total Paid: INR 3,600.00',
    ]);
    const boardingPassPdfBuffer = makeReceiptPdf([
      'BOARDING PASS - MUMBAI TO PUNE SHUTTLE',
      'Passenger: Anita Deshmukh',
      'Seat: 4A',
    ]);

    const yearMonth = todayInIndia().slice(0, 7);
    const day1 = `${yearMonth}-10`;
    const day2 = `${yearMonth}-11`;

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');

    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();

    await fillDate(appPage, appPage, /^From date/, day1);
    await fillDate(appPage, appPage, /^To date/, day2);
    await appPage.getByLabel(/^Origin/).fill('Mumbai');
    await appPage.getByLabel(/^Destination/).fill('Pune');
    await appPage.getByLabel(/^Purpose/).fill('Bridge pier concrete quality audit');

    // Line 1: Attach an image receipt (.png) and verify inline preview on the form.
    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, day1);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Station to site taxi');
    await line1.getByLabel(/^Amount \(₹\)/).fill('750');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 1').setInputFiles({
      name: 'taxi-receipt.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(line1.getByText('Receipt attached', { exact: true })).toBeVisible();
    await expect(line1.getByText('taxi-receipt.png', { exact: true })).toBeVisible();

    await line1.getByRole('button', { name: 'View taxi-receipt.png' }).click();
    const formImgDialog = appPage.getByRole('dialog', { name: 'taxi-receipt.png' });
    await expect(formImgDialog).toBeVisible();
    await expect
      .poll(() =>
        formImgDialog
          .getByRole('img', { name: 'taxi-receipt.png' })
          .evaluate((el: HTMLImageElement) => el.naturalWidth),
      )
      .toBe(24);
    await formImgDialog.getByRole('button', { name: 'Close' }).click();
    await expect(formImgDialog).toHaveCount(0);

    // Line 2: Attach a PDF receipt (.pdf) for hotel invoice.
    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(line2, appPage, /^Expense date/, day1);
    await line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Accommodation', exact: true }).click();
    await line2.getByLabel(/^Description/).fill('Hotel Sahyadri 2 nights');
    await line2.getByLabel(/^Amount \(₹\)/).fill('3600');
    await line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: lodgingLedger.name }).click();
    await appPage.getByLabel('Receipt file for line 2').setInputFiles({
      name: 'hotel-invoice.pdf',
      mimeType: 'application/pdf',
      buffer: hotelPdfBuffer,
    });
    await expect(line2.getByText('Receipt attached', { exact: true })).toBeVisible();
    await expect(line2.getByText('hotel-invoice.pdf', { exact: true })).toBeVisible();

    // Line 3: Capture a live receipt photo from camera on line 3.
    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line3 = appPage.getByRole('region', { name: 'Expense line 3' });
    await fillDate(line3, appPage, /^Expense date/, day2);
    await line3.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Meals', exact: true }).click();
    await line3.getByLabel(/^Description/).fill('Site team dinner receipt');
    await line3.getByLabel(/^Amount \(₹\)/).fill('450');
    await line3.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    await installMockCamera(appPage, 'DINNER RECEIPT INR 450');
    await line3.getByRole('button', { name: 'Capture receipt photo for line 3' }).click();
    const cameraDialog = appPage.getByRole('dialog', {
      name: 'Capture receipt photo for line 3',
    });
    await expect(cameraDialog).toBeVisible();
    const takePhotoBtn = cameraDialog.getByRole('button', { name: 'Take photo' });
    await expect(takePhotoBtn).toBeEnabled();
    await takePhotoBtn.click();
    await expect(cameraDialog.getByRole('img', { name: 'Captured receipt photo' })).toBeVisible();
    await cameraDialog.getByRole('button', { name: 'Use photo' }).click();
    await expect(cameraDialog).toHaveCount(0);

    await expect(line3.getByText('Receipt attached', { exact: true })).toBeVisible();
    await expect(line3.getByText(/^receipt-photo-.*\.png$/)).toBeVisible();
    const capturedFileName = (await line3
      .getByText(/^receipt-photo-.*\.png$/)
      .textContent())!.trim();

    await expect(appPage.getByText('All receipts attached', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(480_000));

    await appPage.getByRole('button', { name: 'Save claim' }).click();

    const heading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Receipt status')).toHaveText('All receipts attached');

    const linesTable = appPage.getByRole('table', { name: 'Claim expense lines' });

    // 1. Preview the attached PNG image receipt from Claim expense lines.
    const taxiRow = linesTable.getByRole('row', { name: /Station to site taxi/ });
    await expect(taxiRow).toContainText('taxi-receipt.png');
    await taxiRow.getByRole('button', { name: 'View taxi-receipt.png' }).click();
    const imageDialog = appPage.getByRole('dialog', { name: 'taxi-receipt.png' });
    await expect(imageDialog).toBeVisible();
    const previewImg = imageDialog.getByRole('img', { name: 'taxi-receipt.png' });
    await expect(previewImg).toBeVisible();
    await expect
      .poll(() =>
        previewImg.evaluate((el: HTMLImageElement) =>
          el.complete ? `${el.naturalWidth}x${el.naturalHeight}` : '0x0',
        ),
      )
      .toBe('24x18');
    await imageDialog.getByRole('button', { name: 'Close' }).click();
    await expect(imageDialog).toHaveCount(0);

    // 2. Preview the attached PDF receipt from Claim expense lines.
    const hotelRow = linesTable.getByRole('row', { name: /Hotel Sahyadri 2 nights/ });
    await expect(hotelRow).toContainText('hotel-invoice.pdf');
    await hotelRow.getByRole('button', { name: 'View hotel-invoice.pdf' }).click();
    const pdfDialog = appPage.getByRole('dialog', { name: 'hotel-invoice.pdf' });
    await expect(pdfDialog).toBeVisible();
    await expect(pdfDialog.getByText('PDF document', { exact: true })).toBeVisible();
    await expect(pdfDialog.getByText('1 page', { exact: true })).toBeVisible();
    await expect(pdfDialog).toContainText(formatFileSize(hotelPdfBuffer.length));

    const pdfRegion = pdfDialog.getByRole('region', { name: 'PDF preview' });
    await expect(pdfRegion).toBeVisible();
    const pdfEmbed = pdfRegion.locator('embed[type="application/pdf"]');
    await expect(pdfEmbed).toBeVisible();
    await expect(pdfEmbed).toHaveAttribute('src', /^(blob:|data:application\/pdf;base64,)/);
    const embedBox = await pdfEmbed.boundingBox();
    expect(embedBox).not.toBeNull();
    expect(embedBox!.width).toBeGreaterThan(200);
    expect(embedBox!.height).toBeGreaterThan(200);

    if (target === 'web') {
      const downloading = appPage.waitForEvent('download');
      await pdfDialog.getByRole('button', { name: 'Download' }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe('hotel-invoice.pdf');
      const downloadedBytes = await readFile(await download.path());
      expect(downloadedBytes.equals(hotelPdfBuffer)).toBe(true);
    }

    await pdfDialog.getByRole('button', { name: 'Close' }).click();
    await expect(pdfDialog).toHaveCount(0);

    // 3. Preview the camera-captured receipt photo from Claim expense lines.
    const mealRow = linesTable.getByRole('row', { name: /Site team dinner receipt/ });
    await expect(mealRow).toContainText(capturedFileName);
    await mealRow.getByRole('button', { name: `View ${capturedFileName}` }).click();
    const capturedDialog = appPage.getByRole('dialog', { name: capturedFileName });
    await expect(capturedDialog).toBeVisible();
    await expect
      .poll(() =>
        capturedDialog
          .getByRole('img', { name: capturedFileName })
          .evaluate((el: HTMLImageElement) =>
            el.complete ? `${el.naturalWidth}x${el.naturalHeight}` : '0x0',
          ),
      )
      .toBe('320x240');
    await capturedDialog.getByRole('button', { name: 'Close' }).click();
    await expect(capturedDialog).toHaveCount(0);

    // 4. Attach and preview a claim-level supporting PDF in Supporting documents.
    const supportingRegion = appPage.getByRole('region', { name: 'Supporting documents' });
    const supportingTable = supportingRegion.getByRole('table', { name: 'Claim attachments' });
    await expect(supportingTable.getByRole('row', { name: /taxi-receipt\.png/ })).toContainText(
      'Receipt',
    );
    await expect(supportingTable.getByRole('row', { name: /hotel-invoice\.pdf/ })).toContainText(
      'Receipt',
    );

    await supportingRegion.getByLabel('Document file').setInputFiles({
      name: 'boarding-pass.pdf',
      mimeType: 'application/pdf',
      buffer: boardingPassPdfBuffer,
    });
    await supportingRegion.getByRole('button', { name: 'Upload document' }).click();
    await expect(supportingRegion.getByRole('alert')).toHaveText('boarding-pass.pdf uploaded.');

    const boardingRow = supportingTable.getByRole('row', { name: /boarding-pass\.pdf/ });
    await expect(boardingRow).toContainText('Receipt');
    await boardingRow.getByRole('button', { name: 'View boarding-pass.pdf' }).click();
    const boardingDialog = appPage.getByRole('dialog', { name: 'boarding-pass.pdf' });
    await expect(boardingDialog).toBeVisible();
    await expect(boardingDialog.getByText('PDF document', { exact: true })).toBeVisible();
    await expect(boardingDialog.getByRole('region', { name: 'PDF preview' })).toBeVisible();
    await boardingDialog.getByRole('button', { name: 'Close' }).click();
    await expect(boardingDialog).toHaveCount(0);
  });

  test('attaches and previews image and PDF receipts on an office expense', async ({ appPage }) => {
    const pngBuffer = makeReceiptPng();
    const utilityPdfBuffer = makeReceiptPdf([
      'MSEDCL ELECTRICITY BILL - SITE OFFICE',
      'Consumer No: 17001928341',
      'Bill Amount: INR 4,250.00',
    ]);

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Office expenses');

    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();

    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: electricityLedger.name }).click();

    await appPage.getByLabel(/^Description/).fill(`Site office meter bill ${randomDigits(4)}`);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('4250');
    await appPage.getByLabel('Vendor or payee').fill('MSEDCL');

    const receiptsSection = appPage.getByRole('region', { name: 'Receipts and bills' });
    await receiptsSection.getByLabel('Receipt file').setInputFiles({
      name: 'meter-reading.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await receiptsSection.getByLabel('Receipt file').setInputFiles({
      name: 'electricity-bill.pdf',
      mimeType: 'application/pdf',
      buffer: utilityPdfBuffer,
    });

    await expect(receiptsSection.getByText('meter-reading.png', { exact: true })).toBeVisible();
    await expect(receiptsSection.getByText('electricity-bill.pdf', { exact: true })).toBeVisible();

    // Preview pending PDF before saving the office expense.
    await receiptsSection.getByRole('button', { name: 'View electricity-bill.pdf' }).click();
    const pendingPdfDialog = appPage.getByRole('dialog', { name: 'electricity-bill.pdf' });
    await expect(pendingPdfDialog).toBeVisible();
    await expect(pendingPdfDialog.getByText('PDF document', { exact: true })).toBeVisible();
    await expect(pendingPdfDialog.getByText('1 page', { exact: true })).toBeVisible();
    await pendingPdfDialog.getByRole('button', { name: 'Close' }).click();
    await expect(pendingPdfDialog).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Save expense' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-\d+$/ }),
    ).toBeVisible();

    const attachmentsRegion = appPage.getByRole('region', { name: 'Attachments' });
    const expenseTable = attachmentsRegion.getByRole('table', { name: 'Expense attachments' });

    const photoRow = expenseTable.getByRole('row', { name: /meter-reading\.png/ });
    await expect(photoRow).toContainText('Receipt');
    await photoRow.getByRole('button', { name: 'View meter-reading.png' }).click();
    const expPhotoDialog = appPage.getByRole('dialog', { name: 'meter-reading.png' });
    await expect(expPhotoDialog).toBeVisible();
    await expect
      .poll(() =>
        expPhotoDialog
          .getByRole('img', { name: 'meter-reading.png' })
          .evaluate((el: HTMLImageElement) => el.naturalWidth),
      )
      .toBe(24);
    await expPhotoDialog.getByRole('button', { name: 'Close' }).click();
    await expect(expPhotoDialog).toHaveCount(0);

    const pdfRow = expenseTable.getByRole('row', { name: /electricity-bill\.pdf/ });
    await expect(pdfRow).toContainText('Receipt');
    await pdfRow.getByRole('button', { name: 'View electricity-bill.pdf' }).click();
    const expPdfDialog = appPage.getByRole('dialog', { name: 'electricity-bill.pdf' });
    await expect(expPdfDialog).toBeVisible();
    await expect(expPdfDialog.getByText('PDF document', { exact: true })).toBeVisible();
    await expect(expPdfDialog.getByText('1 page', { exact: true })).toBeVisible();
    await expect(
      expPdfDialog
        .getByRole('region', { name: 'PDF preview' })
        .locator('embed[type="application/pdf"]'),
    ).toBeVisible();
    await expPdfDialog.getByRole('button', { name: 'Close' }).click();
    await expect(expPdfDialog).toHaveCount(0);
  });
});
