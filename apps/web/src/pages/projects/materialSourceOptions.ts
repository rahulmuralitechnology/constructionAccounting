import type {
  BankAccount,
  Ledger,
  LedgerGroup,
  Party,
  PettyCashFundSummary,
} from '@ledgerworks/domain';
import { listCategorizedCashAndBankOptions } from '../../components/defaultLedgers';

export interface SourceOption {
  key: string;
  group: 'Suppliers' | 'Contractors & Payables' | 'Petty Cash' | 'Cash Accounts' | 'Bank Accounts';
  kind: 'supplier' | 'petty_cash_fund' | 'account';
  supplierId?: string;
  pettyCashFundId?: string;
  ledgerId?: string;
  label: string;
}

export const SOURCE_GROUP_ORDER: Record<SourceOption['group'], number> = {
  Suppliers: 0,
  'Contractors & Payables': 1,
  'Petty Cash': 2,
  'Cash Accounts': 3,
  'Bank Accounts': 4,
};

export interface BuildMaterialSourceOptionsInput {
  suppliers: readonly Party[];
  pettyCashFunds: readonly PettyCashFundSummary[];
  bankAccounts: readonly BankAccount[];
  assetLedgers: readonly Ledger[];
  ledgerGroups: readonly LedgerGroup[];
}

/**
 * Builds grouped Payable / Paid From options for Materials entry & edit forms.
 * Active petty cash funds deduplicate only matching `petty_cash` ledger entries so
 * shared-ledger Cash Accounts and Bank Accounts (e.g. a float backed by a main cash
 * ledger) remain selectable under their own group.
 */
export function buildMaterialSourceOptions({
  suppliers,
  pettyCashFunds,
  bankAccounts,
  assetLedgers,
  ledgerGroups,
}: BuildMaterialSourceOptionsInput): SourceOption[] {
  const supplierOpts: SourceOption[] = [];
  const contractorOpts: SourceOption[] = [];
  for (const p of suppliers) {
    if (!p.active) continue;
    const option: SourceOption = {
      key: `sup:${p.id}`,
      group: p.type === 'supplier' ? 'Suppliers' : 'Contractors & Payables',
      kind: 'supplier',
      supplierId: p.id,
      label: p.name,
    };
    if (p.type === 'supplier') supplierOpts.push(option);
    else contractorOpts.push(option);
  }
  supplierOpts.sort((a, b) => a.label.localeCompare(b.label));
  contractorOpts.sort((a, b) => a.label.localeCompare(b.label));

  const pettyOpts: SourceOption[] = [];
  const cashOpts: SourceOption[] = [];
  const bankOpts: SourceOption[] = [];
  const pettyLedgerIds = new Set<string>();
  for (const fund of pettyCashFunds) {
    if (!fund.active) continue;
    pettyLedgerIds.add(fund.ledgerId);
    pettyOpts.push({
      key: `pcf:${fund.id}`,
      group: 'Petty Cash',
      kind: 'petty_cash_fund',
      pettyCashFundId: fund.id,
      ledgerId: fund.ledgerId,
      label: fund.custodianName ? `${fund.name} (${fund.custodianName})` : fund.name,
    });
  }

  const addedLedgerIds = new Set<string>();
  for (const opt of listCategorizedCashAndBankOptions({
    ledgers: assetLedgers,
    ledgerGroups,
    bankAccounts,
  })) {
    if (
      (opt.category === 'petty_cash' && pettyLedgerIds.has(opt.ledgerId)) ||
      addedLedgerIds.has(opt.ledgerId)
    ) {
      continue;
    }
    addedLedgerIds.add(opt.ledgerId);
    if (opt.category === 'petty_cash') {
      pettyOpts.push({
        key: `led:${opt.ledgerId}`,
        group: 'Petty Cash',
        kind: 'account',
        ledgerId: opt.ledgerId,
        label: opt.label,
      });
    } else if (opt.category === 'cash') {
      cashOpts.push({
        key: `led:${opt.ledgerId}`,
        group: 'Cash Accounts',
        kind: 'account',
        ledgerId: opt.ledgerId,
        label: opt.label,
      });
    } else {
      bankOpts.push({
        key: `led:${opt.ledgerId}`,
        group: 'Bank Accounts',
        kind: 'account',
        ledgerId: opt.ledgerId,
        label: opt.label,
      });
    }
  }

  return [...supplierOpts, ...contractorOpts, ...pettyOpts, ...cashOpts, ...bankOpts];
}
