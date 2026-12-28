import { describe, expect, it, vi } from 'vitest';
import {
  NO_DEDUCTIONS,
  type BankAccount,
  type Ledger,
  type LedgerGroup,
} from '@ledgerworks/domain';
import {
  cashOrBankHelperText,
  cashOrBankOptionsForMode,
  filterAdvanceAssetLedgers,
  filterCashAndBankLedgers,
  filterInputGstLedgers,
  filterIntercompanyReceivableLedgers,
  filterReceivableLedgers,
  filterRetentionReceivableLedgers,
  findBankOrCashLedger,
  isCashOrBankLedger,
  ledgerRoleBadge,
  listCategorizedCashAndBankOptions,
  resolveBillPostingLedgers,
  resolveCashOrBankLedger,
  resolveGuidedAccountSuggestions,
} from './defaultLedgers';

function makeLedger(
  id: string,
  name: string,
  nature: Ledger['nature'] = 'asset',
  groupId = 'grp-default',
): Ledger {
  return {
    id,
    companyId: 'co-1',
    name,
    groupId,
    nature,
    balancePaise: 0,
    requiredDimensions: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

const STARTER_ASSETS: Ledger[] = [
  makeLedger('l-cash', 'Cash in Hand', 'asset', 'grp-cash'),
  makeLedger('l-gst', 'Input GST (Claimable)', 'asset', 'grp-gst'),
  makeLedger('l-ret', 'Retention Receivable', 'asset', 'grp-ret'),
  makeLedger('l-adv', 'Site Advances', 'asset', 'grp-adv'),
  makeLedger('l-tds', 'TDS Receivable', 'asset', 'grp-tds'),
  makeLedger('l-ar', 'Trade Receivables', 'asset', 'grp-ar'),
];

const CUSTOM_ASSETS: Ledger[] = [
  makeLedger('c-hdfc', 'HDFC Current Account', 'asset', 'grp-bank'),
  makeLedger('c-cash', 'Site Cash-in-Hand', 'asset', 'grp-cash'),
  makeLedger('c-petty', 'Site Petty Cash Ledger', 'asset', 'grp-cash'),
  makeLedger('c-imprest', 'Site Imprest Cash', 'asset', 'grp-cash'),
  makeLedger('c-empadv', 'Employee Advances', 'asset', 'grp-adv'),
  makeLedger('c-debtors', 'Sundry Debtors', 'asset', 'grp-ar'),
  makeLedger('c-itc', 'Input GST Credit', 'asset', 'grp-gst'),
  makeLedger('c-ret', 'Retention receivable', 'asset', 'grp-ret'),
  makeLedger('c-ic', 'Due from Company B 1234', 'asset', 'grp-ic'),
  makeLedger('c-safe', 'Office Safe', 'asset', 'grp-cash'),
];

const LIABILITY_LEDGER = makeLedger('l-ap', 'Trade Payables', 'liability', 'grp-ap');

describe('defaultLedgers asset filters', () => {
  it('excludes non-bank/cash starter ledgers from filterCashAndBankLedgers', () => {
    const filtered = filterCashAndBankLedgers([...STARTER_ASSETS, LIABILITY_LEDGER]);
    expect(filtered.map((l) => l.name)).toEqual(['Cash in Hand']);
  });

  it('keeps bank, cash, petty cash, imprest, and custom cash accounts in filterCashAndBankLedgers', () => {
    const filtered = filterCashAndBankLedgers([...STARTER_ASSETS, ...CUSTOM_ASSETS]);
    expect(filtered.map((l) => l.name)).toEqual([
      'Cash in Hand',
      'HDFC Current Account',
      'Site Cash-in-Hand',
      'Site Petty Cash Ledger',
      'Site Imprest Cash',
      'Office Safe',
    ]);
  });

  it('uses ledger groups when provided to isCashOrBankLedger', () => {
    const groups: Pick<LedgerGroup, 'id' | 'name'>[] = [
      { id: 'grp-bank', name: 'Bank Accounts' },
      { id: 'grp-cash', name: 'Cash-in-Hand' },
      { id: 'grp-adv', name: 'Deposits and Advances' },
      { id: 'grp-fixed', name: 'Fixed Assets' },
    ];
    const bankLike = makeLedger('x1', 'Operating Escrow', 'asset', 'grp-bank');
    const fixedAsset = makeLedger('x2', 'Concrete Mixer', 'asset', 'grp-fixed');
    const customAdvance = makeLedger('x3', 'Petty Cash Advance', 'asset', 'grp-adv');

    expect(isCashOrBankLedger(bankLike, groups)).toBe(true);
    expect(isCashOrBankLedger(fixedAsset, groups)).toBe(false);
    expect(isCashOrBankLedger(customAdvance, groups)).toBe(false);
  });

  it('filters Input GST ledgers only', () => {
    const filtered = filterInputGstLedgers([...STARTER_ASSETS, ...CUSTOM_ASSETS, LIABILITY_LEDGER]);
    expect(filtered.map((l) => l.name)).toEqual(['Input GST (Claimable)', 'Input GST Credit']);
  });

  it('filters Trade/Sundry Receivable ledgers and excludes retention, TDS, GST, and advances', () => {
    const filtered = filterReceivableLedgers([
      ...STARTER_ASSETS,
      ...CUSTOM_ASSETS,
      LIABILITY_LEDGER,
    ]);
    expect(filtered.map((l) => l.name)).toEqual(['Trade Receivables', 'Sundry Debtors']);
  });

  it('filters Retention Receivable ledgers only', () => {
    const filtered = filterRetentionReceivableLedgers([
      ...STARTER_ASSETS,
      ...CUSTOM_ASSETS,
      LIABILITY_LEDGER,
    ]);
    expect(filtered.map((l) => l.name)).toEqual(['Retention Receivable', 'Retention receivable']);
  });

  it('filters Advance asset ledgers only', () => {
    const filtered = filterAdvanceAssetLedgers([
      ...STARTER_ASSETS,
      ...CUSTOM_ASSETS,
      LIABILITY_LEDGER,
    ]);
    expect(filtered.map((l) => l.name)).toEqual(['Site Advances', 'Employee Advances']);
  });

  it('filters inter-company receivable ledgers without cash/bank or tax/trade control ledgers', () => {
    const filtered = filterIntercompanyReceivableLedgers([
      ...STARTER_ASSETS,
      ...CUSTOM_ASSETS,
      LIABILITY_LEDGER,
    ]);
    expect(filtered.map((l) => l.name)).toEqual(['Due from Company B 1234', 'Office Safe']);
  });

  it('findBankOrCashLedger never falls back to control asset ledgers', () => {
    const controlOnly = STARTER_ASSETS.filter((l) => l.name !== 'Cash in Hand');
    expect(findBankOrCashLedger(controlOnly, 'bank_transfer')).toBeNull();
    expect(findBankOrCashLedger(STARTER_ASSETS, 'cash')?.name).toBe('Cash in Hand');
  });

  it('includes Bank Account starter ledger and matches bank vs cash mode', () => {
    const bankAccount = makeLedger('l-bank', 'Bank Account', 'asset', 'grp-bank');
    const withBank = [...STARTER_ASSETS, bankAccount];
    expect(filterCashAndBankLedgers(withBank).map((l) => l.name)).toEqual([
      'Cash in Hand',
      'Bank Account',
    ]);
    expect(findBankOrCashLedger(withBank, 'bank_transfer')?.name).toBe('Bank Account');
    expect(findBankOrCashLedger(withBank, 'cash')?.name).toBe('Cash in Hand');
  });

  it('resolveCashOrBankLedger calls ensureLedgers when no cash or bank ledger exists', async () => {
    const controlOnly = STARTER_ASSETS.filter((l) => l.name !== 'Cash in Hand');
    const bankAccount = makeLedger('l-bank', 'Bank Account', 'asset', 'grp-bank');
    const ensureLedgers = vi.fn(async () => [...STARTER_ASSETS, bankAccount]);

    const res = await resolveCashOrBankLedger(controlOnly, 'bank_transfer', ensureLedgers);
    expect(ensureLedgers).toHaveBeenCalledTimes(1);
    expect(res.ledger?.name).toBe('Bank Account');

    const direct = await resolveCashOrBankLedger(
      [...STARTER_ASSETS, bankAccount],
      'cash',
      ensureLedgers,
    );
    expect(ensureLedgers).toHaveBeenCalledTimes(1);
    expect(direct.ledger?.name).toBe('Cash in Hand');
  });
});

describe('resolveBillPostingLedgers', () => {
  const BILL_LEDGERS: Ledger[] = [
    makeLedger('b-ap', 'Trade Payables', 'liability', 'grp-ap'),
    makeLedger('b-gst', 'Input GST (Claimable)', 'asset', 'grp-gst'),
    makeLedger('b-tds', 'TDS Payable', 'liability', 'grp-tds'),
    makeLedger('b-ret', 'Retention Payable', 'liability', 'grp-ret'),
    makeLedger('b-adv', 'Site Advances', 'asset', 'grp-adv'),
  ];

  it('resolves simple bill without tax or deductions', () => {
    const res = resolveBillPostingLedgers(
      { taxPaise: 0, tdsPaise: 0, deductions: NO_DEDUCTIONS },
      BILL_LEDGERS,
    );
    expect(res.complete).toBe(true);
    expect(res.missingStarterBacked).toBe(false);
    expect(res.payable?.id).toBe('b-ap');
    expect(res.tax).toBeNull();
    expect(res.tds).toBeNull();
  });

  it('resolves GST, TDS, retention, and advance ledgers when present', () => {
    const res = resolveBillPostingLedgers(
      {
        taxPaise: 1800,
        tdsPaise: 200,
        deductions: {
          ...NO_DEDUCTIONS,
          retentionPaise: 500,
          advanceRecoveryPaise: 1000,
        },
      },
      BILL_LEDGERS,
    );
    expect(res.complete).toBe(true);
    expect(res.payable?.id).toBe('b-ap');
    expect(res.tax?.id).toBe('b-gst');
    expect(res.tds?.id).toBe('b-tds');
    expect(res.retention?.id).toBe('b-ret');
    expect(res.advance?.id).toBe('b-adv');
  });

  it('marks manual recovery/other deductions as incomplete while still pre-resolving starter ledgers', () => {
    const res = resolveBillPostingLedgers(
      {
        taxPaise: 0,
        tdsPaise: 0,
        deductions: {
          ...NO_DEDUCTIONS,
          retentionPaise: 500,
          recoveryPaise: 300,
          otherDeductionPaise: 100,
        },
      },
      BILL_LEDGERS,
    );
    expect(res.complete).toBe(false);
    expect(res.missingStarterBacked).toBe(false);
    expect(res.missingFields).toEqual(['recoveryLedgerId', 'otherDeductionLedgerId']);
    expect(res.payable?.id).toBe('b-ap');
    expect(res.retention?.id).toBe('b-ret');
  });

  it('flags missingStarterBacked when a required starter ledger is absent', () => {
    const res = resolveBillPostingLedgers(
      { taxPaise: 1800, tdsPaise: 200, deductions: NO_DEDUCTIONS },
      [makeLedger('b-ap', 'Trade Payables', 'liability', 'grp-ap')],
    );
    expect(res.complete).toBe(false);
    expect(res.missingStarterBacked).toBe(true);
    expect(res.missingFields).toEqual(['taxLedgerId', 'tdsLedgerId']);
  });
});

describe('resolveGuidedAccountSuggestions', () => {
  const GROUPS: Pick<LedgerGroup, 'id' | 'name'>[] = [
    { id: 'grp-cash', name: 'Cash-in-Hand' },
    { id: 'grp-bank', name: 'Bank Accounts' },
    { id: 'grp-ap', name: 'Sundry Creditors' },
    { id: 'grp-ar', name: 'Sundry Debtors' },
    { id: 'grp-ret-pay', name: 'Retention Payable' },
    { id: 'grp-ret-rec', name: 'Retention Receivable' },
    { id: 'grp-adv', name: 'Deposits and Advances' },
    { id: 'grp-cadv', name: 'Advances from Clients' },
    { id: 'grp-lab', name: 'Labour Charges' },
    { id: 'grp-sub', name: 'Subcontractor Charges' },
    { id: 'grp-mat', name: 'Materials Consumed' },
    { id: 'grp-emp', name: 'Employee Costs' },
    { id: 'grp-site', name: 'Site Expenses' },
    { id: 'grp-inc', name: 'Contract Revenue' },
    { id: 'grp-oinc', name: 'Other Income' },
  ];

  const makeCostLedger = (
    id: string,
    name: string,
    nature: Ledger['nature'],
    groupId: string,
    costCategory?: Ledger['costCategory'],
  ): Ledger => ({
    ...makeLedger(id, name, nature, groupId),
    costCategory: costCategory ?? null,
  });

  const FULL_LEDGERS: Ledger[] = [
    makeCostLedger('l-cash', 'Cash in Hand', 'asset', 'grp-cash'),
    makeCostLedger('l-bank', 'Bank Account', 'asset', 'grp-bank'),
    makeCostLedger('l-ap', 'Trade Payables', 'liability', 'grp-ap'),
    makeCostLedger('l-ret-pay', 'Retention Payable', 'liability', 'grp-ret-pay'),
    makeCostLedger('l-ar', 'Trade Receivables', 'asset', 'grp-ar'),
    makeCostLedger('l-ret-rec', 'Retention Receivable', 'asset', 'grp-ret-rec'),
    makeCostLedger('l-adv', 'Site Advances', 'asset', 'grp-adv'),
    makeCostLedger('l-cadv', 'Client Advances', 'liability', 'grp-cadv'),
    makeCostLedger('l-lab', 'Site Labour Charges', 'expense', 'grp-lab', 'labour'),
    makeCostLedger('l-sub', 'Subcontract Charges', 'expense', 'grp-sub', 'subcontractor'),
    makeCostLedger('l-mat', 'Material Purchases', 'expense', 'grp-mat', 'material'),
    makeCostLedger('l-trv', 'Staff Travel & Conveyance', 'expense', 'grp-emp', 'travel'),
    makeCostLedger('l-site', 'General Site Expenses', 'expense', 'grp-site', 'other'),
    makeCostLedger('l-rev', 'Contract Billing', 'income', 'grp-inc'),
    makeCostLedger('l-oinc', 'Other Income', 'income', 'grp-oinc'),
  ];

  it('returns null default and All accounts group when party is null', () => {
    const res = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: null,
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(res.defaultLedger).toBeNull();
    expect(res.recommended).toEqual([]);
    expect(res.other).toHaveLength(FULL_LEDGERS.length);
    expect(res.options.every((opt) => opt.group === 'All accounts')).toBe(true);
    expect(res.defaultLedgerGroupName).toBe('Sundry Creditors');
  });

  it('suggests Trade Payables (Payable) for labour_contractor Anwar on payment, plus labour expense and advances', () => {
    const res = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'labour_contractor', name: 'Anwar' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(res.defaultLedger?.name).toBe('Trade Payables');
    expect(res.defaultReason).toBe('Payable');
    expect(res.defaultLedgerGroupName).toBe('Sundry Creditors');
    expect(res.recommended.map((l) => l.name)).toEqual([
      'Trade Payables',
      'Retention Payable',
      'Site Labour Charges',
      'Site Advances',
    ]);
    expect(res.options[0]?.group).toBe('Recommended for Labour contractor');
    expect(res.options[0]?.badge).toBe('Payable');
    // No duplicates across recommended and other
    const ids = res.options.map((o) => o.ledger.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(FULL_LEDGERS.length);
  });

  it('prefers party-named liability ledger (e.g. Anwar Payable) or custom Labour Payable when present', () => {
    const customLabourPayable = makeLedger('l-lab-pay', 'Labour Payable', 'liability', 'grp-ap');
    const res1 = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'labour_contractor', name: 'Anwar' },
      ledgers: [...FULL_LEDGERS, customLabourPayable],
      ledgerGroups: GROUPS,
    });
    expect(res1.defaultLedger?.id).toBe('l-lab-pay');

    const anwarPayable = makeLedger('l-anwar-pay', 'Anwar Payable', 'liability', 'grp-ap');
    const res2 = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'labour_contractor', name: 'Anwar' },
      ledgers: [...FULL_LEDGERS, customLabourPayable, anwarPayable],
      ledgerGroups: GROUPS,
    });
    expect(res2.defaultLedger?.id).toBe('l-anwar-pay');
  });

  it('handles subcontractor, supplier, employee, customer, and other on payment', () => {
    const subRes = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'subcontractor', name: 'Apex Civil' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(subRes.defaultLedger?.name).toBe('Trade Payables');
    expect(subRes.recommended.map((l) => l.name)).toContain('Subcontract Charges');

    const supRes = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'supplier', name: 'Shree Cement' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(supRes.defaultLedger?.name).toBe('Trade Payables');
    expect(supRes.recommended.map((l) => l.name)).toContain('Material Purchases');

    const empPayable = makeLedger(
      'l-emp-pay',
      'Employee Reimbursements Payable',
      'liability',
      'grp-ap',
    );
    const empRes = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'employee', name: 'Ramesh' },
      ledgers: [...FULL_LEDGERS, empPayable],
      ledgerGroups: GROUPS,
    });
    expect(empRes.defaultLedger?.id).toBe('l-emp-pay');
    expect(empRes.recommended.map((l) => l.name)).toContain('Staff Travel & Conveyance');

    const custRes = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'customer', name: 'Metro Infra' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(custRes.defaultLedger?.name).toBe('Client Advances');
    expect(custRes.defaultLedgerGroupName).toBe('Advances from Clients');

    const otherRes = resolveGuidedAccountSuggestions({
      voucherType: 'payment',
      party: { type: 'other', name: 'Municipal Corp' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(otherRes.defaultLedger?.name).toBe('Trade Payables');
    expect(otherRes.recommended.map((l) => l.name)).toContain('General Site Expenses');
  });

  it('handles all party types on receipt', () => {
    const custRes = resolveGuidedAccountSuggestions({
      voucherType: 'receipt',
      party: { type: 'customer', name: 'Metro Infra' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(custRes.defaultLedger?.name).toBe('Trade Receivables');
    expect(custRes.defaultReason).toBe('Receivable');
    expect(custRes.recommended.map((l) => l.name)).toContain('Contract Billing');

    const labRes = resolveGuidedAccountSuggestions({
      voucherType: 'receipt',
      party: { type: 'labour_contractor', name: 'Anwar' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(labRes.defaultLedger?.name).toBe('Site Advances');
    expect(labRes.defaultLedgerGroupName).toBe('Deposits and Advances');

    const empAdv = makeLedger('l-emp-adv', 'Employee Advances', 'asset', 'grp-adv');
    const empRes = resolveGuidedAccountSuggestions({
      voucherType: 'receipt',
      party: { type: 'employee', name: 'Ramesh' },
      ledgers: [...FULL_LEDGERS, empAdv],
      ledgerGroups: GROUPS,
    });
    expect(empRes.defaultLedger?.id).toBe('l-emp-adv');

    const otherRes = resolveGuidedAccountSuggestions({
      voucherType: 'receipt',
      party: { type: 'other', name: 'Scrap Buyer' },
      ledgers: FULL_LEDGERS,
      ledgerGroups: GROUPS,
    });
    expect(otherRes.defaultLedger?.name).toBe('Trade Receivables');
    expect(otherRes.recommended.map((l) => l.name)).toContain('Other Income');
  });

  it('produces accurate ledgerRoleBadge labels', () => {
    expect(ledgerRoleBadge(makeLedger('1', 'Trade Payables', 'liability'))).toBe('Payable');
    expect(ledgerRoleBadge(makeLedger('2', 'Client Advances', 'liability'))).toBe('Client Advance');
    expect(ledgerRoleBadge(makeLedger('3', 'Site Advances', 'asset'))).toBe('Advance');
    expect(ledgerRoleBadge(makeLedger('4', 'Trade Receivables', 'asset'))).toBe('Receivable');
    expect(ledgerRoleBadge(makeLedger('5', 'Fixed Assets', 'asset'))).toBe('Asset');
    expect(ledgerRoleBadge(makeLedger('6', 'Site Labour Charges', 'expense'))).toBe('Expense');
    expect(ledgerRoleBadge(makeLedger('7', 'Contract Billing', 'income'))).toBe('Income');
    expect(ledgerRoleBadge(makeLedger('8', 'Share Capital', 'equity'))).toBe('Equity');
  });
});

function makeBankAccount(
  id: string,
  ledgerId: string,
  name: string,
  accountType: BankAccount['accountType'],
  active = true,
): BankAccount {
  return {
    id,
    companyId: 'co-1',
    ledgerId,
    ledgerName: name,
    accountType,
    name,
    bankName: accountType === 'bank' ? name : '',
    accountNumber: '',
    ifsc: '',
    branch: '',
    notes: '',
    active,
    openingBalancePaise: 0,
    currentBalancePaise: 0,
    lastTransactionDate: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('cashOrBankOptionsForMode', () => {
  const groups: Pick<LedgerGroup, 'id' | 'name' | 'parentId'>[] = [
    { id: 'grp-asset', name: 'Assets', parentId: null },
    { id: 'grp-bank', name: 'Bank Accounts', parentId: 'grp-asset' },
    { id: 'grp-cash', name: 'Cash-in-Hand', parentId: 'grp-asset' },
    { id: 'grp-cash-sub', name: 'Site Cash Boxes', parentId: 'grp-cash' },
    { id: 'grp-ar', name: 'Sundry Debtors', parentId: 'grp-asset' },
  ];

  const ledgers: Ledger[] = [
    makeLedger('l-hdfc', 'HDFC Bank Ledger', 'asset', 'grp-bank'),
    makeLedger('l-idbi', 'IDBI Current', 'asset', 'grp-bank'),
    makeLedger('l-kgb', 'KGB Account', 'asset', 'grp-bank'),
    makeLedger('l-old-bank', 'Old Closed Bank', 'asset', 'grp-bank'),
    makeLedger('l-main-cash', 'Cash in Hand', 'asset', 'grp-cash'),
    makeLedger('l-petty', 'Petty Cash', 'asset', 'grp-cash'),
    makeLedger('l-site-cash', 'Kochi Site Drawer', 'asset', 'grp-cash-sub'),
    makeLedger('l-ar', 'Trade Receivables', 'asset', 'grp-ar'),
  ];

  const bankAccounts: BankAccount[] = [
    makeBankAccount('b-hdfc', 'l-hdfc', 'HDFC Current Account', 'bank', true),
    makeBankAccount('b-idbi', 'l-idbi', 'IDBI Operations', 'bank', true),
    makeBankAccount('b-old', 'l-old-bank', 'Closed Axis Bank', 'bank', false),
    makeBankAccount('b-main-cash', 'l-main-cash', 'Main Cash', 'cash', true),
    makeBankAccount('b-petty', 'l-petty', 'Petty Cash Box', 'petty_cash', true),
  ];

  it('filters bank modes to active bank accounts and unlinked Bank Accounts ledgers', () => {
    for (const mode of ['bank_transfer', 'cheque', 'card'] as const) {
      const options = cashOrBankOptionsForMode({
        mode,
        ledgers,
        ledgerGroups: groups,
        bankAccounts,
      });
      expect(options.map((o) => o.label)).toEqual([
        'HDFC Current Account',
        'IDBI Operations',
        'KGB Account',
      ]);
      expect(options.every((o) => o.category === 'bank')).toBe(true);
      expect(options.some((o) => o.ledgerId === 'l-old-bank')).toBe(false);
    }
  });

  it('filters cash mode to cash/petty cash accounts and nested Cash-in-Hand ledgers', () => {
    const options = cashOrBankOptionsForMode({
      mode: 'cash',
      ledgers,
      ledgerGroups: groups,
      bankAccounts,
    });
    expect(options.map((o) => o.label)).toEqual([
      'Main Cash',
      'Petty Cash Box',
      'Kochi Site Drawer',
    ]);
    expect(options.every((o) => o.category === 'cash')).toBe(true);
  });

  it('returns all active cash and bank accounts for other mode, registered first and deduplicated', () => {
    const options = cashOrBankOptionsForMode({
      mode: 'other',
      ledgers,
      ledgerGroups: groups,
      bankAccounts,
    });
    expect(options.map((o) => o.label)).toEqual([
      'HDFC Current Account',
      'IDBI Operations',
      'Main Cash',
      'Petty Cash Box',
      'KGB Account',
      'Kochi Site Drawer',
    ]);
    expect(new Set(options.map((o) => o.ledgerId)).size).toBe(options.length);
  });

  it('falls back to available cash/bank accounts when none exist for the selected mode', () => {
    const onlyCash = [makeLedger('l-only-cash', 'Cash in Hand', 'asset', 'grp-cash')];
    const options = cashOrBankOptionsForMode({
      mode: 'bank_transfer',
      ledgers: onlyCash,
      ledgerGroups: groups,
      bankAccounts: [],
    });
    expect(options.map((o) => o.ledgerId)).toEqual(['l-only-cash']);
  });

  it('preserves an inactive or cross-mode ledger via includeLedgerId', () => {
    const options = cashOrBankOptionsForMode({
      mode: 'cash',
      ledgers,
      ledgerGroups: groups,
      bankAccounts,
      includeLedgerId: 'l-old-bank',
    });
    expect(options.map((o) => o.label)).toEqual([
      'Main Cash',
      'Petty Cash Box',
      'Kochi Site Drawer',
      'Closed Axis Bank',
    ]);
  });

  it('returns clear helper text per mode and direction', () => {
    expect(cashOrBankHelperText('cash', 'in')).toContain('cash or petty cash');
    expect(cashOrBankHelperText('cash', 'out')).toContain('cash or petty cash');
    expect(cashOrBankHelperText('bank_transfer', 'in')).toContain('bank account');
    expect(cashOrBankHelperText('cheque', 'out')).toContain('bank account');
    expect(cashOrBankHelperText('other', 'in')).toContain('cash or bank account');
  });

  it('classifies user-created nested sub-groups and custom group names dynamically', () => {
    const nestedGroups: Pick<LedgerGroup, 'id' | 'name' | 'parentId'>[] = [
      { id: 'g-assets', name: 'Assets', parentId: null },
      { id: 'g-bank', name: 'Bank Accounts', parentId: 'g-assets' },
      { id: 'g-bank-sub', name: 'Project Banks', parentId: 'g-bank' },
      { id: 'g-od', name: 'Bank OD Accounts', parentId: 'g-assets' },
      { id: 'g-cash', name: 'Cash-in-Hand', parentId: 'g-assets' },
      { id: 'g-site-cash', name: 'Site Cash', parentId: 'g-cash' },
      { id: 'g-petty-grp', name: 'Petty Cash Float', parentId: 'g-cash' },
      { id: 'g-exp-bank', name: 'Bank Charges', parentId: null },
    ];
    const nestedLedgers: Ledger[] = [
      makeLedger('nl-bank', 'South Indian Treasury', 'asset', 'g-bank-sub'),
      makeLedger('nl-od', 'Working Capital OD', 'asset', 'g-od'),
      makeLedger('nl-cash', 'Ernakulam Office Wallet', 'asset', 'g-site-cash'),
      makeLedger('nl-petty', 'Supervisor Float', 'asset', 'g-petty-grp'),
      makeLedger('nl-charge', 'Wire Fee', 'expense', 'g-exp-bank'),
    ];

    expect(isCashOrBankLedger(nestedLedgers[0]!, nestedGroups)).toBe(true);
    expect(isCashOrBankLedger(nestedLedgers[1]!, nestedGroups)).toBe(true);
    expect(isCashOrBankLedger(nestedLedgers[2]!, nestedGroups)).toBe(true);
    expect(isCashOrBankLedger(nestedLedgers[3]!, nestedGroups)).toBe(true);
    expect(isCashOrBankLedger(nestedLedgers[4]!, nestedGroups)).toBe(false);

    const categorized = listCategorizedCashAndBankOptions({
      ledgers: nestedLedgers,
      ledgerGroups: nestedGroups,
      bankAccounts: [],
    });
    expect(categorized.map((o) => [o.ledgerId, o.category])).toEqual([
      ['nl-cash', 'cash'],
      ['nl-bank', 'bank'],
      ['nl-petty', 'petty_cash'],
      ['nl-od', 'bank'],
    ]);

    expect(
      cashOrBankOptionsForMode({
        mode: 'bank_transfer',
        ledgers: nestedLedgers,
        ledgerGroups: nestedGroups,
      }).map((o) => o.ledgerId),
    ).toEqual(['nl-bank', 'nl-od']);
    expect(
      cashOrBankOptionsForMode({
        mode: 'cash',
        ledgers: nestedLedgers,
        ledgerGroups: nestedGroups,
      }).map((o) => o.ledgerId),
    ).toEqual(['nl-cash', 'nl-petty']);
  });

  it('never cross-contaminates bank into cash or cash into bank in listCategorizedCashAndBankOptions', () => {
    const bankOnly = [makeLedger('b-1', 'HDFC Main', 'asset', 'grp-bank')];
    const bankRes = listCategorizedCashAndBankOptions({
      ledgers: bankOnly,
      ledgerGroups: groups,
      bankAccounts: [],
    });
    expect(bankRes.filter((o) => o.category === 'bank')).toHaveLength(1);
    expect(bankRes.filter((o) => o.category === 'cash')).toHaveLength(0);
    expect(bankRes.filter((o) => o.category === 'petty_cash')).toHaveLength(0);

    const cashOnly = [makeLedger('c-1', 'Cash Drawer', 'asset', 'grp-cash')];
    const cashRes = listCategorizedCashAndBankOptions({
      ledgers: cashOnly,
      ledgerGroups: groups,
      bankAccounts: [],
    });
    expect(cashRes.filter((o) => o.category === 'cash')).toHaveLength(1);
    expect(cashRes.filter((o) => o.category === 'bank')).toHaveLength(0);
    expect(cashRes.filter((o) => o.category === 'petty_cash')).toHaveLength(0);
  });
});
