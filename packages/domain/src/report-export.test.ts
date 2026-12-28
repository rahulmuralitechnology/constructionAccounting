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
import { buildPartyLedger } from './party-ledger';
import type { ProfitLoss } from './profit-loss';
import { buildEmptyProjectReportPack, type ProjectReportPack } from './project-report';
import {
  billToDocumentPdf,
  buildClientBillSheetModel,
  claimToDocumentPdf,
  clientAccountStatementToPdf,
  clientBillSheetToXlsx,
  documentTemplateToPdfTemplate,
  invoiceToDocumentPdf,
  periodStatementToXlsx,
  projectPeriodSummaryToXlsx,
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
      operating: {
        key: 'operating',
        title: 'Operating activities',
        lines: [],
        totalPaise: 20_000_000,
      },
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

  it('serializes party-ledger exports (PDF, CSV, XLSX) with debit/credit totals and un-netted balances', () => {
    const company = { code: 'ACME', legalName: 'Acme Builders Pvt Ltd' };
    const party = {
      id: 'pty-1',
      code: 'SUB-01',
      name: 'Sai RCC Contractors',
      type: 'subcontractor' as const,
      contactName: 'Ramesh',
      phone: '9876543210',
      email: 'rcc@example.com',
      address: '42 Site Road',
      stateCode: '29',
      pincode: '560001',
    };
    const partyLedger = buildPartyLedger([
      {
        voucherId: 'v-1',
        voucherNumber: 'JV/26-27/0001',
        voucherType: 'journal',
        voucherDate: '2026-10-01',
        narration: 'RCC work bill for slab 3',
        lineNo: 1,
        ledgerName: 'Subcontractor payables',
        ledgerNature: 'liability',
        debitPaise: 0,
        creditPaise: 8_000_000,
        projectName: 'Skyline Residency',
        workType: 'RCC Slab',
        workers: 12,
      },
      {
        voucherId: 'v-2',
        voucherNumber: 'JV/26-27/0002',
        voucherType: 'journal',
        voucherDate: '2026-10-05',
        narration: 'Cement issued to contractor',
        lineNo: 1,
        ledgerName: 'Material recoverable',
        ledgerNature: 'asset',
        debitPaise: 2_500_000,
        creditPaise: 0,
        projectName: 'Skyline Residency',
        workType: null,
        workers: null,
      },
    ]);

    const payload = {
      kind: 'party-ledger' as const,
      company,
      party,
      ledger: partyLedger,
      asAt: '2026-10-10',
    };

    const pdf = serializeReportExport(payload, 'pdf');
    expect(pdf.filename).toBe('party-ledger-ACME-Sai_RCC_Contractors.pdf');
    const pdfText = bytesToLatin1(pdf.bytes);
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain('Sai RCC Contractors');
    expect(pdfText).toContain('RCC work bill for slab 3');
    expect(pdfText).toContain('Cement issued to contractor');
    expect(pdfText).toContain('25,000.00');
    expect(pdfText).toContain('80,000.00');
    expect(pdfText).toContain('Total');
    expect(pdfText).toContain('Payable to party');
    expect(pdfText).toContain('Receivable from party');
    expect(pdfText).not.toContain('55,000.00');

    const csv = serializeReportExport(payload, 'csv');
    const csvRows = parseCsv(csv.bytes);
    const csvJoined = csvRows.map((row) => row.join(' | ')).join('\n');
    expect(csvJoined).toContain('Sai RCC Contractors');
    expect(csvJoined).toContain('Total |  |  |  |  |  |  | 25000.00 | 80000.00');
    expect(csvJoined).toContain('Payable to party');
    expect(csvJoined).toContain('Receivable from party');

    const xlsx = serializeReportExport(payload, 'xlsx');
    const wb = parseXlsx(xlsx.bytes);
    expect(wb.sheets[0]?.name).toBe('Party Ledger');
    const totalRow = wb.sheets[0]?.rows.find((row) => row[0] === 'Total');
    expect(Number(totalRow?.[7])).toBe(25000);
    expect(Number(totalRow?.[8])).toBe(80000);

    const filteredPdf = serializeReportExport(
      {
        ...payload,
        projectFilterLabel: 'Skyline Residency',
      },
      'pdf',
    );
    expect(filteredPdf.filename).toBe(
      'party-ledger-ACME-Sai_RCC_Contractors-Skyline_Residency.pdf',
    );
    expect(bytesToLatin1(filteredPdf.bytes)).toContain('Project filter: Skyline Residency');

    const filteredCsv = serializeReportExport(
      {
        ...payload,
        projectFilterLabel: 'Skyline Residency',
      },
      'csv',
    );
    expect(
      parseCsv(filteredCsv.bytes)
        .map((r) => r.join(' | '))
        .join('\n'),
    ).toContain('Project | Skyline Residency');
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

    const receiptVoucher: Voucher = {
      id: 'vch-rv-1',
      type: 'receipt',
      status: 'posted',
      number: 'RV/26-27/0012',
      voucherDate: '2026-12-12',
      narration: 'On-account receipt from DR-JANEESH',
      totalPaise: 25_000_000,
      postedAt: '2026-12-12T10:40:00.000Z',
      reversalOf: null,
      reversedBy: null,
      lines: [
        {
          lineNo: 1,
          ledgerId: 'l-cash',
          ledgerName: 'Cash in Hand',
          debitPaise: 25_000_000,
          creditPaise: 0,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
        {
          lineNo: 2,
          ledgerId: 'l-ar',
          ledgerName: 'Trade Receivables',
          debitPaise: 0,
          creditPaise: 25_000_000,
          dimensions: {},
          tags: [],
          partyId: 'pty-1',
          partyName: 'DR-JANEESH · Dr. JANEESH',
        },
      ],
      partyBalances: [
        {
          partyId: 'pty-1',
          partyName: 'DR-JANEESH · Dr. JANEESH',
          side: 'receivable',
          oldBalancePaise: 50_000_000,
          voucherDebitPaise: 0,
          voucherCreditPaise: 25_000_000,
          newBalancePaise: 25_000_000,
        },
      ],
    };
    const receiptPdf = voucherToDocumentPdf(receiptVoucher, company);
    const receiptText = bytesToLatin1(receiptPdf.bytes);
    expect(receiptText).toContain('Received from');
    expect(receiptText).toContain('Old balance');
    expect(receiptText).toContain('INR 5,00,000.00 Dr');
    expect(receiptText).toContain('Received');
    expect(receiptText).toContain('Total new balance');
    expect(receiptText).toContain('INR 2,50,000.00 Dr');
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

  it('builds Account Statement PDF and Excel exports for project period billing invoices and summary', () => {
    const company = {
      code: 'SKC',
      legalName: 'SK Construction',
      stateCode: '32',
    };
    const periodInvoice: Invoice = {
      id: 'inv-pb-1',
      invoiceNumber: 'INV-00027',
      partyId: 'party-client',
      partyName: 'DR-JANEESH · Dr. Janeesh',
      customerGstin: '',
      companyGstin: '',
      placeOfSupply: '32',
      interState: false,
      invoiceDate: '2026-12-31',
      dueDate: '2027-01-15',
      projectId: 'proj-1',
      projectName: 'PR-JANEESH · Construction of Residential Building',
      siteId: null,
      siteName: null,
      status: 'posted',
      narration: 'December 2026 final account statement',
      retentionRateBp: 0,
      retentionReleaseDate: null,
      retentionLedgerId: null,
      retentionLedgerName: null,
      subtotalPaise: 11_000_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      taxPaise: 0,
      totalPaise: 11_000_000,
      retentionPaise: 0,
      retentionReleasedPaise: 0,
      receivedPaise: 10_000_000,
      creditNotePaise: 0,
      nettedPaise: 0,
      billingMode: 'project_period',
      billingMarkupType: 'percent',
      billingMarkupRateBp: 1000,
      markupPaise: 1_000_000,
      lines: [
        {
          lineNo: 1,
          description: 'Masonry work (Bill 27)',
          ledgerId: 'l-rev',
          ledgerName: 'Contract Billing',
          quantityMilli: 1_000,
          ratePaise: 10_000_000,
          taxRate: 0,
          amountPaise: 10_000_000,
          taxPaise: 0,
        },
        {
          lineNo: 2,
          description: 'Profit (10%)',
          ledgerId: 'l-rev',
          ledgerName: 'Contract Billing',
          quantityMilli: 1_000,
          ratePaise: 1_000_000,
          taxRate: 0,
          amountPaise: 1_000_000,
          taxPaise: 0,
        },
      ],
      periodBilling: {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        profitMode: 'total',
        totalProfitType: 'percent',
        totalProfitRateBp: 1000,
        effectiveProfitRateBp: 1000,
        baseBilledPaise: 10_000_000,
        profitPaise: 1_000_000,
        amountBilledPreTaxPaise: 11_000_000,
        amountBilledTotalPaise: 11_000_000,
        amountNotBilledPaise: 500_000,
        advanceAdjustedPaise: 10_000_000,
        openingBalancePaise: 5_235_329,
        totalAmountWithOpeningPaise: 16_235_329,
        thisPeriodNetPaise: 1_000_000,
        closingBalancePaise: 6_235_329,
        netBalancePaise: 6_235_329,
        billedItems: [
          {
            id: 'pi-1',
            sequenceNo: 1,
            status: 'billed',
            sourceType: 'bill_line',
            sourceId: 'bl-1',
            entryDate: '2026-12-10',
            carriedForward: false,
            documentNumber: 'BILL-27-1',
            categoryLabel: 'Supplier / Contractor bill',
            description: 'Masonry labour & curing',
            baseAmountPaise: 10_000_000,
            profitRateBp: 0,
            profitPaise: 0,
            billedAmountPaise: 10_000_000,
            deferralNote: '',
          },
        ],
        deferredItems: [
          {
            id: 'pi-2',
            sequenceNo: 2,
            status: 'deferred',
            sourceType: 'expense',
            sourceId: 'ex-1',
            entryDate: '2026-12-28',
            carriedForward: false,
            documentNumber: 'EXP-1',
            categoryLabel: 'Project expense',
            description: 'Site cleaning next cycle',
            baseAmountPaise: 500_000,
            profitRateBp: 0,
            profitPaise: 0,
            billedAmountPaise: 0,
            deferralNote: 'Next bill',
          },
        ],
        payments: [
          {
            id: 'pp-1',
            receiptId: 'rc-1',
            receiptDate: '2026-12-18',
            voucherNumber: 'RV/26-27/0026',
            mode: 'bank_transfer',
            reference: 'UTR-9001',
            appliedPaise: 10_000_000,
            allocatedAtPosting: true,
          },
        ],
      },
      createdAt: '2026-12-31T00:00:00Z',
      voucher: { id: 'v-27', number: 'JV/26-27/0027' },
      receipts: [],
      creditNotes: [],
      retentionReleases: [],
      nettings: [],
    };

    const pdf = invoiceToDocumentPdf(periodInvoice, company);
    const pdfText = bytesToLatin1(pdf.bytes);
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('Account Statement');
    expect(pdfText).toContain('Masonry labour & curing');
    expect(pdfText).toContain('Received amount');
    expect(pdfText).toContain('Closing balance');
    expect(pdfText).toContain('INR 62,353.29');

    const stmtXlsx = periodStatementToXlsx(periodInvoice, company);
    expect(stmtXlsx.filename).toBe('account-statement-INV-00027.xlsx');
    const stmtWb = parseXlsx(stmtXlsx.bytes);
    expect(stmtWb.sheets.map((s) => s.name)).toEqual(['Account Statement', 'Billed & Deferred']);
    const stmtFlat = stmtWb.sheets[0]!.rows.flat().join(' ');
    expect(stmtFlat).toContain('Masonry labour & curing');
    expect(stmtFlat).toContain('62353.29');
    const breakdownFlat = stmtWb.sheets[1]!.rows.flat().join(' ');
    expect(breakdownFlat).toContain('Site cleaning next cycle');
    expect(breakdownFlat).toContain('RV/26-27/0026');

    const summaryXlsx = projectPeriodSummaryToXlsx({
      company,
      projectCode: 'PR-JANEESH',
      projectName: 'Construction of Residential Building',
      clientName: 'Dr. Janeesh',
      currentClosingBalancePaise: 6_235_329,
      invoices: [
        {
          id: 'inv-pb-1',
          invoiceNumber: 'INV-00027',
          invoiceDate: '2026-12-31',
          billingPeriodFrom: '2026-12-01',
          billingPeriodTo: '2026-12-31',
          status: 'posted',
          profitMode: 'total',
          totalProfitType: 'percent',
          effectiveProfitRateBp: 1000,
          markupPaise: 1_000_000,
          subtotalPaise: 11_000_000,
          taxPaise: 0,
          totalPaise: 11_000_000,
          amountNotBilledPaise: 500_000,
          advanceAdjustedPaise: 10_000_000,
          openingBalancePaise: 5_235_329,
          totalAmountWithOpeningPaise: 16_235_329,
          closingBalancePaise: 6_235_329,
          netBalancePaise: 6_235_329,
        },
      ],
    });
    expect(summaryXlsx.filename).toBe('cp-summary-Construction_of_Residential_Building.xlsx');
    const summaryWb = parseXlsx(summaryXlsx.bytes);
    expect(summaryWb.sheets[0]!.name).toBe('C-P & Bills Summary');
    const summaryFlat = summaryWb.sheets[0]!.rows.flat().join(' ');
    expect(summaryFlat).toContain('INV-00027');
    expect(summaryFlat).not.toContain('INV-00028');
    expect(summaryFlat).toContain('Total');
    expect(summaryFlat).toContain('100000');
  });

  it('includes Bill No., Place, Consultant, Sl. No., Qty/Unit, TOTAL Debit/Credit, cumulative totals, and appendices in Account Statement PDF and XLSX', () => {
    const detailedPeriodInvoice: Invoice = {
      id: 'inv-pb-full',
      invoiceNumber: 'INV-00027',
      partyId: 'p-client',
      partyName: 'CL-01 · Dr. Janeesh',
      customerGstin: '',
      placeOfSupply: '32',
      interState: false,
      invoiceDate: '2026-12-31',
      dueDate: '2027-01-15',
      projectId: 'proj-1',
      projectName: 'PR-JANEESH · Pokkiparamba Residential Building',
      projectLocation: 'Pokkiparamba',
      status: 'posted',
      billingMode: 'project_period',
      billingMarkupType: 'percent',
      billingMarkupRateBp: 1000,
      markupPaise: 1_000_000,
      billingPeriodFrom: '2026-12-01',
      billingPeriodTo: '2026-12-31',
      amountNotBilledPaise: 500_000,
      advanceAdjustedPaise: 4_000_000,
      openingBalancePaise: 2_000_000,
      closingBalancePaise: 9_000_000,
      subtotalPaise: 11_000_000,
      taxPaise: 0,
      totalPaise: 11_000_000,
      retentionRateBp: 0,
      retentionPaise: 0,
      retentionReleaseDate: null,
      retentionReleasedPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      receivedPaise: 4_000_000,
      creditNotePaise: 0,
      nettedPaise: 0,
      companyGstin: '',
      siteId: null,
      siteName: null,
      narration: 'Measurement sheets verified at Pokkiparamba site.',
      retentionLedgerId: null,
      retentionLedgerName: null,
      updatedAt: '2026-12-31T00:00:00Z',
      lines: [
        {
          lineNo: 1,
          description: 'Billing period items',
          ledgerId: 'l-inc',
          ledgerName: 'Contract Revenue',
          quantityMilli: 1000,
          ratePaise: 11_000_000,
          taxCodeId: null,
          taxCodeCode: null,
          taxCodeName: null,
          taxRateBp: 0,
          taxRate: 0,
          amountPaise: 11_000_000,
          taxPaise: 0,
        },
      ],
      periodBilling: {
        periodFrom: '2026-12-01',
        periodTo: '2026-12-31',
        periodBillNo: 27,
        profitMode: 'total',
        totalProfitType: 'percent',
        totalProfitRateBp: 1000,
        effectiveProfitRateBp: 1000,
        baseBilledPaise: 10_000_000,
        profitPaise: 1_000_000,
        amountBilledPreTaxPaise: 11_000_000,
        amountBilledTotalPaise: 11_000_000,
        amountNotBilledPaise: 500_000,
        advanceAdjustedPaise: 4_000_000,
        openingBalancePaise: 2_000_000,
        totalAmountWithOpeningPaise: 13_000_000,
        thisPeriodNetPaise: 7_000_000,
        closingBalancePaise: 9_000_000,
        netBalancePaise: 9_000_000,
        totalDebitPaise: 13_000_000,
        totalCreditPaise: 4_000_000,
        creditNotesPaise: 0,
        cumulativeBilledPaise: 25_000_000,
        cumulativeReceivedPaise: 16_000_000,
        cumulativeNetBalancePaise: 9_000_000,
        billedItems: [
          {
            id: 'pi-1',
            sequenceNo: 1,
            status: 'billed',
            sourceType: 'bill_line',
            sourceId: 'bl-1',
            entryDate: '2026-12-10',
            carriedForward: false,
            documentNumber: 'BILL-27-1',
            categoryLabel: 'Supplier / Contractor bill',
            description: 'Masonry labour & curing',
            quantityLabel: '7 NOS',
            baseAmountPaise: 10_000_000,
            profitRateBp: 0,
            profitPaise: 0,
            billedAmountPaise: 10_000_000,
            deferralNote: '',
          },
        ],
        deferredItems: [
          {
            id: 'pi-2',
            sequenceNo: 2,
            status: 'deferred',
            sourceType: 'expense',
            sourceId: 'ex-1',
            entryDate: '2026-12-28',
            carriedForward: false,
            documentNumber: 'EXP-1',
            categoryLabel: 'Project expense',
            description: 'Steel bar bending balance',
            quantityLabel: '330.4 KG',
            baseAmountPaise: 500_000,
            profitRateBp: 0,
            profitPaise: 0,
            billedAmountPaise: 0,
            deferralNote: 'Moved to Bill 28',
          },
        ],
        payments: [
          {
            id: 'pp-1',
            receiptId: 'rc-1',
            receiptDate: '2026-12-18',
            voucherNumber: 'RV/26-27/0026',
            mode: 'bank_transfer',
            reference: 'UTR-9001',
            appliedPaise: 4_000_000,
            allocatedAtPosting: true,
          },
        ],
        unbilledAttendance: [
          {
            id: 'att-u1',
            workDate: '2026-12-21',
            activity: 'Parapet plastering',
            contractorName: 'Babu Masonry',
            workers: 6,
            hoursCenti: 800,
            quantityLabel: '6 NOS',
            notes: 'North wing',
          },
        ],
        labourBreakdown: [
          {
            id: 'lb-1',
            workDate: '2026-12-10',
            contractorName: 'Babu Masonry',
            activity: 'First floor masonry',
            workers: 7,
            hoursCenti: 700,
            quantityLabel: '7 NOS',
            amountPaise: 10_000_000,
            notes: 'Main slab',
          },
        ],
      },
      createdAt: '2026-12-31T00:00:00Z',
      voucher: { id: 'v-27', number: 'JV/26-27/0027' },
      receipts: [],
      creditNotes: [],
      retentionReleases: [],
      nettings: [],
    };

    const pdf = invoiceToDocumentPdf(detailedPeriodInvoice, company, {
      template: { title: 'Tax Invoice', footerNote: 'Custom Footer' },
    });
    const pdfText = bytesToLatin1(pdf.bytes);
    expect(pdfText).toContain('Account Statement - Bill No. 27');
    expect(pdfText).not.toContain('Tax Invoice');
    expect(pdfText).toContain('Chronological Running Balance');
    expect(pdfText).toContain('Running Balance');
    expect(pdfText).toContain('Custom Footer');
    expect(pdfText).toContain('Pokkiparamba');
    expect(pdfText).toContain('Acme Constructions Private Limited');
    expect(pdfText).toContain('Qty / Unit');
    expect(pdfText).toContain('7 NOS');
    expect(pdfText).toContain('Cumulative billed to date');
    expect(pdfText).toContain('Not Billed - Moved to Next Month');
    expect(pdfText).toContain('Unbilled Site Work / Attendance Log');
    expect(pdfText).toContain('Labour Attendance & Wage Breakdown');

    const stmtXlsx = periodStatementToXlsx(detailedPeriodInvoice, company);
    const stmtWb = parseXlsx(stmtXlsx.bytes);
    expect(stmtWb.sheets.map((s) => s.name)).toEqual([
      'Account Statement',
      'Billed & Deferred',
      'Labour Wage Log',
    ]);
    const stmtFlat = stmtWb.sheets[0]!.rows.flat().join(' ');
    expect(stmtFlat).toContain('Bill No.');
    expect(stmtFlat).toContain('Pokkiparamba');
    expect(stmtFlat).toContain('7 NOS');
    expect(stmtFlat).toContain('TOTAL');
    expect(stmtFlat).toContain('Total Billed to Date');
    expect(stmtFlat).toContain('Parapet plastering');
    const wageFlat = stmtWb.sheets[2]!.rows.flat().join(' ');
    expect(wageFlat).toContain('First floor masonry');

    const summaryXlsx = projectPeriodSummaryToXlsx({
      company,
      projectCode: 'PR-JANEESH',
      projectName: 'Pokkiparamba Residential Building',
      projectLocation: 'Pokkiparamba',
      clientName: 'Dr. Janeesh',
      currentClosingBalancePaise: 9_000_000,
      invoices: [
        {
          id: 'inv-pb-full',
          invoiceNumber: 'INV-00027',
          periodBillNo: 27,
          invoiceDate: '2026-12-31',
          billingPeriodFrom: '2026-12-01',
          billingPeriodTo: '2026-12-31',
          status: 'posted',
          profitMode: 'total',
          totalProfitType: 'percent',
          effectiveProfitRateBp: 1000,
          markupPaise: 1_000_000,
          subtotalPaise: 11_000_000,
          taxPaise: 0,
          totalPaise: 11_000_000,
          amountNotBilledPaise: 500_000,
          advanceAdjustedPaise: 4_000_000,
          openingBalancePaise: 2_000_000,
          totalAmountWithOpeningPaise: 13_000_000,
          closingBalancePaise: 9_000_000,
          netBalancePaise: 9_000_000,
        },
      ],
    });
    const summaryFlat = parseXlsx(summaryXlsx.bytes).sheets[0]!.rows.flat().join(' ');
    expect(summaryFlat).toContain('BILL NO : 27');
    expect(summaryFlat).toContain('Pokkiparamba');

    const billModel = buildClientBillSheetModel(detailedPeriodInvoice, company);
    expect(billModel.billNo).toBe(27);
    expect(billModel.title).toBe('ACCOUNT STATEMENT  BILL NO : 27');
    expect(billModel.clientName).toBe('Dr. Janeesh');
    expect(billModel.place).toBe('Pokkiparamba');
    expect(billModel.consultant).toBe(company.legalName);
    expect(billModel.projectName).toBe('Pokkiparamba Residential Building');
    expect(billModel.rows[0]!.kind).toBe('opening');
    expect(billModel.rows[0]!.debitPaise).toBe(2_000_000);
    expect(billModel.rows.map((r) => r.runningBalancePaise)).toEqual([
      2_000_000, 12_000_000, 8_000_000,
    ]);
    expect(billModel.cpRow).toEqual({
      label: 'C/P 10% OF',
      basePaise: 10_000_000,
      profitPaise: 1_000_000,
    });
    expect(billModel.cpRunningBalancePaise).toBe(9_000_000);
    expect(billModel.taxRunningBalancePaise).toBe(9_000_000);
    expect(billModel.totalDebitPaise).toBe(13_000_000);
    expect(billModel.totalCreditPaise).toBe(4_000_000);
    expect(billModel.closingBalancePaise).toBe(9_000_000);

    const exactXlsx = clientBillSheetToXlsx(detailedPeriodInvoice, company);
    expect(exactXlsx.filename).toBe('BILL-NO-27-Dr_Janeesh.xlsx');
    const exactWb = parseXlsx(exactXlsx.bytes);
    expect(exactWb.sheets).toHaveLength(1);
    expect(exactWb.sheets[0]!.name).toBe('BILL NO 27');
    expect(exactWb.sheets[0]!.rows[0]![0]).toBe('ACCOUNT STATEMENT  BILL NO : 27');
    expect(exactWb.sheets[0]!.rows[5]).toEqual([
      'SL NO',
      'DATE',
      'PARTICULARS',
      'QTY',
      'DEBIT',
      'CREDIT',
    ]);
    const exactFlat = exactWb.sheets[0]!.rows.flat().join(' ');
    expect(exactFlat).toContain('CLIENT :');
    expect(exactFlat).toContain('PLACE :');
    expect(exactFlat).toContain('CONSULTANT :');
    expect(exactFlat).toContain('PROJECT :');
    expect(exactFlat).toContain('C/P 10% OF');
    expect(exactFlat).toContain('TOTAL :');
    expect(exactFlat).toContain('CLOSING BALANCE :');
    expect(exactFlat).toContain('PAYMENT RECEIVED (BANK TRANSFER)');

    const exactPdf = clientAccountStatementToPdf(detailedPeriodInvoice, company);
    expect(exactPdf.filename).toBe('account-statement-bill-27.pdf');
    const exactPdfText = bytesToLatin1(exactPdf.bytes);
    expect(exactPdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(exactPdfText).toContain('ACCOUNT STATEMENT  BILL NO : 27');
    expect(exactPdfText).toContain('Chronological Running Balance');
    expect(exactPdfText).toContain('RUNNING BALANCE');
    expect(exactPdfText).toContain('INR 20,000.00');
    expect(exactPdfText).toContain('INR 1,20,000.00');
    expect(exactPdfText).toContain('INR 80,000.00');
    expect(exactPdfText).toContain('INR 90,000.00');
    expect(exactPdfText).toContain('Dr. Janeesh');
    expect(exactPdfText).toContain('PAYMENT RECEIVED');
    expect(exactPdfText).toContain('C/P 10% OF');
    expect(exactPdfText).toContain('TOTAL :');
    expect(exactPdfText).toContain('CLOSING BALANCE');
  });
});
