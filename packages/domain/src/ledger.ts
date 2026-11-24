import type { DimensionKey, LineDimensions, LineTag } from './dimension';
import { isProjectCostCategory, type ProjectCostCategory } from './project';
import type { VoucherType } from './voucher';

export const LEDGER_NATURES = [
  { value: 'asset', label: 'Asset' },
  { value: 'liability', label: 'Liability' },
  { value: 'equity', label: 'Equity' },
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expense' },
] as const;

export type LedgerNature = (typeof LEDGER_NATURES)[number]['value'];

export const natureLabel = (nature: LedgerNature) =>
  LEDGER_NATURES.find((option) => option.value === nature)?.label ?? nature;

export const isLedgerNature = (value: unknown): value is LedgerNature =>
  LEDGER_NATURES.some((nature) => nature.value === value);

export interface LedgerInput {
  name: string;
  groupId: string;
  /** Dimensions every voucher line on this ledger must carry before posting. */
  requiredDimensions?: DimensionKey[];
  /** Optional default project cost category when this ledger is charged to a project. */
  costCategory?: ProjectCostCategory | null;
  /** Optional default tax code applied when this ledger is chosen on a bill, invoice or expense. */
  defaultTaxCodeId?: string | null;
}

export interface Ledger extends LedgerInput {
  id: string;
  companyId: string;
  /** Taken from the ledger's group. */
  nature: LedgerNature;
  /** Posted debits minus posted credits, in paise. */
  balancePaise: number;
  requiredDimensions: DimensionKey[];
  costCategory?: ProjectCostCategory | null;
  defaultTaxCodeId?: string | null;
  createdAt: string;
}

export function validateLedger(input: LedgerInput): Partial<Record<keyof LedgerInput, string>> {
  const errors: Partial<Record<keyof LedgerInput, string>> = {};
  if (!input.name.trim()) errors.name = 'Enter the ledger name.';
  else if (input.name.trim().length > 120) errors.name = 'Use at most 120 characters.';
  if (!input.groupId) errors.groupId = 'Choose the group for the ledger.';
  if (input.costCategory !== undefined && input.costCategory !== null) {
    if (!isProjectCostCategory(input.costCategory)) {
      errors.costCategory = 'Choose a valid project cost category.';
    }
  }
  return errors;
}

/** One posted voucher line on a ledger, with the balance after it. */
export interface LedgerEntry {
  voucherId: string;
  lineNo: number;
  voucherNumber: string | null;
  voucherType: VoucherType;
  voucherDate: string;
  narration: string;
  debitPaise: number;
  creditPaise: number;
  /** Signed running balance: debit balances are positive. */
  balancePaise: number;
  dimensions: LineDimensions;
  tags: LineTag[];
}

/** Limits a ledger statement to lines tagged with one dimension value. */
export interface LedgerFilter {
  dimension: DimensionKey;
  valueId: string;
}

/** A ledger's posted entries between two dates, inclusive. */
export interface LedgerStatement {
  from: string;
  to: string;
  filter: LedgerFilter | null;
  openingPaise: number;
  entries: LedgerEntry[];
  closingPaise: number;
}
