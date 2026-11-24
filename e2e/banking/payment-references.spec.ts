import { deflateSync } from 'node:zlib';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type BankAccount,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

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

function makeChequeScanPng(): Buffer {
  const width = 24;
  const height = 18;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const rawRows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = 1 + x * 3;
      const border = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      row[offset] = border ? 24 : 244;
      row[offset + 1] = border ? 78 : 246;
      row[offset + 2] = border ? 120 : 250;
    }
    rawRows.push(row);
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(Buffer.concat(rawRows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeEvidencePdf(title: string): Buffer {
  const textOps = `BT\n/F1 14 Tf\n48 780 Td\n(${title}) Tj\nET`;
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
  chunks.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n${xrefEntries}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      'ascii',
    ),
  );
  return Buffer.concat(chunks);
}

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openSection(page: Page, company: Company, section: string, heading = section) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function setDatePicker(page: Page, labelPrefix: string, isoDate: string) {
  const [year, month, day] = isoDate.split('-');
  await page
    .getByRole('group', { name: new RegExp(`^${labelPrefix}`) })
    .getByRole('spinbutton')
    .first()
    .click();
  await page.keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F6.03 Payment references and cheque register', () => {
  test.skip(({ target }) => target !== 'web', 'Payment references are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;

  let hdfc: BankAccount;
  let icici: BankAccount;
  let cement: Ledger;
  let creditors: Ledger;
  let revenue: Ledger;
  let debtors: Ledger;
  let supplier: Party;
  let customer: Party;
  let bill1: Bill;
  let bill2: Bill;
  let bill3: Bill;
  let invoice1: Invoice;
  let invoice2: Invoice;

  const postedBill = async (invoiceNumber: string, amount: number) => {
    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: invoiceNumber,
        invoiceDate: today,
        dueDate: today,
        narration: '',
        lines: [
          {
            description: 'OPC 53 cement',
            ledgerId: cement.id,
            quantityMilli: 1000,
            ratePaise: amount * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const bill = (await created.json()) as Bill;
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)
    ).json()) as Bill;
    const approved = await approverApi.post(
      `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approved.status()).toBe(200);
    const posted = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, {
      data: { payableLedgerId: creditors.id, taxLedgerId: null },
    });
    expect(posted.status()).toBe(200);
    return (await posted.json()) as Bill;
  };

  const postedInvoice = async (amount: number) => {
    const created = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: customer.id,
        invoiceDate: today,
        dueDate: today,
        projectId: null,
        siteId: null,
        placeOfSupply: '27',
        narration: '',
        lines: [
          {
            description: 'RCC superstructure works',
            ledgerId: revenue.id,
            quantityMilli: 1000,
            ratePaise: amount * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const invoice = (await created.json()) as Invoice;
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${invoice.id}/submit`)
    ).json()) as Invoice;
    const approved = await approverApi.post(
      `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approved.status()).toBe(200);
    const posted = await accountantApi.post(`/api/c/${company.id}/invoices/${invoice.id}/post`, {
      data: { receivableLedgerId: debtors.id, taxLedgerId: null },
    });
    expect(posted.status()).toBe(200);
    return (await posted.json()) as Invoice;
  };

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

    const owner = createUser('chq-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Payment References');
    accountant = createUser('chq-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('chq-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status()).toBe(201);
      return (await res.json()) as Ledger;
    };
    cement = await createLedger('Cement purchases', 'expense');
    creditors = await createLedger('Sundry creditors', 'liability');
    revenue = await createLedger('Contract revenue', 'income');
    debtors = await createLedger('Sundry debtors', 'asset');

    const createAccount = async (payload: Record<string, unknown>) => {
      const res = await accountantApi.post(`/api/c/${company.id}/bank-accounts`, {
        data: payload,
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as BankAccount;
    };
    hdfc = await createAccount({
      accountType: 'bank',
      name: 'HDFC Current Account',
      bankName: 'HDFC Bank',
      accountNumber: '50200099887766',
      ifsc: 'HDFC0001234',
      openingBalancePaise: 500_000 * 100,
    });
    icici = await createAccount({
      accountType: 'bank',
      name: 'ICICI Savings Account',
      bankName: 'ICICI Bank',
      accountNumber: '000405998877',
      ifsc: 'ICIC0000004',
      openingBalancePaise: 200_000 * 100,
    });

    const createParty = async (code: string, name: string, type: string) => {
      const res = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(res.status()).toBe(201);
      return (await res.json()) as Party;
    };
    supplier = await createParty('SUP-SCT', 'Shree Cement Traders', 'supplier');
    customer = await createParty('CUS-SHREE', 'Shree Developers', 'customer');

    bill1 = await postedBill(`SCT/${randomDigits(5)}`, 40_000);
    bill2 = await postedBill(`SCT/${randomDigits(5)}`, 25_000);
    bill3 = await postedBill(`SCT/${randomDigits(5)}`, 15_000);
    invoice1 = await postedInvoice(80_000);
    invoice2 = await postedInvoice(30_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('enforces cheque number, stores bank ref/date/evidence, warns on duplicates, and renders cheque register', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);

    // 1. Cheque payment requires cheque number, saves cheque date, bank reference & evidence
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier payment' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: /Shree Cement Traders/ }).click();
    await appPage
      .getByRole('button', { name: `Pay ${bill1.supplierInvoiceNumber} in full` })
      .click();

    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: hdfc.ledgerName }).click();

    // Missing cheque number is rejected
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByText('Enter the cheque number.')).toBeVisible();

    // Fill cheque number, cheque date, bank reference & attach cheque scan image
    await appPage.getByLabel(/^Cheque number/).fill('CHQ-5001');
    await setDatePicker(appPage, 'Cheque date', today);
    await appPage.getByLabel('Bank reference').fill('UTR-HDFC-01');

    const evidenceSection = appPage.getByRole('region', { name: 'Evidence / attachment' });
    await evidenceSection.getByLabel('Evidence file').setInputFiles({
      name: 'cheque-5001.png',
      mimeType: 'image/png',
      buffer: makeChequeScanPng(),
    });
    await expect(evidenceSection.getByText('cheque-5001.png')).toBeVisible();

    await appPage.getByRole('button', { name: 'Record payment' }).click();

    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();
    const firstPaymentVoucher = (await appPage.getByRole('heading', { level: 1 }).textContent())!
      .replace('Payment ', '')
      .trim();
    await expect(appPage.getByLabel('Cheque number')).toHaveText('CHQ-5001');
    await expect(appPage.getByLabel('Cheque date')).toHaveText(formatIsoDate(today));
    await expect(appPage.getByLabel('Bank reference')).toHaveText('UTR-HDFC-01');

    // Verify uploaded evidence appears and image preview opens cleanly
    const paymentEvidence = appPage.getByRole('table', { name: 'Payment evidence' });
    await expect(paymentEvidence.getByText('cheque-5001.png')).toBeVisible();
    await paymentEvidence.getByRole('button', { name: 'View cheque-5001.png' }).click();
    const previewDialog = appPage.getByRole('dialog', { name: 'cheque-5001.png' });
    await expect(previewDialog).toBeVisible();
    const img = previewDialog.getByRole('img', { name: 'cheque-5001.png' });
    await expect(img).toBeVisible();
    expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(24);
    await previewDialog.getByRole('button', { name: 'Close' }).click();
    await expect(previewDialog).toBeHidden();

    // Also test uploading & deleting a second attachment on the saved payment page
    const paymentEvidenceSection = appPage
      .locator('section')
      .filter({ has: appPage.getByRole('heading', { level: 2, name: 'Payment evidence' }) });
    await paymentEvidenceSection.getByLabel('Document file').setInputFiles({
      name: 'temp-advice.pdf',
      mimeType: 'application/pdf',
      buffer: makeEvidencePdf('Temporary advice'),
    });
    await paymentEvidenceSection.getByRole('button', { name: 'Upload document' }).click();
    await expect(paymentEvidence.getByText('temp-advice.pdf')).toBeVisible();
    await paymentEvidence.getByRole('button', { name: 'Delete temp-advice.pdf' }).click();
    await expect(paymentEvidence.getByText('temp-advice.pdf')).toHaveCount(0);

    // 2. Second supplier payment on SAME HDFC bank account with CHQ-5001 triggers duplicate warning
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: /Shree Cement Traders/ }).click();
    await appPage
      .getByRole('button', { name: `Pay ${bill2.supplierInvoiceNumber} in full` })
      .click();
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: hdfc.ledgerName }).click();
    await appPage.getByLabel(/^Cheque number/).fill('chq-5001');
    await appPage.getByLabel('Bank reference').fill('UTR-HDFC-02');

    const dupAlert = appPage.getByRole('alert', { name: 'Duplicate cheque number warning' });
    await expect(dupAlert).toBeVisible();
    await expect(dupAlert).toContainText('CHQ-5001');
    await expect(dupAlert).toContainText(firstPaymentVoucher);

    // Clicking Record payment before confirming duplicate is blocked
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(
      appPage.getByText('Tick the confirmation box above to record a duplicate cheque number.'),
    ).toBeVisible();

    // Tick confirmation checkbox and record anyway
    await dupAlert
      .getByRole('checkbox', { name: 'Record anyway despite duplicate cheque number' })
      .check();
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();

    // 3. Same cheque number CHQ-5001 on ICICI Savings Account does NOT warn as duplicate
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: /Shree Cement Traders/ }).click();
    await appPage
      .getByRole('button', { name: `Pay ${bill3.supplierInvoiceNumber} in full` })
      .click();
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: icici.ledgerName }).click();
    await appPage.getByLabel(/^Cheque number/).fill('CHQ-5001');
    await appPage.getByLabel('Bank reference').fill('UTR-ICICI-01');
    await expect(
      appPage.getByRole('alert', { name: 'Duplicate cheque number warning' }),
    ).toHaveCount(0);
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();

    // 4. Customer receipt cheque validation, bank reference, cheque date, evidence & duplicate warning
    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New customer receipt' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: 'Customer', exact: true }).click();
    await appPage.getByRole('option', { name: /Shree Developers/ }).click();
    await appPage
      .getByRole('button', { name: `Receive ${invoice1.invoiceNumber} in full` })
      .click();
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Receive into/ }).click();
    await appPage.getByRole('option', { name: hdfc.ledgerName }).click();

    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(appPage.getByText('Enter the cheque number.')).toBeVisible();

    await appPage.getByLabel(/^Cheque number/).fill('CHQ-R-901');
    await setDatePicker(appPage, 'Cheque date', today);
    await appPage.getByLabel('Bank reference').fill('DEP-HDFC-901');
    await appPage
      .getByRole('region', { name: 'Evidence / attachment' })
      .getByLabel('Evidence file')
      .setInputFiles({
        name: 'deposit-901.pdf',
        mimeType: 'application/pdf',
        buffer: makeEvidencePdf('Cheque deposit slip CHQ-R-901'),
      });
    await appPage.getByRole('button', { name: 'Record receipt' }).click();

    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();
    await expect(appPage.getByLabel('Cheque number')).toHaveText('CHQ-R-901');
    await expect(appPage.getByLabel('Cheque date')).toHaveText(formatIsoDate(today));
    await expect(appPage.getByLabel('Bank reference')).toHaveText('DEP-HDFC-901');
    const receiptEvidence = appPage.getByRole('table', { name: 'Receipt evidence' });
    await expect(receiptEvidence.getByText('deposit-901.pdf')).toBeVisible();
    await receiptEvidence.getByRole('button', { name: 'View deposit-901.pdf' }).click();
    const pdfPreview = appPage.getByRole('dialog', { name: 'deposit-901.pdf' });
    await expect(pdfPreview).toBeVisible();
    await expect(pdfPreview.getByText('PDF document')).toBeVisible();
    await pdfPreview.getByRole('button', { name: 'Close' }).click();

    // Second receipt on same HDFC account with CHQ-R-901 warns duplicate
    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await appPage.getByRole('combobox', { name: 'Customer', exact: true }).click();
    await appPage.getByRole('option', { name: /Shree Developers/ }).click();
    await appPage
      .getByRole('button', { name: `Receive ${invoice2.invoiceNumber} in full` })
      .click();
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Receive into/ }).click();
    await appPage.getByRole('option', { name: hdfc.ledgerName }).click();
    await appPage.getByLabel(/^Cheque number/).fill('CHQ-R-901');

    const rcptDupAlert = appPage.getByRole('alert', { name: 'Duplicate cheque number warning' });
    await expect(rcptDupAlert).toBeVisible();
    await expect(rcptDupAlert).toContainText('CHQ-R-901');
    await rcptDupAlert
      .getByRole('checkbox', { name: 'Record anyway despite duplicate cheque number' })
      .check();
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();

    // 5. Cheque register verification (summary, duplicate badges, filters, drill-down)
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');
    await appPage.getByRole('button', { name: 'Cheque register' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Cheque register' })).toBeVisible();

    await expect(appPage.getByLabel('Total cheques')).toHaveText('5');
    await expect(appPage.getByLabel('Issued cheques')).toHaveText(rupees(80_000));
    await expect(appPage.getByLabel('Received cheques')).toHaveText(rupees(110_000));
    await expect(appPage.getByLabel('Duplicate flags')).toHaveText('4');

    const grid = appPage.getByRole('grid', { name: 'Cheque register' });
    await expect(grid.getByRole('row')).toHaveCount(6); // header + 5 rows
    const firstPaymentRow = grid.getByRole('row', { name: new RegExp(firstPaymentVoucher) });
    await expect(firstPaymentRow).toContainText('CHQ-5001');
    await expect(firstPaymentRow).toContainText('UTR-HDFC-01');
    await expect(firstPaymentRow).toContainText('1 file');
    await expect(firstPaymentRow).toContainText('Duplicate (2)');

    const iciciRow = grid.getByRole('row', { name: /UTR-ICICI-01/ });
    await expect(iciciRow).toContainText('CHQ-5001');
    await expect(iciciRow).not.toContainText('Duplicate');

    // Filter: Duplicates only
    await appPage.getByRole('switch', { name: 'Duplicates only' }).click();
    await expect(grid.getByRole('row')).toHaveCount(5); // header + 4 duplicate rows
    await appPage.getByRole('switch', { name: 'Duplicates only' }).click();

    // Filter: Direction = Received
    await appPage.getByRole('combobox', { name: 'Direction' }).click();
    await appPage.getByRole('option', { name: 'Received', exact: true }).click();
    await expect(grid.getByRole('row')).toHaveCount(3); // header + 2 receipts
    await expect(appPage.getByLabel('Total cheques')).toHaveText('2');

    // Clear and filter by Account = ICICI Savings Account
    await appPage.getByRole('button', { name: 'Clear' }).click();
    await expect(grid.getByRole('row')).toHaveCount(6);
    await appPage.getByRole('combobox', { name: 'Account / Ledger' }).click();
    await appPage.getByRole('option', { name: 'ICICI Savings Account' }).click();
    await expect(grid.getByRole('row')).toHaveCount(2);
    await expect(grid.getByRole('row', { name: /UTR-ICICI-01/ })).toBeVisible();

    // Clear and search by bank reference, then drill down to payment
    await appPage.getByRole('button', { name: 'Clear' }).click();
    await appPage.getByLabel('Search').fill('UTR-HDFC-01');
    await expect(grid.getByRole('row')).toHaveCount(2);
    await grid.getByRole('link', { name: firstPaymentVoucher }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Payment ${firstPaymentVoucher}` }),
    ).toBeVisible();

    // 6. Verify Supplier payments, Customer receipts, and BankAccountPage surface the new references
    await openSection(appPage, company, 'Supplier payments');
    const paymentsGrid = appPage.getByRole('grid', { name: 'Payments' });
    const firstPayRow = paymentsGrid.getByRole('row', { name: new RegExp(firstPaymentVoucher) });
    await expect(firstPayRow).toContainText('CHQ-5001');
    await expect(firstPayRow).toContainText('UTR-HDFC-01');
    await expect(firstPayRow).toContainText('1 file');

    await openSection(appPage, company, 'Customer receipts');
    const receiptsGrid = appPage.getByRole('grid', { name: 'Receipts' });
    const firstRcptRow = receiptsGrid.getByRole('row', { name: /DEP-HDFC-901/ });
    await expect(firstRcptRow).toContainText('CHQ-R-901');
    await expect(firstRcptRow).toContainText('1 file');

    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');
    await appPage
      .getByRole('grid', { name: 'Cash and bank accounts' })
      .getByRole('row', { name: /HDFC Current Account/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();
    const txGrid = appPage.getByRole('grid', { name: 'Account transactions' });
    await expect(txGrid.getByRole('row', { name: new RegExp(firstPaymentVoucher) })).toContainText(
      'Bank ref UTR-HDFC-01',
    );
    await expect(txGrid.getByRole('row', { name: /DEP-HDFC-901/ })).toContainText('CHQ-R-901');
  });
});
