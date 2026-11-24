import { describe, expect, it } from 'vitest';
import type { AgeingReport } from './ageing';
import type { BalanceSheet } from './balance-sheet';
import type { Bill } from './bill';
import type { CompanyCashFlowReport } from './cash-flow';
import type { ExpenseClaim } from './claim';
import {
  DOCUMENT_TEMPLATE_TYPES,
  buildLogoDataUrl,
  defaultDocumentTemplate,
  encodeBase64Bytes,
} from './document-template';
import { buildTestPng, unwrapZlibStored, wrapZlibStored } from './document-template.test';
import type { ExpenseReport } from './expense-report';
import type { FinancialYear } from './financial-year';
import type { Invoice } from './invoice';
import type { Ledger, LedgerStatement } from './ledger';
import type { TrialBalance } from './opening-balance';
import type { ProfitLoss } from './profit-loss';
import { buildEmptyProjectReportPack, type ProjectReportPack } from './project-report';
import {
  billToDocumentPdf,
  claimToDocumentPdf,
  documentTemplateToPdfTemplate,
  invoiceToDocumentPdf,
  sampleDocumentPdf,
  serializeReportExport,
  voucherToDocumentPdf,
} from './report-export';
import { parseCsv, parseXlsx } from './spreadsheet';
import type { Voucher } from './voucher';

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

const company = {
  code: 'ACME',
  legalName: 'Acme Constructions Private Limited',
  addressLine1: '12 MG Road',
  addressLine2: 'Camp',
  city: 'Pune',
  stateCode: '27',
  pincode: '411001',
  gstin: '27AAACA1234F1Z5',
  pan: 'AAACA1234F',
  contactEmail: 'accounts@acme.test',
  contactPhone: '9876543210',
};

const year: FinancialYear = {
  id: 'fy-1',
  companyId: 'co-1',
  label: 'FY 2026-27',
  startDate: '2026-04-01',
  endDate: '2027-03-31',
  status: 'open',
  closedBy: null,
  closedAt: null,
  closingVoucher: null,
  periods: [
    {
      id: 'per-oct',
      periodNo: 7,
      label: 'Oct 2026',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      status: 'open',
    },
  ],
  createdAt: '2026-04-01T00:00:00Z',
};

describe('report-export serializers', () => {
  it('serializes Trial Balance consistently to CSV, XLSX, and PDF', () => {
    const report: TrialBalance = {
      year,
      period: null,
      from: '2026-04-01',
      to: '2027-03-31',
      rows: [
        {
          ledgerId: 'l-cash',
          ledgerName: 'Head Office Cash',
          groupName: 'Cash-in-Hand',
          nature: 'asset',
          openingPaise: 10_000_000,
          debitPaise: 5_000_000,
          creditPaise: 2_000_000,
          closingPaise: 13_000_000,
        },
        {
          ledgerId: 'l-cap',
          ledgerName: 'Owner Capital',
          groupName: 'Capital Account',
          nature: 'equity',
          openingPaise: -10_000_000,
          debitPaise: 0,
          creditPaise: 3_000_000,
          closingPaise: -13_000_000,
        },
      ],
    };

    const csv = serializeReportExport({ kind: 'trial-balance', company, report }, 'csv');
    expect(csv.filename).toBe('trial-balance-ACME-2026-04-01-to-2027-03-31.csv');
    expect(csv.contentType).toBe('text/csv; charset=utf-8');
    const csvRows = parseCsv(csv.bytes);
    const csvFlat = csvRows.map((r) => r.join('|')).join('\n');
    expect(csvFlat).toContain(
      'Head Office Cash|Cash-in-Hand|Asset|100000.00|50000.00|20000.00|130000.00',
    );
    expect(csvFlat).toContain('Closing Totals||||130000.00|130000.00|');

    const xlsx = serializeReportExport({ kind: 'trial-balance', company, report }, 'xlsx');
    expect(xlsx.filename).toBe('trial-balance-ACME-2026-04-01-to-2027-03-31.xlsx');
    const workbook = parseXlsx(xlsx.bytes);
    expect(workbook.sheets).toHaveLength(1);
    expect(
      workbook.sheets[0]!.rows.some((r) => r[0] === 'Head Office Cash' && r[6] === '130000'),
    ).toBe(true);
    expect(
      workbook.sheets[0]!.rows.some(
        (r) => r[0] === 'Closing Totals' && r[4] === '130000' && r[5] === '130000',
      ),
    ).toBe(true);

    const pdf = serializeReportExport({ kind: 'trial-balance', company, report }, 'pdf');
    expect(pdf.filename).toBe('trial-balance-ACME-2026-04-01-to-2027-03-31.pdf');
    expect(pdf.contentType).toBe('application/pdf');
    const pdfText = bytesToLatin1(pdf.bytes);
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('Trial Balance');
    expect(pdfText).toContain('Head Office Cash');
    expect(pdfText).toContain('INR 1,30,000.00 Dr');
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('serializes Profit & Loss, Balance Sheet, General Ledger, Ageing, Expense, Project, and Cash Flow across CSV, XLSX, and PDF', () => {
    const pl: ProfitLoss = {
      year,
      period: null,
      range: { label: 'FY 2026-27', from: '2026-04-01', to: '2027-03-31' },
      comparison: null,
      income: {
        rows: [
          {
            ledgerId: 'l-rev',
            ledgerName: 'Contract Revenue',
            groupName: 'Direct Incomes',
            amountPaise: 50_000_000,
            comparePaise: null,
          },
        ],
        totalPaise: 50_000_000,
        compareTotalPaise: null,
      },
      expenses: {
        rows: [
          {
            ledgerId: 'l-mat',
            ledgerName: 'Steel Purchase',
            groupName: 'Direct Expenses',
            amountPaise: 30_000_000,
            comparePaise: null,
          },
        ],
        totalPaise: 30_000_000,
        compareTotalPaise: null,
      },
      netPaise: 20_000_000,
      compareNetPaise: null,
    };

    const bs: BalanceSheet = {
      asAt: '2026-10-31',
      yearLabel: 'FY 2026-27',
      yearStart: '2026-04-01',
      assets: {
        rows: [
          {
            id: 'l-cash',
            ledgerId: 'l-cash',
            name: 'Bank HDFC',
            groupName: 'Bank Accounts',
            amountPaise: 25_000_000,
          },
        ],
        totalPaise: 25_000_000,
      },
      liabilities: {
        rows: [
          {
            id: 'l-ap',
            ledgerId: 'l-ap',
            name: 'Trade Payables',
            groupName: 'Sundry Creditors',
            amountPaise: 5_000_000,
          },
        ],
        totalPaise: 5_000_000,
      },
      equity: {
        rows: [
          {
            id: 'current-profit',
            ledgerId: null,
            name: 'Profit for the current year',
            groupName: 'Reserves and surplus',
            amountPaise: 20_000_000,
          },
        ],
        totalPaise: 20_000_000,
      },
      currentProfitPaise: 20_000_000,
      broughtForwardPaise: 0,
      liabilitiesAndEquityPaise: 25_000_000,
      balanced: true,
    };

    const ledger: Pick<Ledger, 'id' | 'name' | 'nature'> = {
      id: 'l-cash',
      name: 'Bank HDFC',
      nature: 'asset',
    };
    const statement: LedgerStatement = {
      from: '2026-10-01',
      to: '2026-10-31',
      filter: null,
      openingPaise: 10_000_000,
      closingPaise: 15_000_000,
      entries: [
        {
          voucherId: 'v-1',
          lineNo: 1,
          voucherNumber: 'RV/26-27/0001',
          voucherType: 'receipt',
          voucherDate: '2026-10-15',
          narration: 'Client mobilization receipt',
          debitPaise: 5_000_000,
          creditPaise: 0,
          balancePaise: 15_000_000,
          dimensions: {},
          tags: [],
        },
      ],
    };

    const ageing: AgeingReport = {
      asAt: '2026-10-31',
      projectId: null,
      projectLabel: null,
      payables: {
        totals: {
          currentPaise: 1_000_000,
          days1To30Paise: 0,
          days31To60Paise: 0,
          days61To90Paise: 0,
          daysOver90Paise: 0,
          totalPaise: 1_000_000,
        },
        overduePaise: 0,
        parties: [],
        documents: [],
      },
      receivables: {
        totals: {
          currentPaise: 2_000_000,
          days1To30Paise: 0,
          days31To60Paise: 0,
          days61To90Paise: 0,
          daysOver90Paise: 0,
          totalPaise: 2_000_000,
        },
        overduePaise: 0,
        parties: [],
        documents: [],
        unallocatedReceiptsPaise: 0,
      },
    };

    const expenseReport: ExpenseReport = {
      filters: {
        periodId: null,
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        employeeId: null,
        categoryId: null,
        projectId: null,
        siteId: null,
        status: null,
      },
      periodLabel: 'Oct 2026',
      totals: {
        officeExpenseTotalPaise: 500_000,
        officeExpenseCount: 1,
        tadaClaimTotalPaise: 0,
        tadaClaimCount: 0,
        advanceIssuedPaise: 0,
        advanceSettledPaise: 0,
        advanceOutstandingPaise: 0,
        advanceCount: 0,
        reimbursementPaidPaise: 0,
        reimbursementPayablePaise: 0,
        reimbursementCount: 0,
        pettyCashExpensePaise: 0,
        pettyCashReplenishmentPaise: 0,
        pettyCashAdjustmentPaise: 0,
        pettyCashVoucherCount: 0,
      },
      officeExpenses: { totalPaise: 500_000, byCategory: [], rows: [] },
      tadaClaims: { totalPaise: 0, rows: [] },
      advances: { issuedPaise: 0, settledPaise: 0, outstandingPaise: 0, rows: [] },
      reimbursements: { paidPaise: 0, payablePaise: 0, rows: [] },
      pettyCash: { expensePaise: 0, replenishmentPaise: 0, adjustmentPaise: 0, rows: [] },
    };

    const emptyPack = buildEmptyProjectReportPack({ projectId: 'p-1' }, 'All dates');
    const projectReport: ProjectReportPack = {
      ...emptyPack,
      project: {
        id: 'p-1',
        code: 'PRJ-01',
        name: 'Metro Viaduct',
        status: 'active',
        clientId: null,
        clientName: null,
        managerName: null,
        location: 'Pune',
        startDate: null,
        endDate: null,
        contractValuePaise: 100_000_000,
        approvedVariationsPaise: 0,
        effectiveContractValuePaise: 100_000_000,
        totalBudgetPaise: 80_000_000,
        sites: [],
      },
    };

    const cashFlow: CompanyCashFlowReport = {
      company: { id: 'co-1', code: 'ACME', legalName: company.legalName, status: 'active' },
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      incomePaise: 50_000_000,
      expensesPaise: 30_000_000,
      netProfitPaise: 20_000_000,
      operating: { key: 'operating', title: 'Operating activities', lines: [], totalPaise: 20_000_000 },
      investing: { key: 'investing', title: 'Investing activities', lines: [], totalPaise: 0 },
      financing: { key: 'financing', title: 'Financing activities', lines: [], totalPaise: 0 },
      operatingCashFlowPaise: 20_000_000,
      investingCashFlowPaise: 0,
      financingCashFlowPaise: 0,
      netCashMovementPaise: 20_000_000,
      openingCashAndBankPaise: 5_000_000,
      closingCashAndBankPaise: 25_000_000,
      cashBalanceChangePaise: 20_000_000,
      discrepancyPaise: 0,
      reconciled: true,
      cashAccounts: [],
      warnings: [],
    };

    const payloads = [
      { kind: 'profit-and-loss' as const, company, report: pl },
      { kind: 'balance-sheet' as const, company, report: bs },
      { kind: 'general-ledger' as const, company, ledger, statement },
      { kind: 'ageing' as const, company, report: ageing },
      { kind: 'expense-reports' as const, company, report: expenseReport },
      { kind: 'project-reports' as const, company, report: projectReport },
      { kind: 'cash-flow' as const, company, report: cashFlow },
    ];

    for (const payload of payloads) {
      for (const fmt of ['csv', 'xlsx', 'pdf'] as const) {
        const res = serializeReportExport(payload, fmt);
        expect(res.filename.endsWith(`.${fmt}`)).toBe(true);
        expect(res.bytes.length).toBeGreaterThan(50);
        if (fmt === 'pdf') {
          const text = bytesToLatin1(res.bytes);
          expect(text.startsWith('%PDF-1.4\n')).toBe(true);
          expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
        } else if (fmt === 'xlsx') {
          const wb = parseXlsx(res.bytes);
          expect(wb.sheets.length).toBeGreaterThanOrEqual(1);
        } else {
          const parsed = parseCsv(res.bytes);
          expect(parsed.length).toBeGreaterThan(2);
        }
      }
    }
  });

  it('builds printable document PDFs for Invoice, Bill, and Voucher', () => {
    const invoice: Invoice = {
      id: 'inv-1',
      invoiceNumber: 'INV-00001',
      partyId: 'party-1',
      partyName: 'CUS-01 · Metro Rail',
      customerGstin: '27AAACM9876E1Z2',
      companyGstin: '27AAACA1234F1Z5',
      placeOfSupply: '27',
      interState: false,
      invoiceDate: '2026-10-15',
      dueDate: '2026-11-14',
      projectId: 'p-1',
      projectName: 'PRJ-01 · Viaduct',
      siteId: null,
      siteName: null,
      status: 'posted',
      narration: 'RA Bill #1',
      retentionRateBp: 0,
      retentionReleaseDate: null,
      retentionLedgerId: null,
      retentionLedgerName: null,
      subtotalPaise: 10_000_000,
      cgstPaise: 900_000,
      sgstPaise: 900_000,
      igstPaise: 0,
      taxPaise: 1_800_000,
      totalPaise: 11_800_000,
      retentionPaise: 0,
      retentionReleasedPaise: 0,
      receivedPaise: 0,
      creditNotePaise: 0,
      nettedPaise: 0,
      lines: [
        {
          lineNo: 1,
          description: 'Pier foundation concrete',
          ledgerId: 'l-rev',
          ledgerName: 'Contract Revenue',
          quantityMilli: 1_000,
          ratePaise: 10_000_000,
          taxRate: 18,
          amountPaise: 10_000_000,
          taxPaise: 1_800_000,
        },
      ],
      createdAt: '2026-10-15T00:00:00Z',
      approval: null,
      voucher: { id: 'v-1', number: 'JV/26-27/0001' },
      receipts: [],
      creditNotes: [],
      retentionReleases: [],
      nettings: [],
    };

    const invPdf = invoiceToDocumentPdf(invoice, company);
    expect(invPdf.filename).toBe('invoice-INV-00001.pdf');
    const invText = bytesToLatin1(invPdf.bytes);
    expect(invText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(invText).toContain('INV-00001');
    expect(invText).toContain('INR 1,18,000.00');

    const bill: Bill = {
      id: 'bill-1',
      partyId: 'party-2',
      partyName: 'SUP-01 · Steel Traders',
      supplierInvoiceNumber: 'ST/26-27/101',
      invoiceDate: '2026-10-12',
      dueDate: '2026-11-11',
      status: 'posted',
      subtotalPaise: 5_000_000,
      cgstPaise: 450_000,
      sgstPaise: 450_000,
      igstPaise: 0,
      taxPaise: 900_000,
      totalPaise: 5_900_000,
      tdsSection: '194C',
      tdsRateBp: 200,
      tdsPaise: 100_000,
      deductionsPaise: 0,
      deductions: {
        advanceRecoveryPaise: 0,
        retentionPaise: 0,
        recoveryPaise: 0,
        otherDeductionPaise: 0,
        otherDeductionNote: '',
      },
      paidPaise: 0,
      debitNotePaise: 0,
      nettedPaise: 0,
      narration: 'TMT Steel supply',
      placeOfSupply: '27',
      interState: false,
      inputTaxEligible: true,
      inputTaxIneligibleReason: '',
      supplierGstin: '27AAACS1234F1Z5',
      companyGstin: '27AAACA1234F1Z5',
      recurringBillId: null,
      createdAt: '2026-10-12T00:00:00Z',
      approval: null,
      voucher: { id: 'v-2', number: 'JV/26-27/0002' },
      payments: [],
      debitNotes: [],
      retentionReleases: [],
      nettings: [],
      lines: [
        {
          lineNo: 1,
          description: 'TMT Bars 16mm',
          ledgerId: 'l-exp',
          ledgerName: 'Material Purchase',
          quantityMilli: 1_000,
          ratePaise: 5_000_000,
          taxRate: 18,
          amountPaise: 5_000_000,
          taxPaise: 900_000,
          projectId: null,
          siteId: null,
        },
      ],
    };

    const billPdf = billToDocumentPdf(bill, company);
    expect(billPdf.filename).toBe('bill-ST_26-27_101.pdf');
    const billText = bytesToLatin1(billPdf.bytes);
    expect(billText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(billText).toContain('ST/26-27/101');
    expect(billText).toContain('INR 58,000.00');

    const voucher: Voucher = {
      id: 'v-3',
      type: 'journal',
      status: 'posted',
      number: 'JV/26-27/0003',
      voucherDate: '2026-10-18',
      narration: 'Site petty expenses journal',
      totalPaise: 250_000,
      postedAt: '2026-10-18T10:00:00Z',
      reversalOf: null,
      reversedBy: null,
      lateEntry: null,
      approval: null,
      lines: [
        {
          lineNo: 1,
          ledgerId: 'l-1',
          ledgerName: 'Site Expenses',
          debitPaise: 250_000,
          creditPaise: 0,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
        {
          lineNo: 2,
          ledgerId: 'l-2',
          ledgerName: 'Cash-in-Hand',
          debitPaise: 0,
          creditPaise: 250_000,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
      ],
    };

    const voucherPdf = voucherToDocumentPdf(voucher, company);
    expect(voucherPdf.filename).toBe('voucher-JV_26-27_0003.pdf');
    const voucherText = bytesToLatin1(voucherPdf.bytes);
    expect(voucherText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(voucherText).toContain('JV/26-27/0003');
    expect(voucherText).toContain('INR 2,500.00');
  });

  it('builds Expense Claim PDF, applies saved document templates, and generates sample PDFs for all 5 types', () => {
    const pngBytes = buildTestPng(32, 16, true);
    const customTemplate = {
      ...defaultDocumentTemplate('expense_claim', 'co-1'),
      configured: true,
      title: 'Site Travel Claim',
      logoFileName: 'logo.png',
      logoContentType: 'image/png',
      logoDataUrl: buildLogoDataUrl('image/png', encodeBase64Bytes(pngBytes)),
      termsAndConditions: 'Receipts audited by Accounts.',
      footerNote: 'Acme Finance Dept',
    };
    const claim: ExpenseClaim = {
      id: 'clm-1',
      companyId: 'co-1',
      claimNumber: 'CLM-00001',
      employeeId: 'emp-1',
      employeeCode: 'EMP01',
      employeeName: 'Anil Sharma',
      employeeGradeId: null,
      employeeGradeCode: null,
      employeeGradeName: null,
      method: 'actual',
      fromDate: '2026-10-10',
      toDate: '2026-10-12',
      purpose: 'Site inspection',
      origin: 'Pune',
      destination: 'Nashik',
      departmentId: null,
      departmentName: null,
      projectId: 'p-1',
      projectName: 'PRJ-01 · Highway',
      siteId: null,
      siteName: null,
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      totalPaise: 450_000,
      advanceAppliedPaise: 0,
      lineCount: 1,
      missingReceiptCount: 0,
      status: 'posted',
      voucher: { id: 'v-9', number: 'JV/26-27/0009', type: 'journal', voucherDate: '2026-10-12' },
      settlementVoucher: null,
      narration: 'Monthly site travel',
      distanceKmMilli: 0,
      daysMilli: 0,
      perKmRatePaise: 0,
      dailyAllowancePaise: 0,
      kmAllowancePaise: 0,
      dailyAllowanceTotalPaise: 0,
      lines: [
        {
          id: 'cl-1',
          lineNo: 1,
          expenseDate: '2026-10-11',
          lineType: 'taxi',
          description: 'Cab hire Pune to Nashik',
          amountPaise: 450_000,
          ledgerId: 'l-travel',
          ledgerName: 'Travel Expenses',
          receiptAttachmentId: null,
          receiptFileName: null,
          receiptContentType: null,
          receiptSizeBytes: null,
          missingReceipt: false,
        },
      ],
      missingReceiptLineNos: [],
      paidFromLedgerId: null,
      paidFromLedgerName: null,
      paidFromLedgerNature: null,
      settledFromLedgerId: null,
      settledFromLedgerName: null,
      settlementDate: null,
      settlementMode: null,
      settlementReference: '',
      settledAt: null,
      advanceSettlement: null,
      approval: null,
      createdAt: '2026-10-12T00:00:00Z',
      updatedAt: '2026-10-12T00:00:00Z',
    };

    const claimPdf = claimToDocumentPdf(claim, company, {
      template: documentTemplateToPdfTemplate(customTemplate, {
        inflateZlib: unwrapZlibStored,
        deflateZlib: wrapZlibStored,
      }),
    });
    expect(claimPdf.filename).toBe('claim-CLM-00001.pdf');
    const claimText = bytesToLatin1(claimPdf.bytes);
    expect(claimText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(claimText).toContain('Site Travel Claim');
    expect(claimText).toContain('CLM-00001');
    expect(claimText).toContain('Receipts audited by Accounts.');
    expect(claimText).toContain('/Subtype /Image');
    expect(claimText).toContain('/Im1 Do');

    for (const docType of DOCUMENT_TEMPLATE_TYPES) {
      const tpl = {
        ...defaultDocumentTemplate(docType, 'co-1'),
        configured: true,
        title: `Custom ${docType}`,
        termsAndConditions: `Terms for ${docType}`,
      };
      const sample = sampleDocumentPdf(docType, company, tpl, {
        inflateZlib: unwrapZlibStored,
        deflateZlib: wrapZlibStored,
      });
      const sampleText = bytesToLatin1(sample.bytes);
      expect(sampleText.startsWith('%PDF-1.4\n')).toBe(true);
      expect(sampleText).toContain(`Custom ${docType}`);
      expect(sampleText).toContain(`Terms for ${docType}`);
    }
  });
});
