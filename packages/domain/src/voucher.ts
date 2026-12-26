import type { LedgerGroup } from './chart';
import type { LineDimensions, LineTag } from './dimension';
import type { IsoDate } from './financial-year';
import type { LinkedPeriodBillLock } from './invoice';
import type { Ledger } from './ledger';
import type { PartyAccountSide } from './party-ledger';
import { forbiddenMessage } from './permissions';
import type { CompanyRole } from './users';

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

export function formatVoucherNumber(
  rule: Pick<NumberingRuleInput, 'prefix' | 'padding'> &
    Partial<Pick<NumberingRuleInput, 'nextNumber'>>,
  number = rule.nextNumber ?? 1,
) {
  return `${rule.prefix}${String(number).padStart(rule.padding, '0')}`;
}

/**
 * Formats an offline voucher number using the active device's unique prefix and the company's
 * voucher numbering rule (e.g. `D01-JV/26-27/0001`). Embeds both the device prefix and the
 * voucher-type/year prefix so offline numbers never collide with server numbers, other devices,
 * or other voucher types on the same device.
 */
export function formatDeviceVoucherNumber(
  devicePrefix: string,
  rule: Pick<NumberingRuleInput, 'prefix' | 'padding'>,
  number = 1,
): string {
  const normalizedDevice = devicePrefix.trim().toUpperCase();
  return `${normalizedDevice}-${formatVoucherNumber(rule, number)}`;
}

/** Verifies that an offline-posted voucher number starts with `<DEVICE_PREFIX>-`. */
export function hasDeviceNumberPrefix(voucherNumber: string, devicePrefix: string): boolean {
  const normalizedDevice = devicePrefix.trim().toUpperCase();
  if (!normalizedDevice) return false;
  const expected = `${normalizedDevice}-`;
  return voucherNumber.startsWith(expected) && voucherNumber.length > expected.length;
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

export type VoucherSourceKind =
  | 'bill'
  | 'invoice'
  | 'expense'
  | 'claim'
  | 'netting'
  | 'payment'
  | 'receipt'
  | 'advance'
  | 'advance_settlement'
  | 'advance_return'
  | 'reimbursement'
  | 'petty_cash_entry'
  | 'petty_cash_reconciliation'
  | 'account_transfer'
  | 'debit_note'
  | 'credit_note'
  | 'retention_release'
  | 'payable_retention_release'
  | 'intercompany'
  | 'year_close'
  | 'bank_reconciliation';

export interface VoucherSourceDocument {
  kind: VoucherSourceKind;
  id: string;
  parentId?: string | null;
  label: string;
  viewPath: string;
  editPath: string | null;
  deletable: boolean;
}

/** Running balance snapshot for a party affected by a receipt or payment voucher. */
export interface VoucherPartyBalance {
  partyId: string;
  /** `code · name` of the party. */
  partyName: string;
  side: PartyAccountSide;
  /** Balance before this voucher (`debit - credit` paise: positive = Dr, negative = Cr). */
  oldBalancePaise: number;
  voucherDebitPaise: number;
  voucherCreditPaise: number;
  /** Balance after this voucher (`oldBalancePaise + voucherDebitPaise - voucherCreditPaise`). */
  newBalancePaise: number;
}

export interface Voucher extends VoucherSummary {
  lines: VoucherLine[];
  postedAt: string | null;
  updatedAt?: string;
  /** The posted voucher this one reverses. */
  reversalOf: VoucherLink | null;
  /** The voucher that reverses this one. */
  reversedBy: VoucherLink | null;
  /** Party old/movement/new balance summary for receipt and payment vouchers. */
  partyBalances?: VoucherPartyBalance[];
  periodBillLock?: LinkedPeriodBillLock | null;
  /** Resolved originating sub-ledger document, if any. */
  sourceDocument?: VoucherSourceDocument | null;
}

export interface VoucherBalanceSummaryLine {
  label: string;
  value: string;
  bold?: boolean;
}

/**
 * True when `candidate` is a posted voucher that chronologically precedes `target`
 * by posting timestamp first (`postedAt`), then `voucherDate`, `number`, and `id`
 * (used for computing a party's old balance immediately prior to `target`).
 */
export function isVoucherBefore(
  candidate: Pick<Voucher, 'id' | 'status' | 'voucherDate' | 'postedAt' | 'number'>,
  target: Pick<Voucher, 'id' | 'status' | 'voucherDate' | 'postedAt' | 'number'>,
): boolean {
  if (candidate.status !== 'posted' || candidate.id === target.id) return false;
  if (target.status !== 'posted') {
    return true;
  }
  const cPosted = candidate.postedAt ?? '';
  const tPosted = target.postedAt ?? '';
  if (cPosted !== tPosted) {
    if (!cPosted) return true;
    if (!tPosted) return false;
    const cTime = Date.parse(cPosted);
    const tTime = Date.parse(tPosted);
    if (!Number.isNaN(cTime) && !Number.isNaN(tTime) && cTime !== tTime) {
      return cTime < tTime;
    }
    return cPosted < tPosted;
  }
  if (candidate.voucherDate !== target.voucherDate) {
    return candidate.voucherDate < target.voucherDate;
  }
  const cNumber = candidate.number ?? '';
  const tNumber = target.number ?? '';
  if (cNumber !== tNumber) return cNumber < tNumber;
  return candidate.id < target.id;
}

/** Label describing the voucher's movement on a party balance (e.g. Received, Paid). */
export function voucherPartyBalanceMovementLabel(
  voucherType: VoucherType,
  balance: Pick<VoucherPartyBalance, 'voucherDebitPaise' | 'voucherCreditPaise'>,
  isReversal?: boolean,
): string {
  if (voucherType === 'receipt') {
    if (balance.voucherCreditPaise >= balance.voucherDebitPaise) return 'Received';
    return isReversal ? 'Reversed (Receipt)' : 'Debited';
  }
  if (voucherType === 'payment') {
    if (balance.voucherDebitPaise >= balance.voucherCreditPaise) return 'Paid';
    return isReversal ? 'Reversed (Payment)' : 'Credited';
  }
  return balance.voucherCreditPaise >= balance.voucherDebitPaise ? 'Credited' : 'Debited';
}

/** Builds Old balance → Received/Paid → Total new balance summary lines for display and PDF export. */
export function buildVoucherPartyBalanceSummaryLines(
  voucher: Pick<Voucher, 'type' | 'reversalOf' | 'partyBalances'>,
  formatAmount: (paise: number) => string,
  formatSignedBalance: (paise: number) => string,
): VoucherBalanceSummaryLine[] {
  const balances = voucher.partyBalances ?? [];
  if (balances.length === 0) return [];
  const partyCounts = new Map<string, number>();
  for (const b of balances) {
    partyCounts.set(b.partyId, (partyCounts.get(b.partyId) ?? 0) + 1);
  }
  const isReversal = Boolean(voucher.reversalOf);
  return balances.flatMap((b) => {
    const suffix =
      balances.length === 1
        ? ''
        : (partyCounts.get(b.partyId) ?? 0) > 1
          ? ` (${b.partyName} — ${b.side === 'receivable' ? 'Receivable' : 'Payable'})`
          : ` (${b.partyName})`;
    const moveLabel = voucherPartyBalanceMovementLabel(voucher.type, b, isReversal);
    const movementAmount = Math.abs(b.voucherDebitPaise - b.voucherCreditPaise);
    return [
      { label: `Old balance${suffix}`, value: formatSignedBalance(b.oldBalancePaise) },
      { label: `${moveLabel}${suffix}`, value: formatAmount(movementAmount) },
      {
        label: `Total new balance${suffix}`,
        value: formatSignedBalance(b.newBalancePaise),
        bold: true,
      },
    ];
  });
}

/** Returns the party header (`Received from` / `Paid to`) when a receipt/payment affects a single party. */
export function voucherPartyHeader(
  voucher: Pick<Voucher, 'type' | 'partyBalances'>,
): { label: string; name: string } | null {
  if (voucher.type !== 'receipt' && voucher.type !== 'payment') return null;
  const balances = voucher.partyBalances ?? [];
  const uniqueParties = new Map<string, string>();
  for (const b of balances) {
    uniqueParties.set(b.partyId, b.partyName);
  }
  if (uniqueParties.size !== 1) return null;
  const [name] = uniqueParties.values();
  return {
    label: voucher.type === 'receipt' ? 'Received from' : 'Paid to',
    name: name!,
  };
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

const PETTY_CASH_PATTERN = /\bpetty[\s_-]*cash\b/i;

/**
 * True when a ledger represents a petty cash float — identified by its name (e.g. "Petty Cash",
 * "Site Petty Cash") or by belonging to a "Petty Cash" ledger group.
 */
export function isPettyCashLedger(
  ledger: Pick<Ledger, 'name' | 'groupId'>,
  groups: readonly Pick<LedgerGroup, 'id' | 'name' | 'parentId'>[] = [],
): boolean {
  if (PETTY_CASH_PATTERN.test(ledger.name)) return true;
  if (groups.length === 0) return false;
  const byId = new Map(groups.map((group) => [group.id, group]));
  const visited = new Set<string>();
  let current = byId.get(ledger.groupId);
  while (current && !visited.has(current.id)) {
    if (PETTY_CASH_PATTERN.test(current.name)) return true;
    visited.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return false;
}

/**
 * True when a voucher is a petty cash receipt or payment: must be `payment` or `receipt` (never
 * `journal` or `adjustment`) and involve at least one petty cash ledger line.
 */
export function isPettyCashVoucher(
  type: VoucherType,
  lines: readonly Pick<VoucherLineInput, 'ledgerId' | 'debitPaise' | 'creditPaise'>[],
  ledgersById: ReadonlyMap<string, Pick<Ledger, 'name' | 'groupId'>>,
  groups: readonly Pick<LedgerGroup, 'id' | 'name' | 'parentId'>[] = [],
): boolean {
  if (type !== 'payment' && type !== 'receipt') return false;
  const nonZeroLines = lines.filter(
    (line) => Boolean(line.ledgerId) && (line.debitPaise > 0 || line.creditPaise > 0),
  );
  const candidateLines =
    nonZeroLines.length > 0 ? nonZeroLines : lines.filter((line) => Boolean(line.ledgerId));
  if (candidateLines.length === 0) return false;
  return candidateLines.some((line) => {
    const ledger = ledgersById.get(line.ledgerId);
    return ledger ? isPettyCashLedger(ledger, groups) : false;
  });
}

/**
 * Roles that may post vouchers while offline on an active device:
 * Owner (`null`) and Accountant.
 */
export function canRolePostOffline(role: CompanyRole | null): boolean {
  return role === null || role === 'accountant';
}

/**
 * Validates whether `role` may post a specific voucher while offline. Returns `null` when
 * allowed, or a user-facing forbidden message when blocked.
 */
export function checkOfflineVoucherRolePermission(
  role: CompanyRole | null,
  type?: VoucherType,
  lines?: readonly Pick<VoucherLineInput, 'ledgerId' | 'debitPaise' | 'creditPaise'>[],
  ledgersById?: ReadonlyMap<string, Pick<Ledger, 'name' | 'groupId'>>,
  groups: readonly Pick<LedgerGroup, 'id' | 'name' | 'parentId'>[] = [],
): string | null {
  void type;
  void lines;
  void ledgersById;
  void groups;
  if (role === null || role === 'accountant') {
    return null;
  }
  return forbiddenMessage(role, 'accounting', 'post');
}

/** True when a voucher directly tags at least one assigned project and no unassigned projects. */
export function isVoucherDirectlyInProjectScope(
  voucher: { lines: readonly { dimensions: { project?: string } }[] },
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  return (
    voucher.lines.some((line) => {
      const projectId = line.dimensions.project;
      return projectId !== undefined && assignedProjectIds.has(projectId);
    }) &&
    voucher.lines.every((line) => {
      const projectId = line.dimensions.project;
      return projectId === undefined || assignedProjectIds.has(projectId);
    })
  );
}
