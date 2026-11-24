import type { AccountingPeriod } from './financial-year';

/**
 * The month-end checklist. Draft vouchers are checked automatically; the others are confirmed
 * by an administrator until the features that can check them exist.
 */
export const CLOSE_CHECKS = [
  {
    key: 'drafts',
    label: 'No draft vouchers dated in the month',
    automatic: true,
  },
  {
    key: 'bank_reconciliation',
    label: 'Bank and cash accounts reconciled',
    automatic: false,
  },
  {
    key: 'approvals',
    label: 'No approvals pending',
    automatic: false,
  },
  {
    key: 'devices',
    label: 'All devices synced',
    automatic: false,
  },
  {
    key: 'inter_company',
    label: 'Inter-company balances matched',
    automatic: false,
  },
  {
    key: 'tax_review',
    label: 'GST and TDS reviewed',
    automatic: false,
  },
] as const;

export type CloseCheckKey = (typeof CLOSE_CHECKS)[number]['key'];
export type ManualCheckKey = Extract<(typeof CLOSE_CHECKS)[number], { automatic: false }>['key'];

export const isManualCheck = (key: unknown): key is ManualCheckKey =>
  CLOSE_CHECKS.some((check) => check.key === key && !check.automatic);

export interface CloseConfirmation {
  by: string;
  at: string;
}

export interface CloseCheck {
  key: CloseCheckKey;
  label: string;
  automatic: boolean;
  done: boolean;
  /** Why an automatic check is pending, or who confirmed a manual one. */
  detail: string | null;
}

export interface PeriodClose {
  period: AccountingPeriod;
  yearLabel: string;
  checks: CloseCheck[];
  closedBy: string | null;
  closedAt: string | null;
}

export function pendingChecks(checks: CloseCheck[]): CloseCheck[] {
  return checks.filter((check) => !check.done);
}

export function checklistMessage(checks: CloseCheck[]): string | null {
  const pending = pendingChecks(checks);
  if (pending.length === 0) return null;
  return `Finish the close checklist first: ${pending.map((check) => check.detail ?? check.label).join('; ')}.`;
}

export const MIN_REOPEN_REASON = 10;

export function validateReopenReason(reason: string): string | null {
  if (reason.trim().length < MIN_REOPEN_REASON) {
    return `Say why the month is being reopened (at least ${MIN_REOPEN_REASON} characters).`;
  }
  if (reason.length > 500) return 'Use at most 500 characters.';
  return null;
}

export function closedPeriodMessage(label: string, date: string): string {
  return `${label} is closed, so a voucher dated ${date} cannot be posted. Ask an administrator to reopen the month or approve a late entry.`;
}

export interface LateEntry {
  reason: string;
  requestedBy: string;
  requestedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

export const RETAINED_EARNINGS = 'Retained earnings';

/** A voucher dated in a year that has been hard closed. */
export function lockedPeriodMessage(label: string, date: string): string {
  return `${label} is locked by the year-end close, so a voucher dated ${date} cannot be posted.`;
}

export function validateYearReopenReason(reason: string): string | null {
  return reason.trim().length >= 10
    ? null
    : 'Say why the financial year is being reopened (at least 10 characters).';
}
