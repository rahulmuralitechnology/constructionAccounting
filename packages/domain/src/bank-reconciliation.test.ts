import { describe, expect, it } from 'vitest';
import {
  BankStatementParseError,
  buildBankAdjustmentLines,
  buildBankReconciliationReport,
  parseBankStatement,
  parseStatementAmountPaise,
  parseStatementDate,
  suggestBankMatches,
  type ReconciliationBookLine,
} from './bank-reconciliation';
import { buildXlsx } from './spreadsheet';
import { voucherTotals } from './voucher';

function bookLine(overrides: Partial<ReconciliationBookLine> = {}): ReconciliationBookLine {
  return {
    voucherLineId: 'vl-1',
    voucherId: 'v-1',
    voucherNumber: 'PV/26-27/0001',
    voucherType: 'payment',
    voucherDate: '2026-10-15',
    transactionKind: 'Payment',
    partyName: 'SUP-CEM · UltraTech Cement Depot',
    mode: 'cheque',
    reference: 'CHQ-7001',
    bankReference: '',
    chequeDate: '2026-10-15',
    narration: 'Payment for cement supply',
    debitPaise: 0,
    creditPaise: 2_400_000,
    ...overrides,
  };
}

describe('bank-reconciliation domain', () => {
  describe('date and amount helpers', () => {
    it('[FR-007] [evidence:unit_test] parses ISO, DD/MM/YYYY, DD-MM-YYYY, and DD-MMM-YYYY dates and rejects invalid ones', () => {
      expect(parseStatementDate('2026-10-15')).toBe('2026-10-15');
      expect(parseStatementDate('15/10/2026')).toBe('2026-10-15');
      expect(parseStatementDate('15-10-26')).toBe('2026-10-15');
      expect(parseStatementDate('15-Oct-2026')).toBe('2026-10-15');
      expect(parseStatementDate('15 Oct 2026')).toBe('2026-10-15');
      expect(parseStatementDate('30/02/2026')).toBeNull();
      expect(parseStatementDate('not-a-date')).toBeNull();
    });

    it('parses Indian comma amounts, currency symbols, and signed balances', () => {
      expect(parseStatementAmountPaise('24,000.00')).toBe(2_400_000);
      expect(parseStatementAmountPaise('₹1,00,000.50')).toBe(10_000_050);
      expect(parseStatementAmountPaise('-')).toBe(0);
      expect(parseStatementAmountPaise('')).toBe(0);
      expect(parseStatementAmountPaise('-590')).toBeNull();
      expect(parseStatementAmountPaise('75,410.00 Cr', { allowSigned: true })).toBe(7_541_000);
      expect(parseStatementAmountPaise('5,000.00 Dr', { allowSigned: true })).toBe(-500_000);
      expect(parseStatementAmountPaise('(500.00)', { allowSigned: true })).toBe(-50_000);
    });
  });

  describe('parseBankStatement across formats and CSV / XLSX', () => {
    it('parses HDFC CSV statement with preamble lines and Ex 17 transactions', () => {
      const csv = [
        'HDFC Bank Statement',
        'Account No,50200012345678',
        '',
        'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
        '15/10/2026,CHQ PAID-ULTRATECH CEMENT,CHQ-7001,15/10/2026,"24,000.00",,"76,000.00"',
        '18/10/2026,BANK CHARGES OCT,,18/10/2026,590.00,,"75,410.00"',
      ].join('\r\n');

      const parsed = parseBankStatement({
        format: 'hdfc',
        fileName: 'hdfc-oct.csv',
        csvText: csv,
      });

      expect(parsed.kind).toBe('csv');
      expect(parsed.statementFrom).toBe('2026-10-15');
      expect(parsed.statementTo).toBe('2026-10-18');
      expect(parsed.derivedClosingBalancePaise).toBe(7_541_000);
      expect(parsed.lines).toEqual([
        {
          lineNo: 1,
          txnDate: '2026-10-15',
          description: 'CHQ PAID-ULTRATECH CEMENT',
          reference: 'CHQ-7001',
          debitPaise: 2_400_000,
          creditPaise: 0,
          balancePaise: 7_600_000,
        },
        {
          lineNo: 2,
          txnDate: '2026-10-18',
          description: 'BANK CHARGES OCT',
          reference: '',
          debitPaise: 59_000,
          creditPaise: 0,
          balancePaise: 7_541_000,
        },
      ]);
    });

    it('parses ICICI and SBI statements including reverse-chronological closing balance', () => {
      const iciciCsv = [
        'S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )',
        '1,20-Oct-2026,20-Oct-2026,UTR-998,NEFT FROM SKYLINE,,45000.00,145000.00',
        '2,15-Oct-2026,15-Oct-2026,CHQ-7001,TO ULTRATECH,24000.00,,100000.00',
      ].join('\n');

      const icici = parseBankStatement({
        format: 'icici',
        fileName: 'icici.csv',
        csvText: iciciCsv,
      });
      expect(icici.statementFrom).toBe('2026-10-15');
      expect(icici.statementTo).toBe('2026-10-20');
      expect(icici.derivedClosingBalancePaise).toBe(14_500_000);
      expect(icici.lines[0]!.creditPaise).toBe(4_500_000);
      expect(icici.lines[1]!.debitPaise).toBe(2_400_000);

      const sbiCsv = [
        'Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance',
        '15/10/2026,15/10/2026,TO TRANSFER CHQ,7001,24000,,76000',
      ].join('\n');
      const sbi = parseBankStatement({ format: 'sbi', fileName: 'sbi.csv', csvText: sbiCsv });
      expect(sbi.lines).toHaveLength(1);
      expect(sbi.lines[0]!.reference).toBe('7001');
    });

    it('parses .xlsx bank statements built with buildXlsx', () => {
      const xlsxBytes = buildXlsx([
        {
          name: 'HDFC',
          rows: [
            [
              'Date',
              'Narration',
              'Chq./Ref.No.',
              'Withdrawal Amt.',
              'Deposit Amt.',
              'Closing Balance',
            ],
            [new Date(Date.UTC(2026, 9, 15)), 'Payment UltraTech', 'CHQ-7001', 24000, 0, 76000],
            [new Date(Date.UTC(2026, 9, 18)), 'Bank Charges Oct', '', 590, 0, 75410],
          ],
        },
      ]);

      const parsed = parseBankStatement({
        format: 'hdfc',
        fileName: 'hdfc-oct.xlsx',
        fileBytes: xlsxBytes,
      });

      expect(parsed.kind).toBe('xlsx');
      expect(parsed.derivedClosingBalancePaise).toBe(7_541_000);
      expect(parsed.lines).toHaveLength(2);
      expect(parsed.lines[0]!.txnDate).toBe('2026-10-15');
      expect(parsed.lines[0]!.debitPaise).toBe(2_400_000);
      expect(parsed.lines[1]!.debitPaise).toBe(59_000);
    });

    it('rejects statements with unrecognized columns or invalid rows', () => {
      expect(() =>
        parseBankStatement({
          format: 'hdfc',
          fileName: 'bad.csv',
          csvText: 'Foo,Bar\n1,2',
        }),
      ).toThrow(BankStatementParseError);

      expect(() =>
        parseBankStatement({
          format: 'generic',
          fileName: 'both.csv',
          csvText: 'Date,Description,Debit,Credit\n2026-10-15,Oops,100,200',
        }),
      ).toThrow(/both a withdrawal and a deposit/i);
    });
  });

  describe('suggestBankMatches', () => {
    it('matches Ex 17 ₹24,000 withdrawal to payment credit and ignores receipts or already-matched lines', () => {
      const matchingPayment = bookLine();
      const wrongSideReceipt = bookLine({
        voucherLineId: 'vl-receipt',
        voucherId: 'v-receipt',
        voucherType: 'receipt',
        voucherNumber: 'RV/26-27/0001',
        debitPaise: 2_400_000,
        creditPaise: 0,
      });
      const weakerPayment = bookLine({
        voucherLineId: 'vl-other',
        voucherId: 'v-other',
        voucherNumber: 'PV/26-27/0002',
        voucherDate: '2026-10-01',
        partyName: 'Other Vendor',
        reference: 'CHQ-9999',
        chequeDate: null,
        narration: 'Misc purchase',
        debitPaise: 0,
        creditPaise: 2_400_000,
      });

      const stmtLine = {
        id: 'sl-1',
        txnDate: '2026-10-15',
        description: 'CHQ PAID ULTRATECH CEMENT',
        reference: 'CHQ-7001',
        debitPaise: 2_400_000,
        creditPaise: 0,
      };

      const suggestions = suggestBankMatches(
        stmtLine,
        [wrongSideReceipt, weakerPayment, matchingPayment],
        new Set(),
      );

      expect(suggestions).toHaveLength(2);
      expect(suggestions[0]!.voucherLineId).toBe('vl-1');
      expect(suggestions[0]!.confidence).toBe('high');
      expect(suggestions[0]!.reason).toContain('Exact reference match (CHQ-7001)');
      expect(suggestions[1]!.voucherLineId).toBe('vl-other');

      // Excludes already matched voucherLineId (duplicate-match prevention)
      const afterMatched = suggestBankMatches(
        stmtLine,
        [wrongSideReceipt, weakerPayment, matchingPayment],
        new Set(['vl-1']),
      );
      expect(afterMatched.map((s) => s.voucherLineId)).toEqual(['vl-other']);
    });

    it('matches statement deposits against book debits and detects reference digits in narration', () => {
      const receiptLine = bookLine({
        voucherLineId: 'vl-r1',
        voucherId: 'v-r1',
        voucherType: 'receipt',
        voucherNumber: 'RV/26-27/0005',
        voucherDate: '2026-10-20',
        partyName: 'CUST-SKY · Skyline Developers',
        mode: 'bank_transfer',
        reference: 'UTR884422',
        debitPaise: 4_500_000,
        creditPaise: 0,
      });

      const suggestions = suggestBankMatches(
        {
          id: 'sl-dep',
          txnDate: '2026-10-20',
          description: 'NEFT CR UTR884422 SKYLINE',
          reference: '',
          debitPaise: 0,
          creditPaise: 4_500_000,
        },
        [receiptLine],
        new Set(),
      );

      expect(suggestions).toHaveLength(1);
      expect(suggestions[0]!.confidence).toBe('high');
      expect(suggestions[0]!.amountPaise).toBe(4_500_000);
    });
  });

  describe('buildBankReconciliationReport & buildBankAdjustmentLines', () => {
    it('tracks Ex 17 reconciliation math from unmatched -> matched -> adjusted to ₹0.00 difference', () => {
      const paymentBook = bookLine({ debitPaise: 0, creditPaise: 2_400_000 });

      // Step 1: Before matching anything
      const initial = buildBankReconciliationReport({
        bookBalancePaise: 7_600_000, // ₹1,00,000 opening - ₹24,000 payment
        statementClosingBalancePaise: 7_541_000, // ₹75,410.00
        statementLines: [
          { status: 'unmatched', debitPaise: 2_400_000, creditPaise: 0 },
          { status: 'unmatched', debitPaise: 59_000, creditPaise: 0 },
        ],
        unreconciledBookLines: [paymentBook],
      });
      expect(initial.unmatchedCount).toBe(2);
      expect(initial.unpresentedPaymentsPaise).toBe(2_400_000);
      expect(initial.reconciledBookBalancePaise).toBe(10_000_000);
      expect(initial.differencePaise).toBe(2_459_000);
      expect(initial.isReconciled).toBe(false);

      // Step 2: ₹24,000 line matched; ₹590 unmatched line stays visible!
      const afterMatch = buildBankReconciliationReport({
        bookBalancePaise: 7_600_000,
        statementClosingBalancePaise: 7_541_000,
        statementLines: [
          { status: 'matched', debitPaise: 2_400_000, creditPaise: 0 },
          { status: 'unmatched', debitPaise: 59_000, creditPaise: 0 },
        ],
        unreconciledBookLines: [],
      });
      expect(afterMatch.matchedCount).toBe(1);
      expect(afterMatch.unmatchedCount).toBe(1);
      expect(afterMatch.unmatchedWithdrawalsPaise).toBe(59_000);
      expect(afterMatch.differencePaise).toBe(59_000);
      expect(afterMatch.isReconciled).toBe(false);

      // Step 3: ₹590 adjustment voucher posted (Dr Bank Charges / Cr HDFC Bank)
      const adj = buildBankAdjustmentLines({
        bankLedgerId: 'ledger-hdfc',
        contraLedgerId: 'ledger-bank-charges',
        debitPaise: 59_000,
        creditPaise: 0,
      });
      expect(adj.bankLineNo).toBe(2);
      expect(voucherTotals(adj.lines)).toEqual({
        debit: 59_000,
        credit: 59_000,
        difference: 0,
        balanced: true,
      });
      expect(adj.lines[0]).toMatchObject({ ledgerId: 'ledger-bank-charges', debitPaise: 59_000 });
      expect(adj.lines[1]).toMatchObject({ ledgerId: 'ledger-hdfc', creditPaise: 59_000 });

      const afterAdjust = buildBankReconciliationReport({
        bookBalancePaise: 7_541_000, // ₹76,000 - ₹590
        statementClosingBalancePaise: 7_541_000,
        statementLines: [
          { status: 'matched', debitPaise: 2_400_000, creditPaise: 0 },
          { status: 'adjusted', debitPaise: 59_000, creditPaise: 0 },
        ],
        unreconciledBookLines: [],
      });
      expect(afterAdjust.unmatchedCount).toBe(0);
      expect(afterAdjust.adjustedCount).toBe(1);
      expect(afterAdjust.differencePaise).toBe(0);
      expect(afterAdjust.isReconciled).toBe(true);
    });

    it('reconciles to ₹0 difference when unpresented cheques and deposits in transit exist', () => {
      const report = buildBankReconciliationReport({
        bookBalancePaise: 8_000_000,
        statementClosingBalancePaise: 8_500_000,
        statementLines: [{ status: 'matched', debitPaise: 0, creditPaise: 1_000_000 }],
        unreconciledBookLines: [
          { debitPaise: 0, creditPaise: 1_500_000 }, // unpresented cheque issued
          { debitPaise: 1_000_000, creditPaise: 0 }, // deposit in transit
        ],
      });
      // Reconciled book = 80,000 + 15,000 - 10,000 = 85,000 === statement 85,000
      expect(report.reconciledBookBalancePaise).toBe(8_500_000);
      expect(report.differencePaise).toBe(0);
      expect(report.isReconciled).toBe(true);
    });

    it('builds balanced deposit adjustment lines (Dr bank / Cr contra)', () => {
      const adj = buildBankAdjustmentLines({
        bankLedgerId: 'ledger-hdfc',
        contraLedgerId: 'ledger-interest-income',
        debitPaise: 0,
        creditPaise: 125_000,
      });
      expect(adj.bankLineNo).toBe(1);
      expect(voucherTotals(adj.lines).balanced).toBe(true);
      expect(adj.lines[0]).toMatchObject({ ledgerId: 'ledger-hdfc', debitPaise: 125_000 });
      expect(adj.lines[1]).toMatchObject({
        ledgerId: 'ledger-interest-income',
        creditPaise: 125_000,
      });
    });
  });
});
