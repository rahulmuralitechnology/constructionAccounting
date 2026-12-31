import { describe, expect, it } from 'vitest';
import type { BankAccount, Ledger, LedgerGroup, PettyCashFundSummary } from '@ledgerworks/domain';
import { buildMaterialSourceOptions } from './materialSourceOptions';

const GROUPS: LedgerGroup[] = [
  {
    id: 'grp-cash',
    companyId: 'co-1',
    name: 'Cash-in-Hand',
    nature: 'asset',
    parentId: null,
    isPrimary: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'grp-bank',
    companyId: 'co-1',
    name: 'Bank Accounts',
    nature: 'asset',
    parentId: null,
    isPrimary: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

function makeLedger(id: string, name: string, groupId: string): Ledger {
  return {
    id,
    companyId: 'co-1',
    name,
    groupId,
    nature: 'asset',
    balancePaise: 0,
    requiredDimensions: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeBankAccount(
  id: string,
  name: string,
  accountType: BankAccount['accountType'],
  ledgerId: string,
  active = true,
): BankAccount {
  return {
    id,
    companyId: 'co-1',
    ledgerId,
    ledgerName: name,
    accountType,
    name,
    bankName: '',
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

function makeFund(
  id: string,
  name: string,
  ledgerId: string,
  custodianName = '',
  active = true,
): PettyCashFundSummary {
  return {
    id,
    companyId: 'co-1',
    name,
    custodianId: `cust-${id}`,
    custodianCode: 'C1',
    custodianName,
    ledgerId,
    ledgerName: name,
    authorizedFloatPaise: 100000,
    departmentId: null,
    departmentName: null,
    projectId: null,
    projectName: null,
    siteId: null,
    siteName: null,
    active,
    openingBalancePaise: 0,
    totalFloatsAndReplenishmentsPaise: 0,
    totalVouchersPaise: 0,
  } as PettyCashFundSummary;
}

describe('buildMaterialSourceOptions', () => {
  it('keeps a shared-ledger cash account visible under Cash Accounts when linked to an active petty cash fund', () => {
    const ledgers = [makeLedger('l-skc', 'SKC CASH', 'grp-cash')];
    const bankAccounts = [makeBankAccount('ba-skc', 'SKC CASH', 'cash', 'l-skc')];
    const pettyCashFunds = [makeFund('pcf-1', 'SREEJITH PETTY', 'l-skc', 'SREEJITH')];

    const opts = buildMaterialSourceOptions({
      suppliers: [],
      pettyCashFunds,
      bankAccounts,
      assetLedgers: ledgers,
      ledgerGroups: GROUPS,
    });

    expect(opts.filter((o) => o.group === 'Petty Cash').map((o) => o.label)).toEqual([
      'SREEJITH PETTY (SREEJITH)',
    ]);
    expect(opts.filter((o) => o.group === 'Cash Accounts').map((o) => o.label)).toEqual([
      'SKC CASH',
    ]);
  });

  it('keeps a shared-ledger bank account visible under Bank Accounts when linked to an active petty cash fund', () => {
    const ledgers = [makeLedger('l-bank', 'HDFC MAIN', 'grp-bank')];
    const bankAccounts = [makeBankAccount('ba-bank', 'HDFC MAIN', 'bank', 'l-bank')];
    const pettyCashFunds = [makeFund('pcf-bank', 'SITE IMPREST', 'l-bank', 'RAVI')];

    const opts = buildMaterialSourceOptions({
      suppliers: [],
      pettyCashFunds,
      bankAccounts,
      assetLedgers: ledgers,
      ledgerGroups: GROUPS,
    });

    expect(opts.filter((o) => o.group === 'Petty Cash').map((o) => o.label)).toEqual([
      'SITE IMPREST (RAVI)',
    ]);
    expect(opts.filter((o) => o.group === 'Bank Accounts').map((o) => o.label)).toEqual([
      'HDFC MAIN',
    ]);
  });

  it('deduplicates a dedicated petty_cash account entry that matches an active petty cash fund ledger', () => {
    const ledgers = [makeLedger('l-petty', 'MURALI PETTY CASH', 'grp-cash')];
    const bankAccounts = [makeBankAccount('ba-petty', 'MURALI PETTY CASH', 'petty_cash', 'l-petty')];
    const pettyCashFunds = [makeFund('pcf-murali', 'MURALI PETTY', 'l-petty', 'MURALI')];

    const opts = buildMaterialSourceOptions({
      suppliers: [],
      pettyCashFunds,
      bankAccounts,
      assetLedgers: ledgers,
      ledgerGroups: GROUPS,
    });

    expect(opts.filter((o) => o.group === 'Petty Cash')).toHaveLength(1);
    expect(opts[0]?.key).toBe('pcf:pcf-murali');
  });

  it('excludes inactive petty cash funds and inactive bank accounts', () => {
    const ledgers = [
      makeLedger('l-cash', 'CASH INACTIVE', 'grp-cash'),
      makeLedger('l-petty-old', 'OLD PETTY', 'grp-cash'),
    ];
    const bankAccounts = [
      makeBankAccount('ba-cash', 'CASH INACTIVE', 'cash', 'l-cash', false),
      makeBankAccount('ba-petty-old', 'OLD PETTY', 'petty_cash', 'l-petty-old', false),
    ];
    const pettyCashFunds = [makeFund('pcf-old', 'OLD PETTY', 'l-petty-old', 'OLD', false)];

    const opts = buildMaterialSourceOptions({
      suppliers: [],
      pettyCashFunds,
      bankAccounts,
      assetLedgers: ledgers,
      ledgerGroups: GROUPS,
    });

    expect(opts).toEqual([]);
  });
});
