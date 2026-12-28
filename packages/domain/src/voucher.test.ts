import { describe, expect, it } from 'vitest';
import {
  buildVoucherPartyBalanceSummaryLines,
  canRolePostOffline,
  checkOfflineVoucherRolePermission,
  defaultVoucherPrefix,
  formatBalance,
  formatDeviceVoucherNumber,
  formatVoucherNumber,
  hasDeviceNumberPrefix,
  isPettyCashLedger,
  isPettyCashVoucher,
  isVoucherBefore,
  reversalLines,
  reversalNarration,
  validateReversal,
  validateNumberingRule,
  validateVoucher,
  voucherPartyBalanceMovementLabel,
  voucherPartyHeader,
  voucherTotals,
} from './voucher';

describe('voucher numbering', () => {
  it('[FR-001] [evidence:unit_test] builds the default prefix from the type and financial year', () => {
    expect(defaultVoucherPrefix('receipt', '2026-04-01', '2027-03-31')).toBe('RV/26-27/');
    expect(defaultVoucherPrefix('journal', '2026-01-01', '2026-12-31')).toBe('JV/2026/');
  });

  it('pads the running number', () => {
    expect(formatVoucherNumber({ prefix: 'PV/26-27/', padding: 4, nextNumber: 7 })).toBe(
      'PV/26-27/0007',
    );
    expect(formatVoucherNumber({ prefix: 'PV-', padding: 2, nextNumber: 7 }, 123)).toBe('PV-123');
  });

  it('rejects unusable rules', () => {
    expect(validateNumberingRule({ prefix: 'RV 26', padding: 0, nextNumber: 0 })).toEqual({
      prefix: 'Use letters, digits and / - _ . only.',
      padding: 'Choose between 1 and 8 digits.',
      nextNumber: 'Enter a whole number from 1.',
    });
  });
});

describe('voucher entry', () => {
  it('tracks the balance of the lines', () => {
    expect(
      voucherTotals([
        { debitPaise: 2_500_000, creditPaise: 0 },
        { debitPaise: 0, creditPaise: 2_000_000 },
      ]),
    ).toEqual({ debit: 2_500_000, credit: 2_000_000, difference: 500_000, balanced: false });
    expect(
      voucherTotals([
        { debitPaise: 100, creditPaise: 0 },
        { debitPaise: 0, creditPaise: 100 },
      ]).balanced,
    ).toBe(true);
  });

  it('requires each line to have a ledger and one side', () => {
    expect(
      validateVoucher({
        type: 'journal',
        voucherDate: '2026-10-26',
        narration: '',
        lines: [
          { ledgerId: '', debitPaise: 100, creditPaise: 100 },
          { ledgerId: 'l2', debitPaise: 0, creditPaise: 0 },
        ],
      }),
    ).toEqual({
      'lines.0.ledgerId': 'Choose a ledger.',
      'lines.0.amount': 'Enter either a debit or a credit.',
      'lines.1.amount': 'Enter either a debit or a credit.',
    });
  });

  it('labels balances as debit or credit', () => {
    const rupees = (paise: number) => `₹${paise / 100}`;
    expect(formatBalance(2_500_050, rupees)).toBe('₹25000.5 Dr');
    expect(formatBalance(-100, rupees)).toBe('₹1 Cr');
    expect(formatBalance(0, rupees)).toBe('₹0');
  });
});

describe('voucher reversal', () => {
  it('swaps debits and credits', () => {
    expect(
      reversalLines([
        { ledgerId: 'cash', debitPaise: 500, creditPaise: 0 },
        { ledgerId: 'sales', debitPaise: 0, creditPaise: 500 },
      ]),
    ).toEqual([
      { ledgerId: 'cash', debitPaise: 0, creditPaise: 500 },
      { ledgerId: 'sales', debitPaise: 500, creditPaise: 0 },
    ]);
  });

  it('describes the reversal and checks its date', () => {
    expect(reversalNarration('JV/26-27/0001', 'Wrong ledger')).toBe(
      'Reversal of JV/26-27/0001: Wrong ledger',
    );
    expect(reversalNarration('JV/26-27/0001', '')).toBe('Reversal of JV/26-27/0001');
    const original = { voucherDate: '2026-10-10' };
    expect(validateReversal({ reversalDate: '2026-10-10', reason: '' }, original)).toEqual({});
    expect(validateReversal({ reversalDate: '2026-10-09', reason: '' }, original)).toEqual({
      reversalDate: 'The reversal date cannot be before the voucher date.',
    });
    expect(validateReversal({ reversalDate: '', reason: '' }, original).reversalDate).toBe(
      'Enter the reversal date.',
    );
  });
});

describe('offline device voucher numbering and posting policy', () => {
  it('embeds the device prefix and voucher rule so device numbers never collide with server series', () => {
    const rule = { prefix: 'JV/26-27/', padding: 4 };
    expect(formatDeviceVoucherNumber('d01', rule, 1)).toBe('D01-JV/26-27/0001');
    expect(formatDeviceVoucherNumber('D01', rule, 2)).toBe('D01-JV/26-27/0002');
    expect(hasDeviceNumberPrefix('D01-JV/26-27/0001', 'd01')).toBe(true);
    expect(hasDeviceNumberPrefix('D02-JV/26-27/0001', 'D01')).toBe(false);
    expect(hasDeviceNumberPrefix('JV/26-27/0001', 'D01')).toBe(false);
    expect(hasDeviceNumberPrefix('D01-', 'D01')).toBe(false);
  });

  it('identifies petty cash ledgers by ledger name or group ancestry and restricts cashiers offline', () => {
    const groups = [
      { id: 'g-assets', name: 'Current Assets', parentId: null },
      { id: 'g-cash', name: 'Cash-in-Hand', parentId: 'g-assets' },
      { id: 'g-petty', name: 'Site Petty Cash', parentId: 'g-cash' },
    ];
    const ledgers = new Map([
      ['petty', { name: 'Petty Cash - Head Office', groupId: 'g-cash' }],
      ['site-float', { name: 'Tower A Float', groupId: 'g-petty' }],
      ['bank', { name: 'HDFC Current Account', groupId: 'g-assets' }],
      ['expense', { name: 'Site Office Expenses', groupId: 'g-assets' }],
    ]);

    expect(isPettyCashLedger(ledgers.get('petty')!, groups)).toBe(true);
    expect(isPettyCashLedger(ledgers.get('site-float')!, groups)).toBe(true);
    expect(isPettyCashLedger(ledgers.get('bank')!, groups)).toBe(false);

    const pettyPaymentLines = [
      { ledgerId: 'expense', debitPaise: 150_000, creditPaise: 0 },
      { ledgerId: 'petty', debitPaise: 0, creditPaise: 150_000 },
    ];
    const bankPaymentLines = [
      { ledgerId: 'expense', debitPaise: 150_000, creditPaise: 0 },
      { ledgerId: 'bank', debitPaise: 0, creditPaise: 150_000 },
    ];

    expect(isPettyCashVoucher('payment', pettyPaymentLines, ledgers, groups)).toBe(true);
    expect(isPettyCashVoucher('receipt', pettyPaymentLines, ledgers, groups)).toBe(true);
    expect(isPettyCashVoucher('journal', pettyPaymentLines, ledgers, groups)).toBe(false);
    expect(isPettyCashVoucher('payment', bankPaymentLines, ledgers, groups)).toBe(false);

    expect(canRolePostOffline(null)).toBe(true);
    expect(canRolePostOffline('accountant')).toBe(true);

    expect(
      checkOfflineVoucherRolePermission('accountant', 'journal', bankPaymentLines, ledgers, groups),
    ).toBeNull();
    expect(
      checkOfflineVoucherRolePermission(null, 'payment', pettyPaymentLines, ledgers, groups),
    ).toBeNull();
  });
});

describe('voucher party balance summary helpers', () => {
  const fmtAmount = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
  const fmtBalance = (paise: number) => formatBalance(paise, fmtAmount);

  it('orders posted vouchers strictly before target by posting chronology', () => {
    const target = {
      id: 'v-2',
      status: 'posted' as const,
      voucherDate: '2026-12-12',
      postedAt: '2026-12-12T10:00:00.000Z',
      number: 'RV/26-27/0012',
    };
    // Month-end period bill (voucherDate Dec 31) posted earlier (Dec 4) IS before Dec 12 receipt
    expect(
      isVoucherBefore(
        {
          id: 'v-period-bill',
          status: 'posted',
          voucherDate: '2026-12-31',
          postedAt: '2026-12-04T10:51:12.155Z',
          number: 'JV/26-27/0534',
        },
        target,
      ),
    ).toBe(true);
    // Same-day receipt posted earlier IS before target
    expect(
      isVoucherBefore(
        {
          id: 'v-1b',
          status: 'posted',
          voucherDate: '2026-12-12',
          postedAt: '2026-12-12T09:00:00.000Z',
          number: 'RV/26-27/0011',
        },
        target,
      ),
    ).toBe(true);
    // Missing postedAt falls back before timestamped vouchers and compares voucherDate/number/id
    expect(
      isVoucherBefore(
        {
          id: 'v-nopost',
          status: 'posted',
          voucherDate: '2026-12-12',
          postedAt: null,
          number: 'INV-0',
        },
        target,
      ),
    ).toBe(true);
    expect(
      isVoucherBefore(
        { id: 'v-a', status: 'posted', voucherDate: '2026-12-10', postedAt: null, number: 'INV-1' },
        { id: 'v-b', status: 'posted', voucherDate: '2026-12-11', postedAt: null, number: 'INV-2' },
      ),
    ).toBe(true);
    expect(isVoucherBefore(target, target)).toBe(false);
    expect(
      isVoucherBefore(
        { id: 'v-draft', status: 'draft', voucherDate: '2026-12-01', postedAt: null, number: null },
        target,
      ),
    ).toBe(false);
    expect(
      isVoucherBefore(
        {
          id: 'v-later',
          status: 'posted',
          voucherDate: '2026-12-13',
          postedAt: '2026-12-13T08:00:00.000Z',
          number: 'RV/26-27/0013',
        },
        target,
      ),
    ).toBe(false);

    const draftTarget = {
      id: 'v-draft',
      status: 'draft' as const,
      voucherDate: '2026-12-12',
      postedAt: null,
      number: null,
    };
    expect(
      isVoucherBefore(
        {
          id: 'v-same-day',
          status: 'posted',
          voucherDate: '2026-12-12',
          postedAt: '2026-12-12T12:00:00.000Z',
          number: 'INV-3',
        },
        draftTarget,
      ),
    ).toBe(true);
    expect(
      isVoucherBefore(
        {
          id: 'v-month-end',
          status: 'posted',
          voucherDate: '2026-12-31',
          postedAt: '2026-12-04T10:51:12.155Z',
          number: 'JV/26-27/0534',
        },
        draftTarget,
      ),
    ).toBe(true);
  });

  it('builds Old balance -> Received -> Total new balance lines for receipt scenarios', () => {
    // Dr -> Dr (receivable reduced)
    expect(
      buildVoucherPartyBalanceSummaryLines(
        {
          type: 'receipt',
          reversalOf: null,
          partyBalances: [
            {
              partyId: 'p-1',
              partyName: 'DR-JANEESH · Dr. JANEESH',
              side: 'receivable',
              oldBalancePaise: 50_000_000,
              voucherDebitPaise: 0,
              voucherCreditPaise: 25_000_000,
              newBalancePaise: 25_000_000,
            },
          ],
        },
        fmtAmount,
        fmtBalance,
      ),
    ).toEqual([
      { label: 'Old balance', value: '₹500000.00 Dr' },
      { label: 'Received', value: '₹250000.00' },
      { label: 'Total new balance', value: '₹250000.00 Dr', bold: true },
    ]);

    // Cr -> Cr (advance receipt)
    expect(
      buildVoucherPartyBalanceSummaryLines(
        {
          type: 'receipt',
          reversalOf: null,
          partyBalances: [
            {
              partyId: 'p-1',
              partyName: 'DR-JANEESH · Dr. JANEESH',
              side: 'receivable',
              oldBalancePaise: -10_000_000,
              voucherDebitPaise: 0,
              voucherCreditPaise: 5_000_000,
              newBalancePaise: -15_000_000,
            },
          ],
        },
        fmtAmount,
        fmtBalance,
      ),
    ).toEqual([
      { label: 'Old balance', value: '₹100000.00 Cr' },
      { label: 'Received', value: '₹50000.00' },
      { label: 'Total new balance', value: '₹150000.00 Cr', bold: true },
    ]);

    // Dr -> Cr crossover
    expect(
      buildVoucherPartyBalanceSummaryLines(
        {
          type: 'receipt',
          reversalOf: null,
          partyBalances: [
            {
              partyId: 'p-1',
              partyName: 'DR-JANEESH · Dr. JANEESH',
              side: 'receivable',
              oldBalancePaise: 10_000_000,
              voucherDebitPaise: 0,
              voucherCreditPaise: 25_000_000,
              newBalancePaise: -15_000_000,
            },
          ],
        },
        fmtAmount,
        fmtBalance,
      ),
    ).toEqual([
      { label: 'Old balance', value: '₹100000.00 Dr' },
      { label: 'Received', value: '₹250000.00' },
      { label: 'Total new balance', value: '₹150000.00 Cr', bold: true },
    ]);

    // Dr -> 0 settled
    expect(
      buildVoucherPartyBalanceSummaryLines(
        {
          type: 'receipt',
          reversalOf: null,
          partyBalances: [
            {
              partyId: 'p-1',
              partyName: 'DR-JANEESH · Dr. JANEESH',
              side: 'receivable',
              oldBalancePaise: 25_000_000,
              voucherDebitPaise: 0,
              voucherCreditPaise: 25_000_000,
              newBalancePaise: 0,
            },
          ],
        },
        fmtAmount,
        fmtBalance,
      ),
    ).toEqual([
      { label: 'Old balance', value: '₹250000.00 Dr' },
      { label: 'Received', value: '₹250000.00' },
      { label: 'Total new balance', value: '₹0.00', bold: true },
    ]);
  });

  it('handles payment vouchers, reversals, multi-party labels, and party headers', () => {
    expect(
      voucherPartyBalanceMovementLabel(
        'receipt',
        { voucherDebitPaise: 10_000, voucherCreditPaise: 0 },
        true,
      ),
    ).toBe('Reversed (Receipt)');
    expect(
      voucherPartyBalanceMovementLabel(
        'payment',
        { voucherDebitPaise: 0, voucherCreditPaise: 10_000 },
        true,
      ),
    ).toBe('Reversed (Payment)');

    const paymentLines = buildVoucherPartyBalanceSummaryLines(
      {
        type: 'payment',
        reversalOf: null,
        partyBalances: [
          {
            partyId: 'sup-1',
            partyName: 'SUP-01 · Apex Steel',
            side: 'payable',
            oldBalancePaise: -300_000,
            voucherDebitPaise: 100_000,
            voucherCreditPaise: 0,
            newBalancePaise: -200_000,
          },
          {
            partyId: 'sup-2',
            partyName: 'SUP-02 · Metro Cement',
            side: 'payable',
            oldBalancePaise: -500_000,
            voucherDebitPaise: 200_000,
            voucherCreditPaise: 0,
            newBalancePaise: -300_000,
          },
        ],
      },
      fmtAmount,
      fmtBalance,
    );
    expect(paymentLines.map((l) => l.label)).toEqual([
      'Old balance (SUP-01 · Apex Steel)',
      'Paid (SUP-01 · Apex Steel)',
      'Total new balance (SUP-01 · Apex Steel)',
      'Old balance (SUP-02 · Metro Cement)',
      'Paid (SUP-02 · Metro Cement)',
      'Total new balance (SUP-02 · Metro Cement)',
    ]);

    expect(
      voucherPartyHeader({
        type: 'receipt',
        partyBalances: [
          {
            partyId: 'p-1',
            partyName: 'DR-JANEESH · Dr. JANEESH',
            side: 'receivable',
            oldBalancePaise: 0,
            voucherDebitPaise: 0,
            voucherCreditPaise: 25_000_000,
            newBalancePaise: -25_000_000,
          },
        ],
      }),
    ).toEqual({ label: 'Received from', name: 'DR-JANEESH · Dr. JANEESH' });

    expect(
      voucherPartyHeader({
        type: 'payment',
        partyBalances: [
          {
            partyId: 'sup-1',
            partyName: 'SUP-01 · Apex Steel',
            side: 'payable',
            oldBalancePaise: -300_000,
            voucherDebitPaise: 100_000,
            voucherCreditPaise: 0,
            newBalancePaise: -200_000,
          },
        ],
      }),
    ).toEqual({ label: 'Paid to', name: 'SUP-01 · Apex Steel' });
  });
});
