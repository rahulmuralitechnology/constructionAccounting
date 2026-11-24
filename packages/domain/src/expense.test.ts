import { describe, expect, it } from 'vitest';
import { diffRecords } from './audit';
import {
  applyCategoryDefaults,
  BUILT_IN_EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_AUDIT_FIELDS,
  expenseApprovalTitle,
  expenseCategoryAuditView,
  expensePayeeLabel,
  expenseTotals,
  isExpenseInProjectScope,
  nextExpenseNumber,
  officeExpensePostingLines,
  officeExpenseVoucherNarration,
  officeExpenseVoucherType,
  validateExpenseCategory,
  validateExpenseCategoryUpdate,
  validateOfficeExpense,
  validateOfficeExpensePosting,
  type ExpenseCategoryDefaultsSource,
  type OfficeExpenseInput,
} from './expense';
import type { LedgerNature } from './ledger';

describe('office expense domain rules (F4.01)', () => {
  it('includes all 10 required built-in expense categories', () => {
    expect(BUILT_IN_EXPENSE_CATEGORIES).toEqual([
      'Rent',
      'Electricity',
      'Water',
      'Internet',
      'Telephone',
      'Stationery',
      'Repairs',
      'Cleaning',
      'Subscriptions',
      'Supplies',
    ]);
  });

  it('validates custom expense category names and rejects case-insensitive duplicates', () => {
    expect(validateExpenseCategory({ name: '   ' }, BUILT_IN_EXPENSE_CATEGORIES)).toEqual({
      name: 'Enter the category name.',
    });
    expect(validateExpenseCategory({ name: 'electricity' }, BUILT_IN_EXPENSE_CATEGORIES)).toEqual({
      name: 'A category with this name already exists.',
    });
    expect(
      validateExpenseCategory({ name: 'Courier & Postage' }, BUILT_IN_EXPENSE_CATEGORIES),
    ).toEqual({});
  });

  it('allocates sequential EXP-00001 numbers per company', () => {
    expect(nextExpenseNumber([])).toBe('EXP-00001');
    expect(nextExpenseNumber(['EXP-00001', 'EXP-00009', 'EXP-00004'])).toBe('EXP-00010');
  });

  it('computes GST and total paise accurately', () => {
    expect(expenseTotals(850_000, 18)).toEqual({
      amountPaise: 850_000,
      taxPaise: 153_000,
      totalPaise: 1_003_000,
    });
    expect(expenseTotals(1_200_000, 0)).toEqual({
      amountPaise: 1_200_000,
      taxPaise: 0,
      totalPaise: 1_200_000,
    });
  });

  it('validates office expense input fields', () => {
    const valid: OfficeExpenseInput = {
      expenseDate: '2026-11-15',
      categoryId: 'cat-electricity',
      expenseLedgerId: 'led-elec',
      partyId: null,
      vendorName: 'MSEDCL',
      reference: 'EB-2026-11',
      description: 'Head office November electricity bill',
      narration: 'Meter #88412',
      amountPaise: 850_000,
      taxRate: 18,
      departmentId: 'dept-admin',
      projectId: 'proj-hq',
      siteId: null,
    };
    expect(validateOfficeExpense(valid)).toEqual({});

    const invalid = validateOfficeExpense({
      ...valid,
      expenseDate: 'bad',
      categoryId: '',
      expenseLedgerId: '',
      description: '  ',
      amountPaise: 0,
      taxRate: 15,
    });
    expect(invalid).toEqual({
      expenseDate: 'Enter the expense date.',
      categoryId: 'Choose an expense category.',
      expenseLedgerId: 'Choose an expense ledger.',
      description: 'Describe the expense.',
      amountPaise: 'Enter a positive expense amount.',
      taxRate: 'Choose a valid GST rate.',
    });
  });

  it('enforces approved-only posting and generates balanced payment or journal voucher lines', () => {
    const ledgers = new Map<string, { id: string; nature: LedgerNature }>([
      ['led-elec', { id: 'led-elec', nature: 'expense' }],
      ['led-bank', { id: 'led-bank', nature: 'asset' }],
      ['led-gst', { id: 'led-gst', nature: 'asset' }],
      ['led-payable', { id: 'led-payable', nature: 'liability' }],
    ]);

    expect(
      validateOfficeExpensePosting(
        { status: 'draft', taxPaise: 0, expenseLedgerId: 'led-elec' },
        { paidFromLedgerId: 'led-bank', taxLedgerId: null },
        ledgers,
      ).statusError,
    ).toBe('Approve the office expense before posting it.');

    expect(
      validateOfficeExpensePosting(
        { status: 'approved', taxPaise: 153_000, expenseLedgerId: 'led-elec' },
        { paidFromLedgerId: 'led-bank', taxLedgerId: null },
        ledgers,
      ).fieldErrors,
    ).toEqual({ taxLedgerId: 'Choose the input GST ledger.' });

    expect(
      validateOfficeExpensePosting(
        { status: 'approved', taxPaise: 153_000, expenseLedgerId: 'led-elec' },
        { paidFromLedgerId: 'led-bank', taxLedgerId: 'led-gst' },
        ledgers,
      ),
    ).toEqual({ statusError: null, fieldErrors: {} });

    expect(officeExpenseVoucherType('asset')).toBe('payment');
    expect(officeExpenseVoucherType('liability')).toBe('journal');

    const bankLines = officeExpensePostingLines(
      {
        expenseLedgerId: 'led-elec',
        amountPaise: 850_000,
        taxPaise: 153_000,
        totalPaise: 1_003_000,
        partyId: 'pty-vendor',
        departmentId: 'dept-1',
        projectId: 'proj-1',
        siteId: null,
      },
      { paidFromLedgerId: 'led-bank', taxLedgerId: 'led-gst' },
      'asset',
    );
    expect(bankLines).toEqual([
      {
        ledgerId: 'led-elec',
        debitPaise: 850_000,
        creditPaise: 0,
        dimensions: { department: 'dept-1', project: 'proj-1' },
      },
      {
        ledgerId: 'led-gst',
        debitPaise: 153_000,
        creditPaise: 0,
      },
      {
        ledgerId: 'led-bank',
        debitPaise: 0,
        creditPaise: 1_003_000,
      },
    ]);

    const payableLines = officeExpensePostingLines(
      {
        expenseLedgerId: 'led-elec',
        amountPaise: 850_000,
        taxPaise: 0,
        totalPaise: 850_000,
        partyId: 'pty-vendor',
        departmentId: null,
        projectId: null,
        siteId: null,
      },
      { paidFromLedgerId: 'led-payable', taxLedgerId: null },
      'liability',
    );
    expect(payableLines).toEqual([
      {
        ledgerId: 'led-elec',
        debitPaise: 850_000,
        creditPaise: 0,
      },
      {
        ledgerId: 'led-payable',
        debitPaise: 0,
        creditPaise: 850_000,
        partyId: 'pty-vendor',
      },
    ]);
  });

  it('builds titles, narrations, and project scope checks', () => {
    expect(expensePayeeLabel({ partyName: 'SUP-01 — MSEDCL', vendorName: 'Ignored' })).toBe(
      'SUP-01 — MSEDCL',
    );
    expect(
      expenseApprovalTitle({
        expenseNumber: 'EXP-00001',
        categoryName: 'Electricity',
        description: 'November power bill',
        payeeLabel: 'MSEDCL',
      }),
    ).toBe('EXP-00001 — Electricity: November power bill (MSEDCL)');
    expect(
      officeExpenseVoucherNarration({
        expenseNumber: 'EXP-00001',
        categoryName: 'Electricity',
        description: 'November power bill',
        payeeLabel: 'MSEDCL',
        reference: 'EB-99',
        narration: 'Head office',
      }),
    ).toBe(
      'Office expense EXP-00001 (Electricity) — November power bill · MSEDCL [Ref: EB-99] — Head office',
    );
    expect(isExpenseInProjectScope({ projectId: 'proj-1' }, new Set(['proj-1']))).toBe(true);
    expect(isExpenseInProjectScope({ projectId: null }, new Set(['proj-1']))).toBe(false);
  });
});

describe('expense category mapping rules (F4.02)', () => {
  it('validates updates for built-in vs custom categories', () => {
    expect(
      validateExpenseCategoryUpdate(
        { name: 'Electricity', isSystem: true },
        { defaultLedgerId: 'led-elec', defaultDepartmentId: 'dept-ho' },
        ['Rent', 'Water'],
      ),
    ).toEqual({});

    expect(
      validateExpenseCategoryUpdate(
        { name: 'Electricity', isSystem: true },
        { name: 'Power & Utilities' },
        ['Rent'],
      ),
    ).toEqual({
      name: 'Built-in expense category names cannot be changed.',
    });

    expect(
      validateExpenseCategoryUpdate({ name: 'Electricity', isSystem: true }, { active: false }, [
        'Rent',
      ]),
    ).toEqual({
      active: 'Built-in expense categories cannot be deactivated.',
    });

    expect(
      validateExpenseCategoryUpdate({ name: 'Courier', isSystem: false }, { name: '  rent  ' }, [
        'Rent',
        'Electricity',
      ]),
    ).toEqual({
      name: 'A category with this name already exists.',
    });

    expect(
      validateExpenseCategoryUpdate(
        { name: 'Courier', isSystem: false },
        { name: 'Courier & Dispatch', active: false },
        ['Rent', 'Electricity'],
      ),
    ).toEqual({});
  });

  it('auto-fills mapped ledger and optional department, project, and site when selecting or switching categories', () => {
    const electricityMap: ExpenseCategoryDefaultsSource = {
      defaultLedgerId: 'led-elec-a',
      defaultDepartmentId: 'dept-ho',
      defaultProjectId: 'proj-hq',
      defaultSiteId: 'site-main',
    };

    const blankApplied = applyCategoryDefaults(electricityMap, {
      expenseLedgerId: '',
      departmentId: null,
      projectId: null,
      siteId: null,
    });
    expect(blankApplied).toEqual({
      expenseLedgerId: 'led-elec-a',
      departmentId: 'dept-ho',
      projectId: 'proj-hq',
      siteId: 'site-main',
    });

    // Switching to another category updates mapped defaults and clears defaults that came from the previous category.
    const rentMap: ExpenseCategoryDefaultsSource = {
      defaultLedgerId: 'led-rent',
      defaultDepartmentId: 'dept-admin',
      defaultProjectId: null,
      defaultSiteId: null,
    };
    const switched = applyCategoryDefaults(rentMap, blankApplied, electricityMap);
    expect(switched).toEqual({
      expenseLedgerId: 'led-rent',
      departmentId: 'dept-admin',
      projectId: null,
      siteId: null,
    });

    // Manual overrides on fields where the next category has no default are preserved.
    const manualPreserved = applyCategoryDefaults(
      rentMap,
      {
        expenseLedgerId: 'led-elec-a',
        departmentId: 'dept-ho',
        projectId: 'proj-custom-manual',
        siteId: 'site-custom-manual',
      },
      electricityMap,
    );
    expect(manualPreserved).toEqual({
      expenseLedgerId: 'led-rent',
      departmentId: 'dept-admin',
      projectId: 'proj-custom-manual',
      siteId: 'site-custom-manual',
    });
  });

  it('diffs category mapping audit changes cleanly', () => {
    const before = expenseCategoryAuditView({
      name: 'Electricity',
      active: true,
      defaultLedgerName: 'Office electricity',
      defaultDepartmentName: 'ADM · Head Office',
      defaultProjectName: null,
      defaultSiteName: null,
    });
    const after = expenseCategoryAuditView({
      name: 'Electricity',
      active: true,
      defaultLedgerName: 'Site power & utilities',
      defaultDepartmentName: null,
      defaultProjectName: 'PRJ-01 · Metro Depot',
      defaultSiteName: 'SITE-01 · Yard A',
    });
    expect(diffRecords(before, after, EXPENSE_CATEGORY_AUDIT_FIELDS)).toEqual([
      {
        field: 'defaultLedgerName',
        label: 'Default expense ledger',
        before: 'Office electricity',
        after: 'Site power & utilities',
      },
      {
        field: 'defaultDepartmentName',
        label: 'Default department',
        before: 'ADM · Head Office',
        after: null,
      },
      {
        field: 'defaultProjectName',
        label: 'Default project',
        before: null,
        after: 'PRJ-01 · Metro Depot',
      },
      {
        field: 'defaultSiteName',
        label: 'Default site',
        before: null,
        after: 'SITE-01 · Yard A',
      },
    ]);
  });

  it('supports configurable tax codes with basis-point rates on office expenses', () => {
    expect(expenseTotals(100_000, 13, 1250)).toEqual({
      amountPaise: 100_000,
      taxPaise: 12_500,
      totalPaise: 112_500,
    });
    expect(
      validateOfficeExpense({
        expenseDate: '2026-11-15',
        categoryId: 'cat-1',
        expenseLedgerId: 'led-1',
        partyId: null,
        vendorName: 'MSEDCL',
        reference: '',
        description: 'Custom tax expense',
        narration: '',
        amountPaise: 100_000,
        taxRate: 13,
        taxCodeId: 'tc-1',
        taxRateBp: 1250,
        departmentId: null,
        projectId: null,
        siteId: null,
      }),
    ).toEqual({});
  });
});
