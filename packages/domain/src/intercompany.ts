import type { AuditEntry } from './audit';
import type { IsoDate } from './financial-year';
import { natureLabel, type LedgerNature } from './ledger';
import { formatPaise } from './money';
import { can } from './permissions';
import type { CompanyRole } from './users';
import { MAX_LINE_PAISE, voucherTotals, type VoucherLineInput, type VoucherType } from './voucher';

export const INTERCOMPANY_TYPES = [
  { value: 'shared_expense', label: 'Shared expense' },
  { value: 'loan', label: 'Loan' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'charge', label: 'Charge' },
] as const;

export type IntercompanyType = (typeof INTERCOMPANY_TYPES)[number]['value'];

export const isIntercompanyType = (value: unknown): value is IntercompanyType =>
  INTERCOMPANY_TYPES.some((option) => option.value === value);

export const intercompanyTypeLabel = (type: IntercompanyType): string =>
  INTERCOMPANY_TYPES.find((option) => option.value === type)?.label ?? type;

export type IntercompanyStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'posted';

export const INTERCOMPANY_STATUS_LABELS: Record<IntercompanyStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected',
  posted: 'Posted',
};

export interface IntercompanyInput {
  txnDate: IsoDate;
  txnType: IntercompanyType;
  sourceCompanyId: string;
  targetCompanyId: string;
  totalAmountPaise: number;
  allocatedAmountPaise: number;
  /**
   * Shared expense: Company A's own Expense/Asset ledger when total > allocated (optional when total === allocated).
   * Charge: Company A's Income/Recovery ledger credited with allocatedAmountPaise.
   * Loan / Transfer: optional in input (stored as settlement ledger when omitted).
   */
  sourcePrimaryLedgerId: string | null;
  /** Shared expense / Loan / Transfer: Company A's Bank/Cash/Payable ledger credited. Null/ignored for Charge. */
  sourceSettlementLedgerId: string | null;
  /** Company A's "Due from Company B" Asset ledger debited with allocatedAmountPaise. */
  sourceIntercompanyLedgerId: string;
  /** Company B's Expense/Asset ledger (Shared expense / Charge) or Bank/Cash ledger (Loan / Transfer) debited. */
  targetPrimaryLedgerId: string;
  /** Company B's "Due to Company A" Liability ledger credited with allocatedAmountPaise. */
  targetIntercompanyLedgerId: string;
  narration: string;
}

export interface IntercompanyCompanyRef {
  id: string;
  code: string;
  legalName: string;
}

export interface IntercompanyLedgerRef {
  id: string;
  name: string;
  nature: LedgerNature;
}

export interface IntercompanyLedgerDetail extends IntercompanyLedgerRef {
  balancePaise: number;
}

export interface IntercompanyVoucherRef {
  id: string;
  number: string | null;
}

export interface IntercompanyTransactionSummary {
  id: string;
  documentNumber: string;
  txnDate: IsoDate;
  txnType: IntercompanyType;
  status: IntercompanyStatus;
  sourceCompany: IntercompanyCompanyRef;
  targetCompany: IntercompanyCompanyRef;
  totalAmountPaise: number;
  allocatedAmountPaise: number;
  sourceIntercompanyLedger: IntercompanyLedgerRef;
  targetIntercompanyLedger: IntercompanyLedgerRef;
  sourceVoucher: IntercompanyVoucherRef | null;
  targetVoucher: IntercompanyVoucherRef | null;
  narration: string;
  createdAt: string;
}

export interface IntercompanyTransaction extends Omit<
  IntercompanyTransactionSummary,
  'sourceIntercompanyLedger' | 'targetIntercompanyLedger'
> {
  sourcePrimaryLedger: IntercompanyLedgerDetail;
  sourceSettlementLedger: IntercompanyLedgerDetail | null;
  sourceIntercompanyLedger: IntercompanyLedgerDetail;
  targetPrimaryLedger: IntercompanyLedgerDetail;
  targetIntercompanyLedger: IntercompanyLedgerDetail;
  rejectionReason: string;
  submittedBy: string | null;
  submittedByName: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  postedAt: string | null;
  createdBy: string;
  createdByName: string;
  updatedAt: string;
  history: AuditEntry[];
}

export const formatIntercompanyNumber = (sequence: number): string =>
  `IC-${String(sequence).padStart(5, '0')}`;

export function nextIntercompanyNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = /^IC-(\d+)$/.exec(number);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatIntercompanyNumber(highest + 1);
}

/** Dual-company access checks; `null` role denotes the group owner. */
export const canViewIntercompany = (
  sourceRole: CompanyRole | null,
  targetRole: CompanyRole | null,
): boolean => can(sourceRole, 'accounting', 'view') && can(targetRole, 'accounting', 'view');

export const canCreateIntercompany = (
  sourceRole: CompanyRole | null,
  targetRole: CompanyRole | null,
): boolean => can(sourceRole, 'accounting', 'create') && can(targetRole, 'accounting', 'create');

export const canEditIntercompany = (
  sourceRole: CompanyRole | null,
  targetRole: CompanyRole | null,
): boolean => can(sourceRole, 'accounting', 'edit') && can(targetRole, 'accounting', 'edit');

export const canSubmitIntercompany = (
  sourceRole: CompanyRole | null,
  targetRole: CompanyRole | null,
): boolean =>
  (can(sourceRole, 'accounting', 'create') || can(sourceRole, 'accounting', 'edit')) &&
  (can(targetRole, 'accounting', 'create') || can(targetRole, 'accounting', 'edit'));

export const canApproveIntercompany = (
  sourceRole: CompanyRole | null,
  targetRole: CompanyRole | null,
): boolean => can(sourceRole, 'accounting', 'approve') && can(targetRole, 'accounting', 'approve');

export function intercompanyApprovalBlocker(input: {
  status: IntercompanyStatus;
  sourceRole: CompanyRole | null | undefined;
  targetRole: CompanyRole | null | undefined;
  submittedById: string | null;
  actorId: string;
  isOwner: boolean;
}): { code: 'FORBIDDEN' | 'CONFLICT'; message: string } | null {
  if (input.status !== 'submitted') {
    return {
      code: 'CONFLICT',
      message:
        input.status === 'posted'
          ? 'This inter-company transaction is already posted.'
          : 'Submit this inter-company transaction for approval before deciding it.',
    };
  }
  if (
    input.sourceRole === undefined ||
    input.targetRole === undefined ||
    (!input.isOwner && !canApproveIntercompany(input.sourceRole, input.targetRole))
  ) {
    return {
      code: 'FORBIDDEN',
      message:
        'You need approval permission in both companies (or be the group owner) to approve or reject inter-company transactions.',
    };
  }
  if (!input.isOwner && input.submittedById && input.submittedById === input.actorId) {
    return {
      code: 'FORBIDDEN',
      message:
        'You submitted this inter-company transaction, so another approver or the group owner must decide it.',
    };
  }
  return null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export function normalizeIntercompanyInput(raw: IntercompanyInput): IntercompanyInput {
  const sourcePrimary = raw.sourcePrimaryLedgerId?.trim() || null;
  const sourceSettlement = raw.sourceSettlementLedgerId?.trim() || null;
  return {
    ...raw,
    txnDate: raw.txnDate.trim(),
    sourceCompanyId: raw.sourceCompanyId.trim(),
    targetCompanyId: raw.targetCompanyId.trim(),
    sourcePrimaryLedgerId: sourcePrimary,
    sourceSettlementLedgerId: raw.txnType === 'charge' ? null : sourceSettlement,
    sourceIntercompanyLedgerId: raw.sourceIntercompanyLedgerId.trim(),
    targetPrimaryLedgerId: raw.targetPrimaryLedgerId.trim(),
    targetIntercompanyLedgerId: raw.targetIntercompanyLedgerId.trim(),
    narration: raw.narration.trim(),
  };
}

export function validateIntercompanyInput(raw: IntercompanyInput): Record<string, string> {
  const input = normalizeIntercompanyInput(raw);
  const errors: Record<string, string> = {};

  if (!isValidIsoDate(input.txnDate)) {
    errors.txnDate = 'Enter a valid transaction date.';
  }
  if (!isIntercompanyType(input.txnType)) {
    errors.txnType = 'Choose the inter-company transaction type.';
  }
  if (!input.sourceCompanyId) {
    errors.sourceCompanyId = 'Choose Company A (source company).';
  }
  if (!input.targetCompanyId) {
    errors.targetCompanyId = 'Choose Company B (target company).';
  } else if (input.sourceCompanyId && input.sourceCompanyId === input.targetCompanyId) {
    errors.targetCompanyId = 'Company B must be different from Company A.';
  }

  const totalValid =
    Number.isSafeInteger(input.totalAmountPaise) &&
    input.totalAmountPaise > 0 &&
    input.totalAmountPaise <= MAX_LINE_PAISE;
  if (!totalValid) {
    errors.totalAmountPaise = 'Enter a total amount greater than zero.';
  }

  const allocatedValid =
    Number.isSafeInteger(input.allocatedAmountPaise) &&
    input.allocatedAmountPaise > 0 &&
    input.allocatedAmountPaise <= MAX_LINE_PAISE;
  if (!allocatedValid) {
    errors.allocatedAmountPaise = 'Enter an allocated amount greater than zero.';
  } else if (totalValid) {
    if (input.allocatedAmountPaise > input.totalAmountPaise) {
      errors.allocatedAmountPaise = 'Allocated amount cannot exceed the total amount.';
    } else if (
      isIntercompanyType(input.txnType) &&
      input.txnType !== 'shared_expense' &&
      input.allocatedAmountPaise !== input.totalAmountPaise
    ) {
      errors.allocatedAmountPaise =
        'For loans, transfers, and charges, the allocated amount must equal the total amount.';
    }
  }

  if (!input.sourceIntercompanyLedgerId) {
    errors.sourceIntercompanyLedgerId = 'Choose Company A’s inter-company receivable ledger.';
  }
  if (!input.targetPrimaryLedgerId) {
    errors.targetPrimaryLedgerId =
      input.txnType === 'loan' || input.txnType === 'transfer'
        ? 'Choose Company B’s receiving bank or cash ledger.'
        : 'Choose Company B’s expense or asset ledger.';
  }
  if (!input.targetIntercompanyLedgerId) {
    errors.targetIntercompanyLedgerId = 'Choose Company B’s inter-company payable ledger.';
  } else if (
    input.targetPrimaryLedgerId &&
    input.targetPrimaryLedgerId === input.targetIntercompanyLedgerId
  ) {
    errors.targetIntercompanyLedgerId =
      'Company B’s inter-company payable ledger must differ from its primary ledger.';
  }

  if (input.txnType === 'charge') {
    if (!input.sourcePrimaryLedgerId) {
      errors.sourcePrimaryLedgerId = 'Choose Company A’s income or recovery ledger.';
    } else if (input.sourcePrimaryLedgerId === input.sourceIntercompanyLedgerId) {
      errors.sourcePrimaryLedgerId =
        'Recovery ledger must differ from the inter-company receivable ledger.';
    }
  } else if (isIntercompanyType(input.txnType)) {
    if (!input.sourceSettlementLedgerId) {
      errors.sourceSettlementLedgerId =
        input.txnType === 'shared_expense'
          ? 'Choose Company A’s paying bank, cash, or payable ledger.'
          : 'Choose Company A’s paying bank or cash ledger.';
    } else if (input.sourceSettlementLedgerId === input.sourceIntercompanyLedgerId) {
      errors.sourceSettlementLedgerId =
        'Settlement ledger must differ from the inter-company receivable ledger.';
    }

    if (
      input.txnType === 'shared_expense' &&
      totalValid &&
      allocatedValid &&
      input.totalAmountPaise > input.allocatedAmountPaise
    ) {
      if (!input.sourcePrimaryLedgerId) {
        errors.sourcePrimaryLedgerId =
          'Choose Company A’s own expense or asset ledger for its share.';
      } else {
        if (input.sourcePrimaryLedgerId === input.sourceIntercompanyLedgerId) {
          errors.sourcePrimaryLedgerId =
            'Company A’s own ledger must differ from the inter-company receivable ledger.';
        } else if (input.sourcePrimaryLedgerId === input.sourceSettlementLedgerId) {
          errors.sourcePrimaryLedgerId =
            'Company A’s own ledger must differ from the settlement ledger.';
        }
      }
    }
  }

  if (input.narration.length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }

  return errors;
}

const natureHint = (allowed: readonly LedgerNature[], got: LedgerNature) =>
  `Expected ${allowed.map(natureLabel).join(' or ')}, got ${natureLabel(got)}.`;

/**
 * Checks ledger natures for each role across Company A and Company B.
 */
export function validateIntercompanyLedgerNatures(input: {
  txnType: IntercompanyType;
  totalAmountPaise: number;
  allocatedAmountPaise: number;
  sourcePrimaryLedger: Pick<IntercompanyLedgerRef, 'nature'>;
  sourceSettlementLedger: Pick<IntercompanyLedgerRef, 'nature'> | null;
  sourceIntercompanyLedger: Pick<IntercompanyLedgerRef, 'nature'>;
  targetPrimaryLedger: Pick<IntercompanyLedgerRef, 'nature'>;
  targetIntercompanyLedger: Pick<IntercompanyLedgerRef, 'nature'>;
}): Record<string, string> {
  const errors: Record<string, string> = {};

  if (input.sourceIntercompanyLedger.nature !== 'asset') {
    errors.sourceIntercompanyLedgerId = `Choose an Asset ledger in Company A (e.g. Due from Company B). ${natureHint(['asset'], input.sourceIntercompanyLedger.nature)}`;
  }
  if (input.targetIntercompanyLedger.nature !== 'liability') {
    errors.targetIntercompanyLedgerId = `Choose a Liability ledger in Company B (e.g. Due to Company A). ${natureHint(['liability'], input.targetIntercompanyLedger.nature)}`;
  }

  if (input.txnType === 'shared_expense') {
    if (
      !input.sourceSettlementLedger ||
      !(['asset', 'liability'] as const).includes(
        input.sourceSettlementLedger.nature as 'asset' | 'liability',
      )
    ) {
      errors.sourceSettlementLedgerId = `Choose a Bank/Cash (Asset) or Payable (Liability) ledger in Company A.`;
    }
    if (
      input.totalAmountPaise > input.allocatedAmountPaise &&
      input.sourcePrimaryLedger.nature !== 'expense' &&
      input.sourcePrimaryLedger.nature !== 'asset'
    ) {
      errors.sourcePrimaryLedgerId = `Choose an Expense or Asset ledger for Company A's own share. ${natureHint(['expense', 'asset'], input.sourcePrimaryLedger.nature)}`;
    }
    if (
      input.targetPrimaryLedger.nature !== 'expense' &&
      input.targetPrimaryLedger.nature !== 'asset'
    ) {
      errors.targetPrimaryLedgerId = `Choose an Expense or Asset ledger in Company B. ${natureHint(['expense', 'asset'], input.targetPrimaryLedger.nature)}`;
    }
  } else if (input.txnType === 'charge') {
    if (
      input.sourcePrimaryLedger.nature !== 'income' &&
      input.sourcePrimaryLedger.nature !== 'expense'
    ) {
      errors.sourcePrimaryLedgerId = `Choose an Income or Expense recovery ledger in Company A. ${natureHint(['income', 'expense'], input.sourcePrimaryLedger.nature)}`;
    }
    if (
      input.targetPrimaryLedger.nature !== 'expense' &&
      input.targetPrimaryLedger.nature !== 'asset'
    ) {
      errors.targetPrimaryLedgerId = `Choose an Expense or Asset ledger in Company B. ${natureHint(['expense', 'asset'], input.targetPrimaryLedger.nature)}`;
    }
  } else {
    // loan or transfer
    if (!input.sourceSettlementLedger || input.sourceSettlementLedger.nature !== 'asset') {
      errors.sourceSettlementLedgerId = 'Choose a Bank or Cash (Asset) ledger in Company A.';
    }
    if (input.targetPrimaryLedger.nature !== 'asset') {
      errors.targetPrimaryLedgerId = `Choose a Bank or Cash (Asset) ledger in Company B. ${natureHint(['asset'], input.targetPrimaryLedger.nature)}`;
    }
  }

  return errors;
}

export function validateRejectionReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'Enter a reason for rejecting this inter-company transaction.';
  if (trimmed.length > 500) return 'Use at most 500 characters.';
  return null;
}

export interface IntercompanyPostingInput {
  documentNumber: string;
  txnDate: IsoDate;
  txnType: IntercompanyType;
  totalAmountPaise: number;
  allocatedAmountPaise: number;
  sourceCompanyCode: string;
  sourceCompanyName: string;
  targetCompanyCode: string;
  targetCompanyName: string;
  sourcePrimaryLedgerId: string;
  sourceSettlementLedgerId: string | null;
  sourceIntercompanyLedgerId: string;
  targetPrimaryLedgerId: string;
  targetIntercompanyLedgerId: string;
  narration: string;
}

export interface IntercompanyPostingPair {
  sourceVoucherType: VoucherType;
  targetVoucherType: VoucherType;
  sourceNarration: string;
  targetNarration: string;
  sourceLines: VoucherLineInput[];
  targetLines: VoucherLineInput[];
}

const line = (ledgerId: string, debitPaise: number, creditPaise: number): VoucherLineInput => ({
  ledgerId,
  debitPaise,
  creditPaise,
  dimensions: {},
  partyId: null,
});

/**
 * Builds balanced double-entry journal voucher lines for BOTH Company A and Company B.
 */
export function buildIntercompanyPostingPair(
  input: IntercompanyPostingInput,
): IntercompanyPostingPair {
  if (
    !Number.isSafeInteger(input.totalAmountPaise) ||
    !Number.isSafeInteger(input.allocatedAmountPaise) ||
    input.totalAmountPaise <= 0 ||
    input.allocatedAmountPaise <= 0 ||
    input.allocatedAmountPaise > input.totalAmountPaise
  ) {
    throw new RangeError(
      'Inter-company amounts must be positive integers with allocated <= total.',
    );
  }
  if (input.txnType !== 'shared_expense' && input.allocatedAmountPaise !== input.totalAmountPaise) {
    throw new RangeError(
      'Allocated amount must equal total amount for non-shared-expense entries.',
    );
  }

  let sourceLines: VoucherLineInput[];
  if (input.txnType === 'shared_expense') {
    if (!input.sourceSettlementLedgerId) {
      throw new Error('Shared expense requires a source settlement ledger.');
    }
    const ownShare = input.totalAmountPaise - input.allocatedAmountPaise;
    sourceLines =
      ownShare > 0
        ? [
            line(input.sourcePrimaryLedgerId, ownShare, 0),
            line(input.sourceIntercompanyLedgerId, input.allocatedAmountPaise, 0),
            line(input.sourceSettlementLedgerId, 0, input.totalAmountPaise),
          ]
        : [
            line(input.sourceIntercompanyLedgerId, input.allocatedAmountPaise, 0),
            line(input.sourceSettlementLedgerId, 0, input.allocatedAmountPaise),
          ];
  } else if (input.txnType === 'charge') {
    sourceLines = [
      line(input.sourceIntercompanyLedgerId, input.allocatedAmountPaise, 0),
      line(input.sourcePrimaryLedgerId, 0, input.allocatedAmountPaise),
    ];
  } else {
    // loan or transfer
    if (!input.sourceSettlementLedgerId) {
      throw new Error(
        `${intercompanyTypeLabel(input.txnType)} requires a source settlement ledger.`,
      );
    }
    sourceLines = [
      line(input.sourceIntercompanyLedgerId, input.allocatedAmountPaise, 0),
      line(input.sourceSettlementLedgerId, 0, input.allocatedAmountPaise),
    ];
  }

  const targetLines: VoucherLineInput[] = [
    line(input.targetPrimaryLedgerId, input.allocatedAmountPaise, 0),
    line(input.targetIntercompanyLedgerId, 0, input.allocatedAmountPaise),
  ];

  if (!voucherTotals(sourceLines).balanced || !voucherTotals(targetLines).balanced) {
    throw new Error('Generated inter-company posting lines are unbalanced.');
  }

  const typeName = intercompanyTypeLabel(input.txnType).toLowerCase();
  const suffix = input.narration.trim() ? `: ${input.narration.trim()}` : '';
  return {
    sourceVoucherType: 'journal',
    targetVoucherType: 'journal',
    sourceNarration: `Inter-company ${typeName} ${input.documentNumber} to ${input.targetCompanyCode}${suffix}`,
    targetNarration: `Inter-company ${typeName} ${input.documentNumber} from ${input.sourceCompanyCode}${suffix}`,
    sourceLines,
    targetLines,
  };
}

export function describeIntercompanyPostingSide(
  lines: readonly VoucherLineInput[],
  ledgerNamesById: ReadonlyMap<string, string>,
): string {
  const debits = lines
    .filter((item) => item.debitPaise > 0)
    .map(
      (item) =>
        `Dr ${ledgerNamesById.get(item.ledgerId) ?? 'Ledger'} ${formatPaise(item.debitPaise)}`,
    );
  const credits = lines
    .filter((item) => item.creditPaise > 0)
    .map(
      (item) =>
        `Cr ${ledgerNamesById.get(item.ledgerId) ?? 'Ledger'} ${formatPaise(item.creditPaise)}`,
    );
  return `${debits.join(', ')} / ${credits.join(', ')}`;
}
