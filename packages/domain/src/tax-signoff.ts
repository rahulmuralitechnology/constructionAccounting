import type { AuditEntry } from './audit';
import { formatIsoDate, type IsoDate } from './financial-year';

export type TaxSignoffStatus = 'pending' | 'signed_off' | 'stale';

export const TAX_SIGNOFF_STATUS_LABELS: Record<TaxSignoffStatus, string> = {
  pending: 'Pending CA sign-off',
  signed_off: 'Signed off',
  stale: 'Needs re-review',
};

export interface TaxConfigSignoff {
  id: string;
  companyId: string;
  caName: string;
  caMembershipNumber: string;
  reviewDate: IsoDate;
  notes: string;
  signedOffBy: string;
  signedOffByName: string;
  signedOffAt: string;
}

export interface TaxSignoffInput {
  caName: string;
  caMembershipNumber?: string;
  reviewDate: IsoDate;
  notes?: string;
}

export interface TaxSignoffEvaluation {
  status: TaxSignoffStatus;
  warningRequired: boolean;
  latestSignoff: TaxConfigSignoff | null;
}

export interface TaxSignoffState extends TaxSignoffEvaluation {
  latestTaxConfigUpdatedAt: string | null;
  signoffs: TaxConfigSignoff[];
  history: AuditEntry[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function normalizeTaxSignoffInput(input: TaxSignoffInput): {
  caName: string;
  caMembershipNumber: string;
  reviewDate: IsoDate;
  notes: string;
} {
  return {
    caName: String(input.caName ?? '').trim(),
    caMembershipNumber: String(input.caMembershipNumber ?? '').trim(),
    reviewDate: String(input.reviewDate ?? '').trim(),
    notes: String(input.notes ?? '').trim(),
  };
}

export function validateTaxSignoffInput(input: TaxSignoffInput): Record<string, string> {
  const normalized = normalizeTaxSignoffInput(input);
  const errors: Record<string, string> = {};

  if (!normalized.caName) {
    errors.caName = 'Enter the chartered accountant name.';
  } else if (normalized.caName.length < 2) {
    errors.caName = 'Enter at least 2 characters for the chartered accountant name.';
  } else if (normalized.caName.length > 120) {
    errors.caName = 'Use at most 120 characters.';
  }

  if (normalized.caMembershipNumber.length > 50) {
    errors.caMembershipNumber = 'Use at most 50 characters.';
  }

  if (!isValidIsoDate(normalized.reviewDate)) {
    errors.reviewDate = 'Enter a valid review date.';
  }

  if (normalized.notes.length > 1000) {
    errors.notes = 'Use at most 1000 characters.';
  }

  return errors;
}

/**
 * Evaluates whether the company's tax configuration has a current CA sign-off:
 * - `'pending'` when no sign-off exists yet,
 * - `'stale'` when tax codes or TDS sections were modified strictly after the latest sign-off,
 * - `'signed_off'` when a sign-off exists and no tax config change occurred after it.
 */
export function evaluateTaxSignoffStatus(input: {
  signoffs: readonly TaxConfigSignoff[];
  latestTaxConfigUpdatedAt: string | null;
}): TaxSignoffEvaluation {
  if (input.signoffs.length === 0) {
    return {
      status: 'pending',
      warningRequired: true,
      latestSignoff: null,
    };
  }

  let latestSignoff = input.signoffs[0]!;
  let latestSignoffMs = Date.parse(latestSignoff.signedOffAt);

  for (let i = 1; i < input.signoffs.length; i += 1) {
    const candidate = input.signoffs[i]!;
    const candidateMs = Date.parse(candidate.signedOffAt);
    if (
      (!Number.isNaN(candidateMs) && Number.isNaN(latestSignoffMs)) ||
      candidateMs > latestSignoffMs ||
      (candidateMs === latestSignoffMs && candidate.id > latestSignoff.id)
    ) {
      latestSignoff = candidate;
      latestSignoffMs = candidateMs;
    }
  }

  const configUpdatedMs = input.latestTaxConfigUpdatedAt
    ? Date.parse(input.latestTaxConfigUpdatedAt)
    : Number.NaN;

  const isStale =
    !Number.isNaN(latestSignoffMs) &&
    !Number.isNaN(configUpdatedMs) &&
    latestSignoffMs < configUpdatedMs;

  const status: TaxSignoffStatus = isStale ? 'stale' : 'signed_off';
  return {
    status,
    warningRequired: status !== 'signed_off',
    latestSignoff,
  };
}

export function formatTaxSignoffWarning(
  state: Pick<TaxSignoffEvaluation, 'status' | 'latestSignoff'>,
): string | null {
  if (state.status === 'signed_off') return null;
  if (state.status === 'pending') {
    return 'Chartered accountant tax configuration sign-off is pending. Review and record CA sign-off before relying on production tax calculations.';
  }
  const lastSummary = state.latestSignoff
    ? ` (${state.latestSignoff.caName}, reviewed ${formatIsoDate(state.latestSignoff.reviewDate)})`
    : '';
  return `Tax configuration changed after the last CA sign-off${lastSummary}. Record an updated CA review.`;
}

export const TAX_SIGNOFF_AUDIT_FIELDS = {
  caName: 'CA name',
  caMembershipNumber: 'Membership #',
  reviewDate: 'Review date',
  notes: 'Notes',
  status: 'Status',
} as const;

export function taxSignoffAuditView(
  signoff: Pick<TaxConfigSignoff, 'caName' | 'caMembershipNumber' | 'reviewDate' | 'notes'>,
) {
  return {
    caName: signoff.caName,
    caMembershipNumber: signoff.caMembershipNumber || null,
    reviewDate: signoff.reviewDate,
    notes: signoff.notes || null,
    status: TAX_SIGNOFF_STATUS_LABELS.signed_off,
  };
}
