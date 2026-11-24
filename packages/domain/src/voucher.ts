import type { LineDimensions, LineTag } from './dimension';
import type { IsoDate } from './financial-year';
import type { LateEntry } from './period-close';

export const VOUCHER_TYPES = [
  { value: 'receipt', label: 'Receipt', code: 'RV' },
  { value: 'payment', label: 'Payment', code: 'PV' },
  { value: 'journal', label: 'Journal', code: 'JV' },
  { value: 'adjustment', label: 'Adjustment', code: 'AJ' },
] as const;

export type VoucherType = (typeof VOUCHER_TYPES)[number]['value'];

export const voucherTypeLabel = (type: VoucherType) =>
  VOUCHER_TYPES.find((option) => option.value === type)?.label ?? type;

export const isVoucherType = (value: unknown): value is VoucherType =>
  VOUCHER_TYPES.some((option) => option.value === value);

export interface NumberingRuleInput {
  /** Text before the running number, e.g. `RV/26-27/`. */
  prefix: string;
  /** Minimum digits; shorter numbers are padded with zeros. */
  padding: number;
  nextNumber: number;
}

export interface NumberingRule extends NumberingRuleInput {
  financialYearId: string;
  voucherType: VoucherType;
}

/** `RV/26-27/` for an April–March year, `RV/2026/` for a calendar year. */
export function defaultVoucherPrefix(type: VoucherType, startDate: IsoDate, endDate: IsoDate) {
  const code = VOUCHER_TYPES.find((option) => option.value === type)!.code;
  const startYear = startDate.slice(0, 4);
  const endYear = endDate.slice(0, 4);
  const years = startYear === endYear ? startYear : `${startYear.slice(2)}-${endYear.slice(2)}`;
  return `${code}/${years}/`;
}

export const DEFAULT_NUMBER_PADDING = 4;

export function formatVoucherNumber(rule: NumberingRuleInput, number = rule.nextNumber) {
  return `${rule.prefix}${String(number).padStart(rule.padding, '0')}`;
}

export function validateNumberingRule(input: NumberingRuleInput) {
  const errors: Partial<Record<keyof NumberingRuleInput, string>> = {};
  if (input.prefix.length > 20) errors.prefix = 'Use at most 20 characters.';
  else if (!/^[A-Za-z0-9/\-_.]*$/.test(input.prefix)) {
    errors.prefix = 'Use letters, digits and / - _ . only.';
  }
  if (!Number.isInteger(input.padding) || input.padding < 1 || input.padding > 8) {
    errors.padding = 'Choose between 1 and 8 digits.';
  }
  if (
    !Number.isInteger(input.nextNumber) ||
    input.nextNumber < 1 ||
    input.nextNumber > 99_999_999
  ) {
    errors.nextNumber = 'Enter a whole number from 1.';
  }
  return errors;
}

export type VoucherStatus = 'draft' | 'posted';

export const VOUCHER_STATUS_LABELS: Record<VoucherStatus, string> = {
  draft: 'Draft',
  posted: 'Posted',
};

export interface VoucherLineInput {
  ledgerId: string;
  debitPaise: number;
  creditPaise: number;
  dimensions?: LineDimensions;
  /** The customer, supplier or other party this line is with. */
  partyId?: string | null;
}

export interface VoucherInput {
  type: VoucherType;
  voucherDate: IsoDate;
  narration: string;
  lines: VoucherLineInput[];
}

export interface VoucherLine extends VoucherLineInput {
  lineNo: number;
  ledgerName: string;
  dimensions: LineDimensions;
  tags: LineTag[];
  partyId: string | null;
  /** `code · name` of the party. */
  partyName: string | null;
}

export interface VoucherSummary {
  id: string;
  type: VoucherType;
  status: VoucherStatus;
  /** Null until posted. */
  number: string | null;
  voucherDate: IsoDate;
  narration: string;
  totalPaise: number;
}

export interface VoucherLink {
  id: string;
  number: string | null;
}

export interface Voucher extends VoucherSummary {
  lines: VoucherLine[];
  postedAt: string | null;
  /** The posted voucher this one reverses. */
  reversalOf: VoucherLink | null;
  /** The voucher that reverses this one. */
  reversedBy: VoucherLink | null;
  /** A request to post into a closed month. */
  lateEntry: LateEntry | null;
}

export interface ReversalInput {
  reversalDate: IsoDate;
  reason: string;
}

/** The same lines with debits and credits swapped, which cancels the original. */
export function reversalLines(lines: VoucherLineInput[]): VoucherLineInput[] {
  return lines.map((line) => ({
    ledgerId: line.ledgerId,
    debitPaise: line.creditPaise,
    creditPaise: line.debitPaise,
    ...(line.dimensions ? { dimensions: line.dimensions } : {}),
    ...(line.partyId ? { partyId: line.partyId } : {}),
  }));
}

export function reversalNarration(number: string | null, reason: string): string {
  const base = `Reversal of ${number ?? 'voucher'}`;
  return reason ? `${base}: ${reason}` : base;
}

export function validateReversal(
  input: ReversalInput,
  original: Pick<Voucher, 'voucherDate'>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.reversalDate) ||
    Number.isNaN(Date.parse(input.reversalDate))
  ) {
    errors.reversalDate = 'Enter the reversal date.';
  } else if (input.reversalDate < original.voucherDate) {
    errors.reversalDate = 'The reversal date cannot be before the voucher date.';
  }
  if (input.reason.length > 400) errors.reason = 'Use at most 400 characters.';
  return errors;
}

export function voucherTotals(lines: Pick<VoucherLineInput, 'debitPaise' | 'creditPaise'>[]) {
  const debit = lines.reduce((sum, line) => sum + (line.debitPaise || 0), 0);
  const credit = lines.reduce((sum, line) => sum + (line.creditPaise || 0), 0);
  const used = lines.filter((line) => line.debitPaise > 0 || line.creditPaise > 0).length;
  return {
    debit,
    credit,
    difference: Math.abs(debit - credit),
    balanced: used >= 2 && debit > 0 && debit === credit,
  };
}

export const MAX_LINE_PAISE = 10_000_000_000_000;

/**
 * Checks a voucher before it is saved as a draft. Drafts may be unbalanced; balance is
 * checked again when posting. Line errors are keyed `lines.<index>.<field>`.
 */
export function validateVoucher(input: VoucherInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isVoucherType(input.type)) errors.type = 'Choose the voucher type.';
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.voucherDate) ||
    Number.isNaN(Date.parse(input.voucherDate))
  ) {
    errors.voucherDate = 'Enter the voucher date.';
  }
  if (input.narration.length > 500) errors.narration = 'Use at most 500 characters.';
  if (input.lines.length < 2) errors.lines = 'Add at least two lines.';
  if (input.lines.length > 200) errors.lines = 'Use at most 200 lines.';
  input.lines.forEach((line, index) => {
    if (!line.ledgerId) errors[`lines.${index}.ledgerId`] = 'Choose a ledger.';
    const amounts = [line.debitPaise, line.creditPaise];
    if (
      amounts.some(
        (amount) => !Number.isSafeInteger(amount) || amount < 0 || amount > MAX_LINE_PAISE,
      )
    ) {
      errors[`lines.${index}.amount`] = 'Enter a valid amount.';
    } else if (line.debitPaise > 0 === line.creditPaise > 0) {
      errors[`lines.${index}.amount`] = 'Enter either a debit or a credit.';
    }
  });
  return errors;
}

/** "₹25,000.50 Dr" for debit balances, "Cr" for credit balances. */
export function formatBalance(balancePaise: number, format: (paise: number) => string): string {
  if (balancePaise === 0) return format(0);
  return `${format(Math.abs(balancePaise))} ${balancePaise > 0 ? 'Dr' : 'Cr'}`;
}
