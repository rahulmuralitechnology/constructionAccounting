import { describe, expect, it } from 'vitest';
import {
  canRolePostOffline,
  checkOfflineVoucherRolePermission,
  defaultVoucherPrefix,
  exceedsOfflineApprovalLimit,
  formatBalance,
  formatDeviceVoucherNumber,
  formatVoucherNumber,
  hasDeviceNumberPrefix,
  isPettyCashLedger,
  isPettyCashVoucher,
  resolveOfflineApprovalLimit,
  reversalLines,
  reversalNarration,
  validateReversal,
  validateNumberingRule,
  validateVoucher,
  voucherApprovalTitle,
  voucherTotals,
} from './voucher';

describe('voucher numbering', () => {
  it('builds the default prefix from the type and financial year', () => {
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
    expect(canRolePostOffline('company_admin')).toBe(true);
    expect(canRolePostOffline('accountant')).toBe(true);
    expect(canRolePostOffline('cashier')).toBe(true);
    expect(canRolePostOffline('project_manager')).toBe(false);
    expect(canRolePostOffline('auditor')).toBe(false);

    expect(
      checkOfflineVoucherRolePermission('accountant', 'journal', bankPaymentLines, ledgers, groups),
    ).toBeNull();
    expect(
      checkOfflineVoucherRolePermission('cashier', 'payment', pettyPaymentLines, ledgers, groups),
    ).toBeNull();
    expect(
      checkOfflineVoucherRolePermission('cashier', 'journal', pettyPaymentLines, ledgers, groups),
    ).toContain('Cashiers cannot post journal or adjustment vouchers while offline');
    expect(
      checkOfflineVoucherRolePermission('cashier', 'payment', bankPaymentLines, ledgers, groups),
    ).toContain('Cashiers can only post petty cash entries while offline');
    expect(
      checkOfflineVoucherRolePermission('auditor', 'payment', pettyPaymentLines, ledgers, groups),
    ).toContain('does not allow you to post accounting records');
  });

  it('caps offline posting at member approval limits and workflow escalation thresholds', () => {
    const workflows = [
      {
        documentType: 'journal' as const,
        configured: true,
        steps: [
          {
            name: 'Accountant review',
            approverRole: 'approver' as const,
            minAmountPaise: null,
            projectId: null,
          },
          {
            name: 'Director sign-off',
            approverRole: 'company_admin' as const,
            minAmountPaise: 5_000_000,
            projectId: null,
          },
        ],
      },
    ];

    // Owner is uncapped even when workflows or limits exist.
    expect(
      resolveOfflineApprovalLimit({
        role: null,
        memberApprovalLimitPaise: 1_000_000,
        workflows,
        voucherType: 'journal',
      }),
    ).toBeNull();

    // Explicit member approval limit of ₹50,000 allows ₹50,000 and queues ₹50,000.01+ when no stricter workflow exists.
    expect(
      exceedsOfflineApprovalLimit({
        role: 'accountant',
        memberApprovalLimitPaise: 5_000_000,
        workflows: [],
        voucherType: 'journal',
        amountPaise: 5_000_000,
      }),
    ).toBe(false);
    expect(
      exceedsOfflineApprovalLimit({
        role: 'accountant',
        memberApprovalLimitPaise: 5_000_000,
        workflows: [],
        voucherType: 'journal',
        amountPaise: 5_000_001,
      }),
    ).toBe(true);

    // Workflow step requiring company_admin from ₹50,000.00 up caps accountant below ₹50,000, while company_admin itself is not capped by its own step.
    expect(
      exceedsOfflineApprovalLimit({
        role: 'accountant',
        memberApprovalLimitPaise: null,
        workflows,
        voucherType: 'journal',
        amountPaise: 1_200_000,
      }),
    ).toBe(false);
    expect(
      exceedsOfflineApprovalLimit({
        role: 'accountant',
        memberApprovalLimitPaise: null,
        workflows,
        voucherType: 'journal',
        amountPaise: 5_000_000,
      }),
    ).toBe(true);
    expect(
      exceedsOfflineApprovalLimit({
        role: 'company_admin',
        memberApprovalLimitPaise: null,
        workflows,
        voucherType: 'journal',
        amountPaise: 7_500_000,
      }),
    ).toBe(false);

    expect(
      voucherApprovalTitle({
        type: 'journal',
        voucherDate: '2026-11-14',
        narration: 'Steel mobilization adjustment',
      }),
    ).toBe('Journal voucher (2026-11-14) — Steel mobilization adjustment');
  });
});
