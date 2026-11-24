import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import type { APIRequestContext, Download, Page } from '@playwright/test';
import {
  financialYearDates,
  financialYearStartFor,
  parseCsv,
  parseXlsx,
  todayInIndia,
  trialBalanceTotals,
  type Bill,
  type Company,
  type CompanyAuditEntry,
  type Invoice,
  type Ledger,
  type Party,
  type TrialBalance,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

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
  await expect(
    page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
  ).toBeVisible();
}

async function readDownloadBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  return readFile(filePath!);
}

async function approveIfPending(
  approverApi: APIRequestContext,
  companyId: string,
  documentType: 'bill' | 'invoice' | 'voucher',
  documentId: string,
) {
  const listRes = await approverApi.get(`/api/c/${companyId}/approvals`);
  expect(listRes.ok()).toBe(true);
  const requests = (await listRes.json()) as Array<{
    id: string;
    documentType: string;
    documentId: string;
    status: string;
  }>;
  const pending = requests.find(
    (item) =>
      item.documentType === documentType &&
      item.documentId === documentId &&
      item.status === 'pending',
  );
  if (!pending) return;
  const decideRes = await approverApi.post(`/api/c/${companyId}/approvals/${pending.id}/decisions`, {
    data: { decision: 'approve', comment: '' },
  });
  expect(decideRes.ok()).toBe(true);
}

test.describe('F7.06 Export and print', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let cashierApi: APIRequestContext;
  let pmApi: APIRequestContext;

  let accountant: TestUser;
  let cashier: TestUser;
  let projectManager: TestUser;

  let company: Company;
  let voucher: Voucher;
  let bill: Bill;
  let invoice: Invoice;
  let supplierParty: Party;
  let customerParty: Party;
  let trialBalance: TrialBalance;

  let expenseLedger: Ledger;
  let bankLedger: Ledger;
  let receivableLedger: Ledger;
  let revenueLedger: Ledger;

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('exp-owner', { owner: true });
    ownerApi = await loginApi(playwright.request, owner);
    company = await createCompanyViaApi(ownerApi, 'Export Print Builders');

    accountant = createUser('exp-accountant');
    cashier = createUser('exp-cashier');
    projectManager = createUser('exp-pm');
    grantCompany(accountant.email, company.code, 'accountant');
    grantCompany(cashier.email, company.code, 'cashier');
    grantCompany(projectManager.email, company.code, 'project_manager');

    accountantApi = await loginApi(playwright.request, accountant);
    cashierApi = await loginApi(playwright.request, cashier);
    pmApi = await loginApi(playwright.request, projectManager);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    bankLedger = await createLedger(`Project Bank ${randomDigits(4)}`, 'asset');
    receivableLedger = await createLedger(`Trade Receivables ${randomDigits(4)}`, 'asset');
    const inputGstLedger = await createLedger(`Input GST ${randomDigits(4)}`, 'asset');
    const payableLedger = await createLedger(`Trade Payables ${randomDigits(4)}`, 'liability');
    const outputGstLedger = await createLedger(`Output GST ${randomDigits(4)}`, 'liability');
    revenueLedger = await createLedger(`Contract Revenue ${randomDigits(4)}`, 'income');
    expenseLedger = await createLedger(`Steel & Cement Expense ${randomDigits(4)}`, 'expense');

    const createParty = async (
      name: string,
      code: string,
      type: 'supplier' | 'customer',
    ): Promise<Party> => {
      const res = await ownerApi.post(`/api/c/${company.id}/parties`, {
        data: {
          code,
          name,
          type,
          contactName: 'Site Contact',
          phone: '9876543210',
          email: '',
          address: '42 Outer Ring Road, Bengaluru',
          stateCode: company.stateCode || '29',
          pincode: '560037',
          pan: '',
          gstin: '',
          paymentTermsDays: 15,
          creditLimitPaise: null,
          allowDuplicate: true,
        },
      });
      expect(res.status()).toBe(201);
      return (await res.json()) as Party;
    };

    supplierParty = await createParty(
      `Apex Concrete Suppliers ${randomDigits(4)}`,
      `SUP${randomDigits(4)}`,
      'supplier',
    );
    customerParty = await createParty(
      `Metro Civic Corp ${randomDigits(4)}`,
      `CUS${randomDigits(4)}`,
      'customer',
    );

    const today = todayInIndia();
    const yearDates = financialYearDates(financialYearStartFor(today, 4), 4);
    const docDate = yearDates.startDate;
    const dueDate = `${docDate.slice(0, 8)}20`;

    // 1. Create and post a journal voucher (INR 1,00,000.00).
    const voucherRes = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: docDate,
        narration: 'Site steel procurement journal entry',
        lines: [
          { ledgerId: expenseLedger.id, debitPaise: 10_000_000, creditPaise: 0 },
          { ledgerId: bankLedger.id, debitPaise: 0, creditPaise: 10_000_000 },
        ],
      },
    });
    expect(voucherRes.status()).toBe(201);
    const draftVoucher = (await voucherRes.json()) as Voucher;
    const postVoucherRes = await ownerApi.post(
      `/api/c/${company.id}/vouchers/${draftVoucher.id}/post`,
      { data: {} },
    );
    expect(postVoucherRes.ok()).toBe(true);
    voucher = (await postVoucherRes.json()) as Voucher;

    // 2. Create, submit (as Accountant), approve (as Owner), and post a supplier bill (INR 50,000 + 18% GST = INR 59,000).
    const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplierParty.id,
        supplierInvoiceNumber: `SUP-BILL-${randomDigits(4)}`,
        invoiceDate: docDate,
        dueDate,
        narration: 'Ready-mix concrete batch delivery',
        lines: [
          {
            description: 'M30 Ready-Mix Concrete',
            ledgerId: expenseLedger.id,
            quantityMilli: 1000,
            ratePaise: 5_000_000,
            taxRate: 18,
          },
        ],
        allowDuplicate: true,
      },
    });
    expect(billRes.status()).toBe(201);
    const draftBill = (await billRes.json()) as Bill;
    const submitBillRes = await accountantApi.post(`/api/c/${company.id}/bills/${draftBill.id}/submit`);
    expect(submitBillRes.ok()).toBe(true);
    const submittedBill = (await submitBillRes.json()) as Bill;
    if (submittedBill.status !== 'approved') {
      await approveIfPending(ownerApi, company.id, 'bill', draftBill.id);
    }
    const postBillRes = await ownerApi.post(`/api/c/${company.id}/bills/${draftBill.id}/post`, {
      data: {
        payableLedgerId: payableLedger.id,
        taxLedgerId: inputGstLedger.id,
        tdsLedgerId: null,
      },
    });
    expect(postBillRes.ok(), await postBillRes.text()).toBe(true);
    bill = (await postBillRes.json()) as Bill;

    // 3. Create, submit (as Accountant), approve (as Owner), and post a client invoice (INR 2,00,000 + 18% GST = INR 2,36,000).
    const invoiceRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: customerParty.id,
        invoiceDate: docDate,
        dueDate,
        placeOfSupply: company.stateCode || '29',
        narration: 'RA Bill 01 structural slab billing',
        lines: [
          {
            description: 'Foundation & Slab Works',
            ledgerId: revenueLedger.id,
            quantityMilli: 1000,
            ratePaise: 20_000_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(invoiceRes.status()).toBe(201);
    const draftInvoice = (await invoiceRes.json()) as Invoice;
    const submitInvRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${draftInvoice.id}/submit`,
    );
    expect(submitInvRes.ok()).toBe(true);
    const submittedInvoice = (await submitInvRes.json()) as Invoice;
    if (submittedInvoice.status !== 'approved') {
      await approveIfPending(ownerApi, company.id, 'invoice', draftInvoice.id);
    }
    const postInvRes = await ownerApi.post(`/api/c/${company.id}/invoices/${draftInvoice.id}/post`, {
      data: {
        receivableLedgerId: receivableLedger.id,
        taxLedgerId: outputGstLedger.id,
        retentionLedgerId: null,
      },
    });
    expect(postInvRes.ok(), await postInvRes.text()).toBe(true);
    invoice = (await postInvRes.json()) as Invoice;

    const tbRes = await ownerApi.get(`/api/c/${company.id}/trial-balance`);
    expect(tbRes.ok()).toBe(true);
    trialBalance = (await tbRes.json()) as TrialBalance;
  });

  test.afterAll(async () => {
    await Promise.all([
      ownerApi?.dispose(),
      accountantApi?.dispose(),
      cashierApi?.dispose(),
      pmApi?.dispose(),
    ]);
  });

  test('downloads Excel, CSV, PDF of trial balance & documents, hides export for cashier, and audits exports', async ({
    appPage,
    openRoute,
  }) => {
    const totals = trialBalanceTotals(trialBalance.rows);

    // 1. Accountant signs in and downloads Excel, CSV, and PDF of Trial Balance.
    await signIn(appPage, accountant);
    await openRoute(`/c/${company.id}/trial-balance`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
    await expect(appPage.getByText(expenseLedger.name)).toBeVisible();

    const excelBtn = appPage.getByRole('button', { name: 'Export Excel' });
    const csvBtn = appPage.getByRole('button', { name: 'Export CSV' });
    const pdfBtn = appPage.getByRole('button', { name: 'Export PDF' });
    await expect(excelBtn).toBeVisible();
    await expect(csvBtn).toBeVisible();
    await expect(pdfBtn).toBeVisible();

    // Trial Balance Excel (.xlsx)
    const xlsxDownloading = appPage.waitForEvent('download');
    await excelBtn.click();
    const xlsxDownload = await xlsxDownloading;
    expect(xlsxDownload.suggestedFilename()).toMatch(
      new RegExp(`^trial-balance-${company.code}-.*\\.xlsx$`),
    );
    const xlsxBytes = await readDownloadBytes(xlsxDownload);
    const parsedWorkbook = parseXlsx(new Uint8Array(xlsxBytes), { inflateRaw: inflateRawSync });
    expect(parsedWorkbook.sheets.length).toBeGreaterThanOrEqual(1);
    const tbSheet = parsedWorkbook.sheets.find((sheet) => sheet.name === 'Trial Balance');
    expect(tbSheet).toBeDefined();
    const xlsxText = tbSheet!.rows.map((row) => row.join(' | ')).join('\n');
    expect(xlsxText).toContain(company.legalName);
    expect(xlsxText).toContain(expenseLedger.name);
    expect(xlsxText).toContain(revenueLedger.name);
    expect(xlsxText).toContain(bankLedger.name);
    const closingRowXlsx = tbSheet!.rows.find((row) => row[0] === 'Closing Totals');
    expect(closingRowXlsx).toBeDefined();
    expect(Number(closingRowXlsx![4])).toBe(Number((totals.closingDebit / 100).toFixed(2)));
    expect(Number(closingRowXlsx![5])).toBe(Number((totals.closingCredit / 100).toFixed(2)));

    // Trial Balance CSV (.csv)
    const csvDownloading = appPage.waitForEvent('download');
    await csvBtn.click();
    const csvDownload = await csvDownloading;
    expect(csvDownload.suggestedFilename()).toMatch(
      new RegExp(`^trial-balance-${company.code}-.*\\.csv$`),
    );
    const csvBytes = await readDownloadBytes(csvDownload);
    const csvRows = parseCsv(csvBytes.toString('utf8'));
    const csvHeaderRow = csvRows.find(
      (row) => row[0] === 'Ledger' && row[1] === 'Group' && row[4] === 'Debit (INR)',
    );
    expect(csvHeaderRow).toEqual([
      'Ledger',
      'Group',
      'Nature',
      'Opening (INR)',
      'Debit (INR)',
      'Credit (INR)',
      'Closing (INR)',
    ]);
    const csvJoined = csvRows.map((row) => row.join(' | ')).join('\n');
    expect(csvJoined).toContain(expenseLedger.name);
    expect(csvJoined).toContain(revenueLedger.name);
    const closingRowCsv = csvRows.find((row) => row[0] === 'Closing Totals');
    expect(closingRowCsv).toBeDefined();
    expect(closingRowCsv![4]).toBe((totals.closingDebit / 100).toFixed(2));
    expect(closingRowCsv![5]).toBe((totals.closingCredit / 100).toFixed(2));

    // Trial Balance PDF (.pdf)
    const pdfDownloading = appPage.waitForEvent('download');
    await pdfBtn.click();
    const pdfDownload = await pdfDownloading;
    expect(pdfDownload.suggestedFilename()).toMatch(
      new RegExp(`^trial-balance-${company.code}-.*\\.pdf$`),
    );
    const tbPdfBytes = await readDownloadBytes(pdfDownload);
    const tbPdfText = tbPdfBytes.toString('latin1');
    expect(tbPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(tbPdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(tbPdfText).toContain('Trial Balance');
    expect(tbPdfText).toContain(expenseLedger.name);
    expect(tbPdfText).toContain(revenueLedger.name);
    expect(tbPdfText).toContain('INR ');

    // 2. Also export Profit & Loss and Balance Sheet PDFs.
    await openRoute(`/c/${company.id}/profit-and-loss`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Profit and loss' })).toBeVisible();
    const pnlDownloading = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Export PDF' }).click();
    const pnlPdfDownload = await pnlDownloading;
    expect(pnlPdfDownload.suggestedFilename()).toMatch(/^profit-and-loss-.*\.pdf$/);
    const pnlPdfText = (await readDownloadBytes(pnlPdfDownload)).toString('latin1');
    expect(pnlPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pnlPdfText).toContain('Profit and Loss Statement');
    expect(pnlPdfText).toContain(revenueLedger.name);

    await openRoute(`/c/${company.id}/balance-sheet`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Balance sheet' })).toBeVisible();
    const bsDownloading = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Export PDF' }).click();
    const bsPdfDownload = await bsDownloading;
    expect(bsPdfDownload.suggestedFilename()).toMatch(/^balance-sheet-.*\.pdf$/);
    const bsPdfText = (await readDownloadBytes(bsPdfDownload)).toString('latin1');
    expect(bsPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(bsPdfText).toContain('Balance Sheet');
    expect(bsPdfText).toContain(receivableLedger.name);

    // 3. Print / Download PDF on Invoice, Bill, and Voucher & verify RecordHistory logs 'export'.
    // Invoice
    await openRoute(`/c/${company.id}/invoices/${invoice.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoice.invoiceNumber}` }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Print / PDF' }).click();
    const invDialog = appPage.getByRole('dialog');
    await expect(invDialog).toBeVisible();
    await expect(invDialog).toContainText(invoice.invoiceNumber);
    await expect(invDialog).toContainText(customerParty.name);
    await appPage.evaluate(() => {
      const w = window as unknown as {
        __origPrint?: () => void;
        __printCalls?: number;
      };
      w.__origPrint = window.print;
      w.__printCalls = 0;
      window.print = () => {
        w.__printCalls = (w.__printCalls ?? 0) + 1;
      };
    });
    await invDialog.getByRole('button', { name: 'Print', exact: true }).click();
    const printCalls = await appPage.evaluate(() => {
      const w = window as unknown as {
        __origPrint?: () => void;
        __printCalls?: number;
      };
      const count = w.__printCalls ?? 0;
      if (w.__origPrint) {
        window.print = w.__origPrint;
      }
      return count;
    });
    expect(printCalls).toBe(1);

    const invPdfDownloading = appPage.waitForEvent('download');
    await invDialog.getByRole('button', { name: 'Download PDF' }).click();
    const invPdfDownload = await invPdfDownloading;
    expect(invPdfDownload.suggestedFilename()).toContain(invoice.invoiceNumber);
    const invPdfText = (await readDownloadBytes(invPdfDownload)).toString('latin1');
    expect(invPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(invPdfText).toContain(invoice.invoiceNumber);
    expect(invPdfText).toContain(customerParty.name);
    await invDialog.getByRole('button', { name: 'Close' }).click();
    await expect(invDialog).toHaveCount(0);
    await expect(appPage.getByRole('list', { name: 'History' })).toContainText(
      `Exported by ${accountant.displayName}`,
    );

    // Bill
    await openRoute(`/c/${company.id}/bills/${bill.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Print / PDF' }).click();
    const billDialog = appPage.getByRole('dialog');
    await expect(billDialog).toBeVisible();
    await expect(billDialog).toContainText(bill.supplierInvoiceNumber);
    await expect(billDialog).toContainText(supplierParty.name);
    const billPdfDownloading = appPage.waitForEvent('download');
    await billDialog.getByRole('button', { name: 'Download PDF' }).click();
    const billPdfDownload = await billPdfDownloading;
    const billPdfText = (await readDownloadBytes(billPdfDownload)).toString('latin1');
    expect(billPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(billPdfText).toContain(bill.supplierInvoiceNumber);
    expect(billPdfText).toContain(supplierParty.name);
    await billDialog.getByRole('button', { name: 'Close' }).click();
    await expect(appPage.getByRole('list', { name: 'History' })).toContainText(
      `Exported by ${accountant.displayName}`,
    );

    // Voucher
    await openRoute(`/c/${company.id}/vouchers/${voucher.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(voucher.number!) }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Print / PDF' }).click();
    const voucherDialog = appPage.getByRole('dialog');
    await expect(voucherDialog).toBeVisible();
    await expect(voucherDialog).toContainText(voucher.number!);
    const voucherPdfDownloading = appPage.waitForEvent('download');
    await voucherDialog.getByRole('button', { name: 'Download PDF' }).click();
    const voucherPdfDownload = await voucherPdfDownloading;
    const voucherPdfText = (await readDownloadBytes(voucherPdfDownload)).toString('latin1');
    expect(voucherPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(voucherPdfText).toContain(voucher.number!);
    await voucherDialog.getByRole('button', { name: 'Close' }).click();
    await expect(appPage.getByRole('list', { name: 'History' })).toContainText(
      `Exported by ${accountant.displayName}`,
    );

    // 4. Verify export audit logs via API.
    const auditRes = await accountantApi.get(`/api/c/${company.id}/audit?action=export`);
    expect(auditRes.ok()).toBe(true);
    const exportAuditEntries = (await auditRes.json()) as CompanyAuditEntry[];
    expect(exportAuditEntries.every((entry) => entry.action === 'export')).toBe(true);
    expect(
      exportAuditEntries.some(
        (entry) =>
          entry.entityType === 'report' &&
          entry.summary.includes('trial balance') &&
          entry.summary.includes('XLSX'),
      ),
    ).toBe(true);
    expect(
      exportAuditEntries.some(
        (entry) =>
          entry.entityType === 'report' &&
          entry.summary.includes('trial balance') &&
          entry.summary.includes('CSV'),
      ),
    ).toBe(true);
    expect(
      exportAuditEntries.some(
        (entry) =>
          entry.entityType === 'report' &&
          entry.summary.includes('trial balance') &&
          entry.summary.includes('PDF'),
      ),
    ).toBe(true);
    expect(
      exportAuditEntries.some(
        (entry) => entry.entityType === 'invoice' && entry.entityId === invoice.id,
      ),
    ).toBe(true);
    expect(
      exportAuditEntries.some(
        (entry) => entry.entityType === 'bill' && entry.entityId === bill.id,
      ),
    ).toBe(true);
    expect(
      exportAuditEntries.some(
        (entry) => entry.entityType === 'voucher' && entry.entityId === voucher.id,
      ),
    ).toBe(true);

    const exportAliasRes = await accountantApi.get(`/api/c/${company.id}/exports/audit`);
    expect(exportAliasRes.ok()).toBe(true);

    // 5. Verify users without accounting:export (Cashier & Project Manager) receive 403 from export APIs.
    for (const deniedApi of [cashierApi, pmApi]) {
      for (const fmt of ['xlsx', 'csv', 'pdf']) {
        const res = await deniedApi.get(
          `/api/c/${company.id}/exports/report?report=trial-balance&format=${fmt}`,
        );
        expect(res.status()).toBe(403);
      }
      const docRes = await deniedApi.get(
        `/api/c/${company.id}/exports/document?type=invoice&id=${invoice.id}`,
      );
      expect(docRes.status()).toBe(403);
    }

    // 6. Sign out Accountant and sign in as Cashier: export and Print/PDF buttons must not appear.
    await openRoute('/');
    await expect(appPage.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
    ).toBeVisible();

    await signIn(appPage, cashier);

    await openRoute(`/c/${company.id}/trial-balance`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
    await expect(appPage.getByText(expenseLedger.name)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Export Excel' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Export PDF' })).toHaveCount(0);

    await openRoute(`/c/${company.id}/profit-and-loss`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Profit and loss' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Export Excel' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Export PDF' })).toHaveCount(0);

    await openRoute(`/c/${company.id}/vouchers/${voucher.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(voucher.number!) }),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Print / PDF' })).toHaveCount(0);

    await openRoute(`/c/${company.id}/invoices/${invoice.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoice.invoiceNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Print / PDF' })).toHaveCount(0);

    await openRoute(`/c/${company.id}/bills/${bill.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Print / PDF' })).toHaveCount(0);
  });
});
