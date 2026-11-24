import { describe, expect, it } from 'vitest';
import {
  buildIntercompanyPostingPair,
  canApproveIntercompany,
  canCreateIntercompany,
  canEditIntercompany,
  canSubmitIntercompany,
  canViewIntercompany,
  describeIntercompanyPostingSide,
  intercompanyApprovalBlocker,
  nextIntercompanyNumber,
  normalizeIntercompanyInput,
  validateIntercompanyInput,
  validateIntercompanyLedgerNatures,
  validateRejectionReason,
  type IntercompanyInput,
} from './intercompany';
import { MAX_LINE_PAISE, voucherTotals } from './voucher';

function ex16Input(overrides: Partial<IntercompanyInput> = {}): IntercompanyInput {
  return {
    txnDate: '2026-11-20',
    txnType: 'shared_expense',
    sourceCompanyId: 'comp-a',
    targetCompanyId: 'comp-b',
    totalAmountPaise: 1_200_000, // ₹12,000.00
    allocatedAmountPaise: 400_000, // ₹4,000.00
    sourcePrimaryLedgerId: 'led-a-electricity',
    sourceSettlementLedgerId: 'led-a-bank',
    sourceIntercompanyLedgerId: 'led-a-due-from-b',
    targetPrimaryLedgerId: 'led-b-electricity',
    targetIntercompanyLedgerId: 'led-b-due-to-a',
    narration: 'Shared site electricity bill for November',
    ...overrides,
  };
}

describe('intercompany domain', () => {
  describe('nextIntercompanyNumber', () => {
    it('formats sequential IC-00001 numbers from existing codes', () => {
      expect(nextIntercompanyNumber([])).toBe('IC-00001');
      expect(nextIntercompanyNumber(['IC-00001', 'IC-00009'])).toBe('IC-00010');
      expect(nextIntercompanyNumber(['OTHER-99', 'IC-00004'])).toBe('IC-00005');
    });
  });

  describe('normalizeIntercompanyInput', () => {
    it('trims whitespace and clears settlement ledger for charges', () => {
      const normalized = normalizeIntercompanyInput(
        ex16Input({
          txnDate: ' 2026-11-20 ',
          txnType: 'charge',
          allocatedAmountPaise: 1_200_000,
          sourceSettlementLedgerId: 'led-a-bank',
          narration: '  Management charge  ',
        }),
      );
      expect(normalized.txnDate).toBe('2026-11-20');
      expect(normalized.sourceSettlementLedgerId).toBeNull();
      expect(normalized.narration).toBe('Management charge');
    });
  });

  describe('validateIntercompanyInput', () => {
    it('accepts valid Ex 16 shared expense input', () => {
      expect(validateIntercompanyInput(ex16Input())).toEqual({});
    });

    it('accepts 100% allocated shared expense without sourcePrimaryLedgerId', () => {
      expect(
        validateIntercompanyInput(
          ex16Input({
            totalAmountPaise: 400_000,
            allocatedAmountPaise: 400_000,
            sourcePrimaryLedgerId: null,
          }),
        ),
      ).toEqual({});
    });

    it('rejects same source and target company', () => {
      const errors = validateIntercompanyInput(
        ex16Input({ sourceCompanyId: 'comp-a', targetCompanyId: 'comp-a' }),
      );
      expect(errors.targetCompanyId).toBe('Company B must be different from Company A.');
    });

    it('rejects invalid dates, zero/negative/oversized amounts, and allocated > total', () => {
      expect(validateIntercompanyInput(ex16Input({ txnDate: '2026-02-30' })).txnDate).toBeDefined();
      expect(
        validateIntercompanyInput(ex16Input({ totalAmountPaise: 0 })).totalAmountPaise,
      ).toBeDefined();
      expect(
        validateIntercompanyInput(ex16Input({ allocatedAmountPaise: -100 })).allocatedAmountPaise,
      ).toBeDefined();
      expect(
        validateIntercompanyInput(ex16Input({ totalAmountPaise: MAX_LINE_PAISE + 1 }))
          .totalAmountPaise,
      ).toBeDefined();
      expect(
        validateIntercompanyInput(
          ex16Input({ totalAmountPaise: 400_000, allocatedAmountPaise: 500_000 }),
        ).allocatedAmountPaise,
      ).toBe('Allocated amount cannot exceed the total amount.');
    });

    it('requires allocated === total for loan, transfer, and charge', () => {
      for (const txnType of ['loan', 'transfer', 'charge'] as const) {
        const errors = validateIntercompanyInput(
          ex16Input({
            txnType,
            totalAmountPaise: 1_000_000,
            allocatedAmountPaise: 600_000,
          }),
        );
        expect(errors.allocatedAmountPaise).toBe(
          'For loans, transfers, and charges, the allocated amount must equal the total amount.',
        );
      }
    });

    it('requires sourcePrimaryLedgerId when shared_expense has total > allocated', () => {
      const errors = validateIntercompanyInput(ex16Input({ sourcePrimaryLedgerId: null }));
      expect(errors.sourcePrimaryLedgerId).toBe(
        'Choose Company A’s own expense or asset ledger for its share.',
      );
    });

    it('rejects reusing the same ledger on both sides within Company A or Company B', () => {
      const sameA = validateIntercompanyInput(
        ex16Input({ sourcePrimaryLedgerId: 'led-a-due-from-b' }),
      );
      expect(sameA.sourcePrimaryLedgerId).toBeDefined();

      const sameSettlementA = validateIntercompanyInput(
        ex16Input({ sourceSettlementLedgerId: 'led-a-due-from-b' }),
      );
      expect(sameSettlementA.sourceSettlementLedgerId).toBeDefined();

      const sameB = validateIntercompanyInput(
        ex16Input({ targetIntercompanyLedgerId: 'led-b-electricity' }),
      );
      expect(sameB.targetIntercompanyLedgerId).toBeDefined();
    });
  });

  describe('validateIntercompanyLedgerNatures', () => {
    it('enforces asset for Due from B and liability for Due to A', () => {
      const errors = validateIntercompanyLedgerNatures({
        txnType: 'shared_expense',
        totalAmountPaise: 1_200_000,
        allocatedAmountPaise: 400_000,
        sourcePrimaryLedger: { nature: 'expense' },
        sourceSettlementLedger: { nature: 'asset' },
        sourceIntercompanyLedger: { nature: 'liability' },
        targetPrimaryLedger: { nature: 'expense' },
        targetIntercompanyLedger: { nature: 'asset' },
      });
      expect(errors.sourceIntercompanyLedgerId).toContain('Asset');
      expect(errors.targetIntercompanyLedgerId).toContain('Liability');
    });

    it('accepts valid natures across all 4 types', () => {
      expect(
        validateIntercompanyLedgerNatures({
          txnType: 'shared_expense',
          totalAmountPaise: 1_200_000,
          allocatedAmountPaise: 400_000,
          sourcePrimaryLedger: { nature: 'expense' },
          sourceSettlementLedger: { nature: 'liability' },
          sourceIntercompanyLedger: { nature: 'asset' },
          targetPrimaryLedger: { nature: 'expense' },
          targetIntercompanyLedger: { nature: 'liability' },
        }),
      ).toEqual({});

      expect(
        validateIntercompanyLedgerNatures({
          txnType: 'charge',
          totalAmountPaise: 500_000,
          allocatedAmountPaise: 500_000,
          sourcePrimaryLedger: { nature: 'income' },
          sourceSettlementLedger: null,
          sourceIntercompanyLedger: { nature: 'asset' },
          targetPrimaryLedger: { nature: 'expense' },
          targetIntercompanyLedger: { nature: 'liability' },
        }),
      ).toEqual({});

      expect(
        validateIntercompanyLedgerNatures({
          txnType: 'loan',
          totalAmountPaise: 500_000,
          allocatedAmountPaise: 500_000,
          sourcePrimaryLedger: { nature: 'asset' },
          sourceSettlementLedger: { nature: 'asset' },
          sourceIntercompanyLedger: { nature: 'asset' },
          targetPrimaryLedger: { nature: 'asset' },
          targetIntercompanyLedger: { nature: 'liability' },
        }),
      ).toEqual({});
    });
  });

  describe('buildIntercompanyPostingPair', () => {
    it('builds Ex 16 balanced vouchers in both companies for partial shared_expense', () => {
      const pair = buildIntercompanyPostingPair({
        documentNumber: 'IC-00001',
        txnDate: '2026-11-20',
        txnType: 'shared_expense',
        totalAmountPaise: 1_200_000,
        allocatedAmountPaise: 400_000,
        sourceCompanyCode: 'COMPA',
        sourceCompanyName: 'Company A',
        targetCompanyCode: 'COMPB',
        targetCompanyName: 'Company B',
        sourcePrimaryLedgerId: 'led-a-elec',
        sourceSettlementLedgerId: 'led-a-bank',
        sourceIntercompanyLedgerId: 'led-a-due-from-b',
        targetPrimaryLedgerId: 'led-b-elec',
        targetIntercompanyLedgerId: 'led-b-due-to-a',
        narration: 'November power bill',
      });

      expect(pair.sourceVoucherType).toBe('journal');
      expect(pair.targetVoucherType).toBe('journal');
      expect(pair.sourceLines).toEqual([
        {
          ledgerId: 'led-a-elec',
          debitPaise: 800_000,
          creditPaise: 0,
          dimensions: {},
          partyId: null,
        },
        {
          ledgerId: 'led-a-due-from-b',
          debitPaise: 400_000,
          creditPaise: 0,
          dimensions: {},
          partyId: null,
        },
        {
          ledgerId: 'led-a-bank',
          debitPaise: 0,
          creditPaise: 1_200_000,
          dimensions: {},
          partyId: null,
        },
      ]);
      expect(pair.targetLines).toEqual([
        {
          ledgerId: 'led-b-elec',
          debitPaise: 400_000,
          creditPaise: 0,
          dimensions: {},
          partyId: null,
        },
        {
          ledgerId: 'led-b-due-to-a',
          debitPaise: 0,
          creditPaise: 400_000,
          dimensions: {},
          partyId: null,
        },
      ]);

      expect(voucherTotals(pair.sourceLines)).toEqual({
        debit: 1_200_000,
        credit: 1_200_000,
        difference: 0,
        balanced: true,
      });
      expect(voucherTotals(pair.targetLines)).toEqual({
        debit: 400_000,
        credit: 400_000,
        difference: 0,
        balanced: true,
      });

      const names = new Map([
        ['led-a-elec', 'Electricity Expense'],
        ['led-a-due-from-b', 'Due from Company B'],
        ['led-a-bank', 'Bank Account'],
        ['led-b-elec', 'Electricity Expense'],
        ['led-b-due-to-a', 'Due to Company A'],
      ]);
      expect(describeIntercompanyPostingSide(pair.sourceLines, names)).toBe(
        'Dr Electricity Expense ₹8,000.00, Dr Due from Company B ₹4,000.00 / Cr Bank Account ₹12,000.00',
      );
      expect(describeIntercompanyPostingSide(pair.targetLines, names)).toBe(
        'Dr Electricity Expense ₹4,000.00 / Cr Due to Company A ₹4,000.00',
      );
    });

    it('builds 2-line balanced vouchers when shared_expense is 100% allocated', () => {
      const pair = buildIntercompanyPostingPair({
        documentNumber: 'IC-00002',
        txnDate: '2026-11-20',
        txnType: 'shared_expense',
        totalAmountPaise: 400_000,
        allocatedAmountPaise: 400_000,
        sourceCompanyCode: 'COMPA',
        sourceCompanyName: 'Company A',
        targetCompanyCode: 'COMPB',
        targetCompanyName: 'Company B',
        sourcePrimaryLedgerId: 'led-a-bank',
        sourceSettlementLedgerId: 'led-a-bank',
        sourceIntercompanyLedgerId: 'led-a-due-from-b',
        targetPrimaryLedgerId: 'led-b-elec',
        targetIntercompanyLedgerId: 'led-b-due-to-a',
        narration: '',
      });
      expect(pair.sourceLines).toHaveLength(2);
      expect(voucherTotals(pair.sourceLines).balanced).toBe(true);
      expect(voucherTotals(pair.targetLines).balanced).toBe(true);
    });

    it('builds strictly balanced lines for charge, loan, and transfer', () => {
      for (const txnType of ['charge', 'loan', 'transfer'] as const) {
        const pair = buildIntercompanyPostingPair({
          documentNumber: 'IC-00003',
          txnDate: '2026-11-20',
          txnType,
          totalAmountPaise: 5_000_000,
          allocatedAmountPaise: 5_000_000,
          sourceCompanyCode: 'COMPA',
          sourceCompanyName: 'Company A',
          targetCompanyCode: 'COMPB',
          targetCompanyName: 'Company B',
          sourcePrimaryLedgerId: 'led-a-recovery',
          sourceSettlementLedgerId: txnType === 'charge' ? null : 'led-a-bank',
          sourceIntercompanyLedgerId: 'led-a-due-from-b',
          targetPrimaryLedgerId: txnType === 'charge' ? 'led-b-exp' : 'led-b-bank',
          targetIntercompanyLedgerId: 'led-b-due-to-a',
          narration: `${txnType} test`,
        });

        expect(pair.sourceLines).toHaveLength(2);
        expect(pair.targetLines).toHaveLength(2);
        expect(voucherTotals(pair.sourceLines)).toEqual({
          debit: 5_000_000,
          credit: 5_000_000,
          difference: 0,
          balanced: true,
        });
        expect(voucherTotals(pair.targetLines)).toEqual({
          debit: 5_000_000,
          credit: 5_000_000,
          difference: 0,
          balanced: true,
        });
      }
    });

    it('rejects mismatched allocations for loan/transfer/charge', () => {
      expect(() =>
        buildIntercompanyPostingPair({
          documentNumber: 'IC-00004',
          txnDate: '2026-11-20',
          txnType: 'loan',
          totalAmountPaise: 500_000,
          allocatedAmountPaise: 400_000,
          sourceCompanyCode: 'COMPA',
          sourceCompanyName: 'Company A',
          targetCompanyCode: 'COMPB',
          targetCompanyName: 'Company B',
          sourcePrimaryLedgerId: 'led-a-bank',
          sourceSettlementLedgerId: 'led-a-bank',
          sourceIntercompanyLedgerId: 'led-a-due-from-b',
          targetPrimaryLedgerId: 'led-b-bank',
          targetIntercompanyLedgerId: 'led-b-due-to-a',
          narration: '',
        }),
      ).toThrow(RangeError);
    });
  });

  describe('dual-company permissions and approval blockers', () => {
    it('enforces dual-company accounting roles accurately', () => {
      expect(canViewIntercompany('accountant', 'auditor')).toBe(true);
      expect(canCreateIntercompany('accountant', 'accountant')).toBe(true);
      expect(canCreateIntercompany('accountant', 'auditor')).toBe(false);
      expect(canEditIntercompany('accountant', 'accountant')).toBe(true);
      expect(canSubmitIntercompany('accountant', 'accountant')).toBe(true);
      expect(canApproveIntercompany('accountant', 'accountant')).toBe(false);
      expect(canApproveIntercompany('approver', 'accountant')).toBe(false);
      expect(canApproveIntercompany('approver', 'approver')).toBe(true);
      expect(canApproveIntercompany('company_admin', 'approver')).toBe(true);
      expect(canApproveIntercompany(null, null)).toBe(true);
    });

    it('blocks non-approvers, drafts, and non-owner self-approval while allowing owner', () => {
      expect(
        intercompanyApprovalBlocker({
          status: 'draft',
          sourceRole: null,
          targetRole: null,
          submittedById: 'u1',
          actorId: 'owner',
          isOwner: true,
        })?.code,
      ).toBe('CONFLICT');

      expect(
        intercompanyApprovalBlocker({
          status: 'submitted',
          sourceRole: 'accountant',
          targetRole: 'accountant',
          submittedById: 'u1',
          actorId: 'u1',
          isOwner: false,
        })?.code,
      ).toBe('FORBIDDEN');

      expect(
        intercompanyApprovalBlocker({
          status: 'submitted',
          sourceRole: 'approver',
          targetRole: 'approver',
          submittedById: 'u1',
          actorId: 'u1',
          isOwner: false,
        })?.code,
      ).toBe('FORBIDDEN');

      expect(
        intercompanyApprovalBlocker({
          status: 'submitted',
          sourceRole: 'approver',
          targetRole: 'approver',
          submittedById: 'u1',
          actorId: 'u2',
          isOwner: false,
        }),
      ).toBeNull();

      expect(
        intercompanyApprovalBlocker({
          status: 'submitted',
          sourceRole: null,
          targetRole: null,
          submittedById: 'owner',
          actorId: 'owner',
          isOwner: true,
        }),
      ).toBeNull();

      expect(validateRejectionReason('   ')).toBe(
        'Enter a reason for rejecting this inter-company transaction.',
      );
      expect(validateRejectionReason('Wrong allocation')).toBeNull();
    });
  });
});
