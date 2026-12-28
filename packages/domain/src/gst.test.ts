import { describe, expect, it } from 'vitest';
import { billTotals, validateBill, type BillInput } from './bill';
import { expenseTotals, validateOfficeExpense, type OfficeExpenseInput } from './expense';
import {
  computeGstDetails,
  gstinError,
  gstinStateMismatchHint,
  inputTaxStatusLabel,
  isInterState,
  normalizeGstin,
  resolvePlaceOfSupply,
  resolveStoredGstSplit,
  splitGst,
} from './gst';
import { gstinCheckCharacter } from './india';
import { validateInvoice, type InvoiceInput } from './invoice';

const makeGstin = (state: string, pan = 'AABCU9603R') => {
  const first14 = `${state}${pan}1Z`;
  return first14 + gstinCheckCharacter(first14);
};

describe('GSTIN validation & helpers (F6.07)', () => {
  const validMh = makeGstin('27');
  const validKa = makeGstin('29');

  it('normalises and accepts valid GSTINs or empty optional GSTINs', () => {
    expect(normalizeGstin(`  ${validMh.toLowerCase()}  `)).toBe(validMh);
    expect(gstinError('')).toBeNull();
    expect(gstinError(null)).toBeNull();
    expect(gstinError(validMh)).toBeNull();
    expect(gstinError(`  ${validKa.toLowerCase()} `)).toBeNull();
  });

  it('reports format, state-code, and check-digit GSTIN errors distinctly', () => {
    expect(gstinError('BAD-GSTIN')).toBe('Enter a 15-character GSTIN, e.g. 27AAACL1234F1Z5.');

    const badStateFirst14 = '99AABCU9603R1Z';
    const badStateGstin = badStateFirst14 + gstinCheckCharacter(badStateFirst14);
    expect(gstinError(badStateGstin)).toBe(
      'The GSTIN state code is not a valid Indian GST state code.',
    );

    const wrongCheckChar = validMh.slice(0, 14) + (validMh[14] === 'A' ? 'B' : 'A');
    expect(gstinError(wrongCheckChar)).toBe(
      'The GSTIN check digit is invalid. Check it for typing mistakes.',
    );
  });

  it('returns a non-blocking state mismatch hint only when GSTIN and place of supply differ', () => {
    expect(gstinStateMismatchHint(validMh, '27')).toBeNull();
    expect(gstinStateMismatchHint(validMh, '29')).toBe(
      'Note: GSTIN state (Maharashtra) differs from place of supply (Karnataka).',
    );
    expect(gstinStateMismatchHint('BAD', '29')).toBeNull();
  });

  it('resolves place of supply from explicit -> party -> company state', () => {
    expect(resolvePlaceOfSupply('29', '27', '27')).toBe('29');
    expect(resolvePlaceOfSupply('', '29', '27')).toBe('29');
    expect(resolvePlaceOfSupply('', '', '27')).toBe('27');
  });
});

describe('CGST / SGST / IGST split & input-tax eligibility (F6.07)', () => {
  it('splits intra-state GST 50/50 (giving odd paisa to SGST) and assigns IGST for inter-state', () => {
    expect(isInterState('27', '27')).toBe(false);
    expect(isInterState('27', '')).toBe(false);
    expect(isInterState('27', '29')).toBe(true);

    expect(splitGst(1_800_000, false)).toEqual({
      cgstPaise: 900_000,
      sgstPaise: 900_000,
      igstPaise: 0,
    });
    expect(splitGst(101, false)).toEqual({
      cgstPaise: 50,
      sgstPaise: 51,
      igstPaise: 0,
    });
    expect(splitGst(1_800_000, true)).toEqual({
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 1_800_000,
    });
  });

  it('resolves stored splits safely and falls back when unpopulated', () => {
    expect(
      resolveStoredGstSplit(18_000, false, { cgstPaise: 9_000, sgstPaise: 9_000, igstPaise: 0 }),
    ).toEqual({
      cgstPaise: 9_000,
      sgstPaise: 9_000,
      igstPaise: 0,
    });
    expect(
      resolveStoredGstSplit(18_000, true, { cgstPaise: 0, sgstPaise: 0, igstPaise: 0 }),
    ).toEqual({
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 18_000,
    });
  });

  it('computes full GST details including input-tax eligibility and ineligible ITC amounts', () => {
    const validMh = makeGstin('27');
    const validKa = makeGstin('29');

    const intraEligible = computeGstDetails({
      companyStateCode: '27',
      placeOfSupply: '27',
      gstin: validMh.toLowerCase(),
      taxablePaise: 10_000_000,
      taxPaise: 1_800_000,
      inputTaxEligible: true,
      inputTaxIneligibleReason: 'ignored when eligible',
    });
    expect(intraEligible).toEqual({
      gstin: validMh,
      gstinError: null,
      gstinStateHint: null,
      placeOfSupply: '27',
      placeOfSupplyName: 'Maharashtra',
      interState: false,
      supplyType: 'intra_state',
      taxablePaise: 10_000_000,
      taxPaise: 1_800_000,
      cgstPaise: 900_000,
      sgstPaise: 900_000,
      igstPaise: 0,
      inputTaxEligible: true,
      inputTaxIneligibleReason: '',
      eligibleInputTaxPaise: 1_800_000,
      ineligibleInputTaxPaise: 0,
    });

    const interIneligible = computeGstDetails({
      companyStateCode: '27',
      placeOfSupply: '',
      partyStateCode: '29',
      gstin: validKa,
      taxablePaise: 5_000_000,
      taxPaise: 900_000,
      inputTaxEligible: false,
      inputTaxIneligibleReason: '  Section 17(5) blocked credit  ',
    });
    expect(interIneligible).toEqual({
      gstin: validKa,
      gstinError: null,
      gstinStateHint: null,
      placeOfSupply: '29',
      placeOfSupplyName: 'Karnataka',
      interState: true,
      supplyType: 'inter_state',
      taxablePaise: 5_000_000,
      taxPaise: 900_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 900_000,
      inputTaxEligible: false,
      inputTaxIneligibleReason: 'Section 17(5) blocked credit',
      eligibleInputTaxPaise: 0,
      ineligibleInputTaxPaise: 900_000,
    });
    expect(inputTaxStatusLabel(true)).toBe('Eligible ITC');
    expect(inputTaxStatusLabel(false)).toBe('Ineligible ITC');
  });
});

describe('Document GST validation and totals (F6.07)', () => {
  const validMh = makeGstin('27');

  it('validates GSTIN on invoices, bills, and office expenses', () => {
    const baseInvoice: InvoiceInput = {
      partyId: 'p1',
      invoiceDate: '2026-10-01',
      dueDate: '2026-10-31',
      projectId: null,
      siteId: null,
      customerGstin: 'BAD',
      placeOfSupply: '27',
      narration: '',
      lines: [
        {
          description: 'Civil works',
          ledgerId: 'l1',
          quantityMilli: 1000,
          ratePaise: 100_000,
          taxRate: 18,
        },
      ],
    };
    expect(validateInvoice(baseInvoice)).toMatchObject({
      customerGstin: 'Enter a 15-character GSTIN, e.g. 27AAACL1234F1Z5.',
    });
    expect(validateInvoice({ ...baseInvoice, customerGstin: validMh })).toEqual({});

    const baseBill: BillInput = {
      partyId: 'p1',
      supplierInvoiceNumber: 'BILL-1',
      invoiceDate: '2026-10-01',
      dueDate: '2026-10-31',
      narration: '',
      tdsSection: null,
      tdsRateBp: 0,
      supplierGstin: validMh.slice(0, 14) + (validMh[14] === 'A' ? 'B' : 'A'),
      placeOfSupply: '99',
      inputTaxEligible: false,
      inputTaxIneligibleReason: 'x'.repeat(301),
      lines: [
        {
          description: 'Cement',
          ledgerId: 'l1',
          quantityMilli: 1000,
          ratePaise: 100_000,
          taxRate: 18,
        },
      ],
    };
    expect(validateBill(baseBill)).toEqual({
      supplierGstin: 'The GSTIN check digit is invalid. Check it for typing mistakes.',
      placeOfSupply: 'Choose the state of the place of supply.',
      inputTaxIneligibleReason: 'Use at most 300 characters.',
    });

    const baseExpense: OfficeExpenseInput = {
      expenseDate: '2026-10-01',
      categoryId: 'c1',
      expenseLedgerId: 'l1',
      partyId: null,
      vendorName: 'Cafe',
      reference: '',
      description: 'Team lunch',
      narration: '',
      amountPaise: 100_000,
      taxRate: 5,
      vendorGstin: 'INVALID',
      placeOfSupply: '00',
      inputTaxEligible: false,
      inputTaxIneligibleReason: 'y'.repeat(301),
      departmentId: null,
      projectId: null,
      siteId: null,
    };
    expect(validateOfficeExpense(baseExpense)).toEqual({
      vendorGstin: 'Enter a 15-character GSTIN, e.g. 27AAACL1234F1Z5.',
      placeOfSupply: 'Choose the state of the place of supply.',
      inputTaxIneligibleReason: 'Use at most 300 characters.',
    });
  });

  it('computes GST split and ITC totals when gst options are supplied to billTotals & expenseTotals', () => {
    const lines = [{ quantityMilli: 1000, ratePaise: 5_000_000, taxRate: 18 }];
    expect(billTotals(lines, 0, null, { interState: true, inputTaxEligible: false })).toEqual({
      subtotalPaise: 5_000_000,
      taxPaise: 900_000,
      totalPaise: 5_900_000,
      tdsPaise: 0,
      deductionsPaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 900_000,
      eligibleInputTaxPaise: 0,
      ineligibleInputTaxPaise: 900_000,
    });

    expect(
      expenseTotals(1_000_000, 18, null, { interState: false, inputTaxEligible: false }),
    ).toEqual({
      amountPaise: 1_000_000,
      taxPaise: 180_000,
      totalPaise: 1_180_000,
      cgstPaise: 90_000,
      sgstPaise: 90_000,
      igstPaise: 0,
      eligibleInputTaxPaise: 0,
      ineligibleInputTaxPaise: 180_000,
    });
  });
});
