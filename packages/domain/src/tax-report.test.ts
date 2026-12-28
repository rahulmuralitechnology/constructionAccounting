import { describe, expect, it } from 'vitest';
import { monthlyPeriods } from './financial-year';
import { parseCsv, parseXlsx } from './spreadsheet';
import {
  buildTaxReport,
  resolveTaxReportDateRange,
  taxReportExportFilename,
  taxReportToCsv,
  taxReportToXlsx,
  type TaxReportBillInput,
  type TaxReportCompanyInfo,
  type TaxReportCreditNoteInput,
  type TaxReportDebitNoteInput,
  type TaxReportExpenseInput,
  type TaxReportInvoiceInput,
} from './tax-report';
import { buildPartyTdsSummary } from './tds';

const company: TaxReportCompanyInfo = {
  id: 'comp-1',
  code: 'MHCON',
  legalName: 'Maharashtra Infra Builders Pvt Ltd',
  gstin: '27AAACM1234F1Z5',
  pan: 'AAACM1234F',
  tan: 'MUMM12345A',
  stateCode: '27',
};

const sampleInvoices: TaxReportInvoiceInput[] = [
  // Period 1 (Oct 2026): Intra-state ₹1,00,000 @ 18% -> CGST ₹9,000 + SGST ₹9,000
  {
    id: 'inv-1',
    invoiceNumber: 'INV-00001',
    invoiceDate: '2026-10-01', // exact fromDate boundary
    status: 'posted',
    partyId: 'cust-mh',
    partyName: 'CUS-01 · Sahyadri Infra',
    customerGstin: '27AABCS1111K1Z1',
    placeOfSupply: '27',
    interState: false,
    subtotalPaise: 10_000_000,
    taxPaise: 1_800_000,
    cgstPaise: 900_000,
    sgstPaise: 900_000,
    igstPaise: 0,
    totalPaise: 11_800_000,
  },
  // Period 1 (Oct 2026): Inter-state ₹50,000 @ 18% -> IGST ₹9,000
  {
    id: 'inv-2',
    invoiceNumber: 'INV-00002',
    invoiceDate: '2026-10-31', // exact toDate boundary
    status: 'posted',
    partyId: 'cust-ka',
    partyName: 'CUS-02 · Karnataka Metro',
    customerGstin: '29AABCK2222K1Z2',
    placeOfSupply: '29',
    interState: true,
    subtotalPaise: 5_000_000,
    taxPaise: 900_000,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 900_000,
    totalPaise: 5_900_000,
  },
  // Non-posted statuses in Period 1 -> must be excluded
  {
    id: 'inv-draft',
    invoiceNumber: 'INV-00003',
    invoiceDate: '2026-10-15',
    status: 'draft',
    partyId: 'cust-mh',
    partyName: 'CUS-01 · Sahyadri Infra',
    placeOfSupply: '27',
    interState: false,
    subtotalPaise: 4_000_000,
    taxPaise: 720_000,
  },
  {
    id: 'inv-approved',
    invoiceNumber: 'INV-00004',
    invoiceDate: '2026-10-16',
    status: 'approved',
    partyId: 'cust-mh',
    partyName: 'CUS-01 · Sahyadri Infra',
    placeOfSupply: '27',
    interState: false,
    subtotalPaise: 2_000_000,
    taxPaise: 360_000,
  },
  // Period 2 (Nov 2026): Posted invoice outside Period 1
  {
    id: 'inv-p2',
    invoiceNumber: 'INV-00005',
    invoiceDate: '2026-11-05',
    status: 'posted',
    partyId: 'cust-mh',
    partyName: 'CUS-01 · Sahyadri Infra',
    customerGstin: '27AABCS1111K1Z1',
    placeOfSupply: '27',
    interState: false,
    subtotalPaise: 2_500_000,
    taxPaise: 450_000,
    cgstPaise: 225_000,
    sgstPaise: 225_000,
    igstPaise: 0,
    totalPaise: 2_950_000,
  },
];

const sampleCreditNotes: TaxReportCreditNoteInput[] = [
  // Period 1 credit note against intra-state inv-1: ₹20,000 @ 18% -> -₹1,800 CGST, -₹1,800 SGST
  {
    id: 'cn-1',
    invoiceId: 'inv-1',
    creditNoteNumber: 'CN-00001',
    noteDate: '2026-10-20',
    amountPaise: 2_000_000,
    taxPaise: 360_000,
    totalPaise: 2_360_000,
  },
  // Period 2 credit note against Period 1 inter-state inv-2: ₹10,000 @ 18% -> -₹1,800 IGST
  {
    id: 'cn-p2',
    invoiceId: 'inv-2',
    creditNoteNumber: 'CN-00002',
    noteDate: '2026-11-10',
    amountPaise: 1_000_000,
    taxPaise: 180_000,
    totalPaise: 1_180_000,
  },
];

const sampleBills: TaxReportBillInput[] = [
  // Period 1: Eligible intra-state bill ₹80,000 @ 18% -> CGST ₹7,200, SGST ₹7,200, TDS 194C 2% = ₹1,600
  {
    id: 'bill-1',
    supplierInvoiceNumber: 'SUP/101',
    invoiceDate: '2026-10-05',
    status: 'posted',
    partyId: 'sup-mh',
    partyName: 'SUP-01 · Deccan Steel',
    partyCode: 'SUP-01',
    partyRawName: 'Deccan Steel',
    partyPan: 'AAACD1111A',
    supplierGstin: '27AAACD1111A1Z9',
    placeOfSupply: '27',
    interState: false,
    inputTaxEligible: true,
    subtotalPaise: 8_000_000,
    taxPaise: 1_440_000,
    cgstPaise: 720_000,
    sgstPaise: 720_000,
    igstPaise: 0,
    totalPaise: 9_440_000,
    tdsSection: '194C',
    tdsRateBp: 200,
    tdsPaise: 160_000,
  },
  // Period 1: Ineligible inter-state bill ₹30,000 @ 18% -> Ineligible IGST ₹5,400
  {
    id: 'bill-2',
    supplierInvoiceNumber: 'SUP/102',
    invoiceDate: '2026-10-12',
    status: 'posted',
    partyId: 'sup-ka',
    partyName: 'SUP-02 · Bengaluru Fleet',
    partyCode: 'SUP-02',
    partyRawName: 'Bengaluru Fleet',
    partyPan: 'AAACB2222B',
    supplierGstin: '29AAACB2222B1Z8',
    placeOfSupply: '29',
    interState: true,
    inputTaxEligible: false,
    inputTaxIneligibleReason: 'Section 17(5) passenger vehicle hire',
    subtotalPaise: 3_000_000,
    taxPaise: 540_000,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 540_000,
    totalPaise: 3_540_000,
    tdsSection: null,
    tdsRateBp: 0,
    tdsPaise: 0,
  },
  // Non-posted bills -> must be excluded
  {
    id: 'bill-submitted',
    supplierInvoiceNumber: 'SUP/103',
    invoiceDate: '2026-10-18',
    status: 'submitted',
    partyId: 'sup-mh',
    partyName: 'SUP-01 · Deccan Steel',
    placeOfSupply: '27',
    interState: false,
    inputTaxEligible: true,
    subtotalPaise: 1_000_000,
    taxPaise: 180_000,
    tdsSection: '194C',
    tdsRateBp: 200,
    tdsPaise: 20_000,
  },
  {
    id: 'bill-rejected',
    supplierInvoiceNumber: 'SUP/104',
    invoiceDate: '2026-10-19',
    status: 'rejected',
    partyId: 'sup-mh',
    partyName: 'SUP-01 · Deccan Steel',
    placeOfSupply: '27',
    interState: false,
    inputTaxEligible: true,
    subtotalPaise: 1_000_000,
    taxPaise: 180_000,
  },
  // Period 2 posted bill
  {
    id: 'bill-p2',
    supplierInvoiceNumber: 'SUP/201',
    invoiceDate: '2026-11-12',
    status: 'posted',
    partyId: 'sup-mh',
    partyName: 'SUP-01 · Deccan Steel',
    partyCode: 'SUP-01',
    partyRawName: 'Deccan Steel',
    partyPan: 'AAACD1111A',
    placeOfSupply: '27',
    interState: false,
    inputTaxEligible: true,
    subtotalPaise: 4_000_000,
    taxPaise: 720_000,
    cgstPaise: 360_000,
    sgstPaise: 360_000,
    igstPaise: 0,
    totalPaise: 4_720_000,
    tdsSection: '194J',
    tdsRateBp: 1000,
    tdsPaise: 400_000,
  },
];

const sampleDebitNotes: TaxReportDebitNoteInput[] = [
  // Period 1 debit note against eligible intra-state bill-1: ₹10,000 @ 18% -> -₹900 CGST, -₹900 SGST
  {
    id: 'dn-1',
    billId: 'bill-1',
    documentNumber: 'JV-00010',
    noteDate: '2026-10-22',
    amountPaise: 1_000_000,
    taxPaise: 180_000,
    totalPaise: 1_180_000,
  },
  // Period 2 debit note against Period 1 ineligible inter-state bill-2: ₹5,000 @ 18% -> Ineligible -₹900 IGST
  {
    id: 'dn-p2',
    billId: 'bill-2',
    documentNumber: 'JV-00020',
    noteDate: '2026-11-14',
    amountPaise: 500_000,
    taxPaise: 90_000,
    totalPaise: 590_000,
  },
];

const sampleExpenses: TaxReportExpenseInput[] = [
  // Period 1: Posted eligible intra-state expense ₹10,000 @ 12% -> CGST ₹600, SGST ₹600
  {
    id: 'exp-1',
    expenseNumber: 'EXP-00001',
    expenseDate: '2026-10-25',
    status: 'posted',
    partyId: 'ven-1',
    payeeLabel: 'Pune Office Mart',
    vendorGstin: '27AAACV5555K1Z3',
    placeOfSupply: '27',
    interState: false,
    inputTaxEligible: true,
    amountPaise: 1_000_000,
    taxPaise: 120_000,
    cgstPaise: 60_000,
    sgstPaise: 60_000,
    igstPaise: 0,
    totalPaise: 1_120_000,
  },
  // Period 1: Posted zero-GST expense -> excluded from GST Input register so it does not inflate taxable value
  {
    id: 'exp-zero',
    expenseNumber: 'EXP-00002',
    expenseDate: '2026-10-26',
    status: 'posted',
    payeeLabel: 'Local Tea Stall',
    amountPaise: 50_000,
    taxPaise: 0,
    totalPaise: 50_000,
  },
  // Draft GST expense -> must be excluded
  {
    id: 'exp-draft',
    expenseNumber: 'EXP-00003',
    expenseDate: '2026-10-27',
    status: 'draft',
    payeeLabel: 'Draft Vendor',
    placeOfSupply: '27',
    interState: false,
    inputTaxEligible: true,
    amountPaise: 500_000,
    taxPaise: 90_000,
    cgstPaise: 45_000,
    sgstPaise: 45_000,
  },
];

describe('buildTaxReport', () => {
  it('computes GST output, eligible/ineligible input, net GST, and TDS for Period 1', () => {
    const tdsSummary = buildPartyTdsSummary({
      bills: sampleBills
        .filter((b) => b.status === 'posted')
        .map((b) => ({
          id: b.id,
          partyId: b.partyId,
          partyCode: b.partyCode ?? '',
          partyName: b.partyRawName ?? b.partyName,
          partyPan: b.partyPan ?? '',
          supplierInvoiceNumber: b.supplierInvoiceNumber,
          invoiceDate: b.invoiceDate,
          tdsSection: b.tdsSection ?? null,
          tdsRateBp: b.tdsRateBp ?? 0,
          subtotalPaise: b.subtotalPaise,
          taxPaise: b.taxPaise,
          totalPaise: b.totalPaise ?? b.subtotalPaise + b.taxPaise,
          tdsPaise: b.tdsPaise ?? 0,
        })),
      // Deliberately omit date filters here to prove buildTaxReport also re-scopes tdsSummary to [fromDate, toDate].
    });

    const report = buildTaxReport({
      company,
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      periodLabel: 'Oct 2026',
      invoices: sampleInvoices,
      creditNotes: sampleCreditNotes,
      bills: sampleBills,
      debitNotes: sampleDebitNotes,
      officeExpenses: sampleExpenses,
      tdsSummary,
    });

    // GST Output: 1,00,000 + 50,000 - 20,000 = 1,30,000 taxable; CGST 7,200, SGST 7,200, IGST 9,000, Total 23,400
    expect(report.gstOutput.totals).toEqual({
      documentCount: 3,
      taxablePaise: 13_000_000,
      cgstPaise: 720_000,
      sgstPaise: 720_000,
      igstPaise: 900_000,
      taxPaise: 2_340_000,
      totalPaise: 15_340_000,
    });
    expect(report.gstOutput.rows.map((r) => [r.documentNumber, r.sign])).toEqual([
      ['INV-00001', 1],
      ['CN-00001', -1],
      ['INV-00002', 1],
    ]);

    // GST Input Eligible: 80,000 - 10,000 + 10,000 = 80,000 taxable; CGST 6,900, SGST 6,900, Total 13,800
    expect(report.gstInput.eligible).toEqual({
      documentCount: 3,
      taxablePaise: 8_000_000,
      cgstPaise: 690_000,
      sgstPaise: 690_000,
      igstPaise: 0,
      taxPaise: 1_380_000,
      totalPaise: 9_380_000,
    });

    // GST Input Ineligible: 30,000 taxable; IGST 5,400
    expect(report.gstInput.ineligible).toEqual({
      documentCount: 1,
      taxablePaise: 3_000_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 540_000,
      taxPaise: 540_000,
      totalPaise: 3_540_000,
    });

    // Total Input GST = Eligible + Ineligible
    expect(report.gstInput.total).toEqual({
      documentCount: 4,
      taxablePaise: 11_000_000,
      cgstPaise: 690_000,
      sgstPaise: 690_000,
      igstPaise: 540_000,
      taxPaise: 1_920_000,
      totalPaise: 12_920_000,
    });

    // Zero-GST expense EXP-00002 and draft EXP-00003 excluded
    expect(report.gstInput.rows.map((r) => r.documentNumber)).toEqual([
      'SUP/101',
      'SUP/102',
      'JV-00010',
      'EXP-00001',
    ]);

    // Net GST Payable = Output - Eligible Input -> CGST 300, SGST 300, IGST 9,000, Total 9,600
    expect(report.netGst).toEqual({
      netCgstPaise: 30_000,
      netSgstPaise: 30_000,
      netIgstPaise: 900_000,
      netTaxPayablePaise: 960_000,
    });

    // TDS scoped to Oct 2026: only SUP/101 (₹1,600)
    expect(report.tds.totals).toEqual({
      partyCount: 1,
      billCount: 1,
      totalGrossSubtotalPaise: 8_000_000,
      totalTaxPaise: 1_440_000,
      totalBillAmountPaise: 9_440_000,
      totalTdsPaise: 160_000,
      totalNetPayablePaise: 9_280_000,
    });
    expect(report.tds.sectionRows).toEqual([
      {
        section: '194C',
        sectionDescription: 'Contractors and subcontractors',
        partyCount: 1,
        billCount: 1,
        totalGrossSubtotalPaise: 8_000_000,
        totalTaxPaise: 1_440_000,
        totalBillAmountPaise: 9_440_000,
        totalTdsPaise: 160_000,
        totalNetPayablePaise: 9_280_000,
        effectiveRateBp: 200,
      },
    ]);
  });

  it('carries parent interState and inputTaxEligible onto Period 2 credit/debit notes when parent is in Period 1', () => {
    const report = buildTaxReport({
      company,
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      invoices: sampleInvoices,
      creditNotes: sampleCreditNotes,
      bills: sampleBills,
      debitNotes: sampleDebitNotes,
      officeExpenses: sampleExpenses,
    });

    // Period 2 output: INV-00005 (+₹25,000, CGST 2,250, SGST 2,250) + CN-00002 against inv-2 (-₹10,000, IGST -1,800)
    expect(report.gstOutput.totals).toEqual({
      documentCount: 2,
      taxablePaise: 1_500_000,
      cgstPaise: 225_000,
      sgstPaise: 225_000,
      igstPaise: -180_000,
      taxPaise: 270_000,
      totalPaise: 1_770_000,
    });

    // Period 2 input: SUP/201 (Eligible +40,000, CGST 3,600, SGST 3,600) + JV-00020 against ineligible bill-2 (-5,000, Ineligible IGST -900)
    expect(report.gstInput.eligible).toEqual({
      documentCount: 1,
      taxablePaise: 4_000_000,
      cgstPaise: 360_000,
      sgstPaise: 360_000,
      igstPaise: 0,
      taxPaise: 720_000,
      totalPaise: 4_720_000,
    });
    expect(report.gstInput.ineligible).toEqual({
      documentCount: 1,
      taxablePaise: -500_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: -90_000,
      taxPaise: -90_000,
      totalPaise: -590_000,
    });

    // Net GST: CGST 2,250 - 3,600 = -1,350; SGST -1,350; IGST -1,800; Net payable = -4,500 (net ITC credit)
    expect(report.netGst).toEqual({
      netCgstPaise: -135_000,
      netSgstPaise: -135_000,
      netIgstPaise: -180_000,
      netTaxPayablePaise: -450_000,
    });

    // Period 2 TDS: SUP/201 under 194J = ₹4,000
    expect(report.tds.totals.totalTdsPaise).toBe(400_000);
    expect(report.tds.sectionRows[0]?.section).toBe('194J');
  });

  it('throws when fromDate is after toDate', () => {
    expect(() =>
      buildTaxReport({
        company,
        fromDate: '2026-11-01',
        toDate: '2026-10-31',
        invoices: [],
        creditNotes: [],
        bills: [],
        debitNotes: [],
        officeExpenses: [],
      }),
    ).toThrow(RangeError);
  });
});

describe('resolveTaxReportDateRange', () => {
  const fy26 = {
    id: 'fy-26',
    label: 'FY 2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    periods: monthlyPeriods(2026, 4).map((p) => ({
      ...p,
      id: `p-${p.periodNo}`,
      status: 'open' as const,
    })),
  };

  it('defaults to the active financial year when no query bounds are given', () => {
    expect(resolveTaxReportDateRange({}, [fy26], 4, '2026-10-15')).toEqual({
      kind: 'ok',
      periodId: null,
      periodLabel: 'FY 2026-27',
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
    });
  });

  it('resolves periodId and validates from <= to', () => {
    expect(resolveTaxReportDateRange({ periodId: 'p-7' }, [fy26], 4, '2026-10-15')).toEqual({
      kind: 'ok',
      periodId: 'p-7',
      periodLabel: 'Oct 2026',
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
    });

    expect(resolveTaxReportDateRange({ periodId: 'missing' }, [fy26], 4, '2026-10-15')).toEqual({
      kind: 'period-not-found',
    });

    expect(
      resolveTaxReportDateRange({ from: '2026-11-01', to: '2026-10-31' }, [fy26], 4, '2026-10-15'),
    ).toEqual({
      kind: 'invalid-range',
      message: 'From date cannot be after to date.',
    });
  });
});

describe('taxReportToCsv & taxReportToXlsx', () => {
  it('round-trips summary, output, input, and TDS sheets cleanly through CSV and XLSX', () => {
    const report = buildTaxReport({
      company,
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      periodLabel: 'Oct 2026',
      invoices: sampleInvoices,
      creditNotes: sampleCreditNotes,
      bills: sampleBills,
      debitNotes: sampleDebitNotes,
      officeExpenses: sampleExpenses,
    });

    expect(taxReportExportFilename(report, 'csv')).toBe(
      'tax-report-MHCON-2026-10-01-to-2026-10-31.csv',
    );
    expect(taxReportExportFilename(report, 'xlsx')).toBe(
      'tax-report-MHCON-2026-10-01-to-2026-10-31.xlsx',
    );

    const csv = taxReportToCsv(report);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const parsedCsv = parseCsv(csv);
    const csvFlat = parsedCsv.map((r) => r.join('|')).join('\n');
    expect(csvFlat).toContain(
      'Output GST (Invoices - Credit Notes)|3|130000.00|7200.00|7200.00|9000.00|23400.00',
    );
    expect(csvFlat).toContain('Input GST — Eligible ITC|3|80000.00|6900.00|6900.00|0.00|13800.00');
    expect(csvFlat).toContain(
      'Input GST — Ineligible ITC (Blocked)|1|30000.00|0.00|0.00|5400.00|5400.00',
    );
    expect(csvFlat).toContain(
      'Net GST Payable (Output - Eligible Input)|||300.00|300.00|9000.00|9600.00',
    );
    expect(csvFlat).toContain('Total TDS Deducted|1|1|80000.00|14400.00|94400.00|1600.00|92800.00');

    const xlsxBytes = taxReportToXlsx(report);
    const workbook = parseXlsx(xlsxBytes);
    expect(workbook.sheets.map((s) => s.name)).toEqual([
      'Summary',
      'GST Output',
      'GST Input',
      'TDS Summary',
    ]);

    const summarySheet = workbook.sheets[0]!.rows;
    expect(summarySheet.find((r) => r[0] === 'Output GST (Invoices - Credit Notes)')).toEqual([
      'Output GST (Invoices - Credit Notes)',
      '3',
      '130000',
      '7200',
      '7200',
      '9000',
      '23400',
    ]);
    expect(summarySheet.find((r) => r[0] === 'Net GST Payable (Output - Eligible Input)')).toEqual([
      'Net GST Payable (Output - Eligible Input)',
      '',
      '',
      '300',
      '300',
      '9000',
      '9600',
    ]);
    expect(summarySheet.find((r) => r[0] === 'Total TDS Deducted')).toEqual([
      'Total TDS Deducted',
      '1',
      '1',
      '80000',
      '14400',
      '94400',
      '1600',
      '92800',
    ]);

    const outputSheet = workbook.sheets[1]!.rows;
    expect(outputSheet).toHaveLength(5); // header + 3 rows + total
    expect(outputSheet[2]![1]).toBe('CN-00001');
    expect(outputSheet[2]![7]).toBe('-20000');

    const inputSheet = workbook.sheets[2]!.rows;
    expect(inputSheet).toHaveLength(8); // header + 4 rows + 3 total/subtotal rows
    expect(inputSheet.some((r) => r[1] === 'EXP-00001' && r[2] === 'Office expense')).toBe(true);
    expect(inputSheet.some((r) => r[1] === 'EXP-00002')).toBe(false);

    const tdsSheet = workbook.sheets[3]!.rows;
    expect(tdsSheet.some((r) => r[0] === '194C' && r[6] === '1600')).toBe(true);
    expect(tdsSheet.some((r) => r[1] === 'SUP/101' && r[9] === '1600')).toBe(true);
  });
});
