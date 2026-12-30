import type { BankAccountType } from './bank-account';
import type { DimensionKey, LineDimensions, LineTag } from './dimension';
import { isOpeningBalanceType, type OpeningBalanceType } from './party';
import { isProjectCostCategory, type ProjectCostCategory } from './project';
import { MAX_LINE_PAISE, type VoucherType } from './voucher';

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

/** Natural opening balance side for a ledger nature: Assets/Expenses are Debit, Liabilities/Equity/Income are Credit. */
export const defaultLedgerOpeningBalanceType = (nature: LedgerNature): OpeningBalanceType =>
  nature === 'asset' || nature === 'expense' ? 'debit' : 'credit';

/** Converts a non-negative opening balance magnitude + Debit/Credit side into signed paise (Debit = +, Credit = -). */
export function signedLedgerOpeningBalancePaise(
  amountPaise: number,
  type: OpeningBalanceType = 'debit',
): number {
  if (!amountPaise) return 0;
  return type === 'credit' ? -amountPaise : amountPaise;
}

export interface LedgerInput {
  name: string;
  groupId: string;
  /** Dimensions every voucher line on this ledger must carry before posting. */
  requiredDimensions?: DimensionKey[];
  /** Optional default project cost category when this ledger is charged to a project. */
  costCategory?: ProjectCostCategory | null;
  /** Optional default tax code applied when this ledger is chosen on a bill, invoice or expense. */
  defaultTaxCodeId?: string | null;
  /** Optional non-negative opening balance magnitude in paise. */
  openingBalancePaise?: number;
  /** Optional opening balance side ('debit' or 'credit'). */
  openingBalanceType?: OpeningBalanceType;
  /** Optional: automatically register a Cash & Bank Account row linked to this ledger. */
  registerBankAccount?: boolean;
  /** Optional account type when `registerBankAccount` is true. */
  bankAccountType?: BankAccountType;
}

export interface Ledger extends Omit<LedgerInput, 'openingBalancePaise' | 'openingBalanceType'> {
  id: string;
  companyId: string;
  /** Taken from the ledger's group. */
  nature: LedgerNature;
  /** Signed opening balance in paise (Debit = +, Credit = -), when loaded. */
  openingBalancePaise?: number;
  /** Posted debits minus posted credits (including opening balance), in paise. */
  balancePaise: number;
  requiredDimensions: DimensionKey[];
  costCategory?: ProjectCostCategory | null;
  defaultTaxCodeId?: string | null;
  /** Linked Cash & Bank account, when loaded on ledger detail. */
  linkedBankAccount?: {
    id: string;
    name: string;
    accountType: BankAccountType;
    active: boolean;
  } | null;
  /** Linked Petty Cash funds, when loaded on ledger detail. */
  linkedPettyCashFunds?: Array<{
    id: string;
    name: string;
    active: boolean;
  }>;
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
  if (input.openingBalancePaise !== undefined) {
    if (
      !Number.isSafeInteger(input.openingBalancePaise) ||
      input.openingBalancePaise < 0 ||
      input.openingBalancePaise > MAX_LINE_PAISE
    ) {
      errors.openingBalancePaise = 'Enter a valid opening balance (zero or more).';
    }
  }
  if (input.openingBalanceType !== undefined && !isOpeningBalanceType(input.openingBalanceType)) {
    errors.openingBalanceType = 'Choose Debit or Credit.';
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
  /** Portion of `openingPaise` coming from recorded FY opening balances. */
  recordedOpeningBalancePaise?: number;
  /** Count of posted voucher lines dated before `from`. */
  priorPostedEntryCount?: number;
  /** Earliest posted voucher date strictly before `from`, if any. */
  earliestPostedDate?: string | null;
  /** Count of unposted draft voucher lines on this ledger (matching any active dimension filter). */
  draftEntryCount?: number;
}
