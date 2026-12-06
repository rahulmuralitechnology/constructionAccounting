/**
 * Party work statement (labour contractor / supplier / equipment owner): every piece of site
 * work recorded against the party, and the grouping used to credit it on a bill.
 */

export type WorkEntryKind = 'labour' | 'material' | 'equipment';

export const WORK_ENTRY_KIND_LABELS: Record<WorkEntryKind, string> = {
  labour: 'Labour',
  material: 'Material',
  equipment: 'Equipment',
};

export interface WorkStatementEntry {
  kind: WorkEntryKind;
  id: string;
  date: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  siteId: string;
  siteCode: string;
  siteName: string;
  /** Work / material / equipment name. */
  work: string;
  /** Plain detail, e.g. "2 workers · OT 1 × 2 hrs @ ₹300" or "10 bags @ ₹380". */
  detail: string;
  /** Workers present (labour only). */
  workers: number | null;
  /** Wage per worker per day, material rate or hire rate, in paise. */
  ratePaise: number;
  /** OT amount included in `amountPaise` (labour only). */
  otPaise: number;
  amountPaise: number;
  /** Bill the entry was credited on, or null while still to be credited. */
  creditedBillId: string | null;
}

export interface WorkStatement {
  partyId: string;
  entries: WorkStatementEntry[];
  totals: { amountPaise: number; creditedPaise: number; pendingPaise: number };
}

export type WorkCreditMode = 'site' | 'total';

export interface WorkCreditRequest {
  entries: { kind: WorkEntryKind; id: string }[];
  mode: WorkCreditMode;
  invoiceDate: string;
  /** Contractor's bill number; generated when blank. */
  reference?: string;
}

export interface WorkCreditGroup {
  /** Site of the group in site-wise mode, else null. */
  siteId: string | null;
  siteCode: string | null;
  entries: WorkStatementEntry[];
  amountPaise: number;
}

export function summarizeWorkStatement(
  partyId: string,
  entries: WorkStatementEntry[],
): WorkStatement {
  const sorted = [...entries].sort(
    (a, b) =>
      b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id),
  );
  const amountPaise = sorted.reduce((s, e) => s + e.amountPaise, 0);
  const creditedPaise = sorted
    .filter((e) => e.creditedBillId)
    .reduce((s, e) => s + e.amountPaise, 0);
  return {
    partyId,
    entries: sorted,
    totals: { amountPaise, creditedPaise, pendingPaise: amountPaise - creditedPaise },
  };
}

/** Groups selected entries into bills: one per site (site-wise) or one for everything. */
export function groupWorkCredit(
  entries: readonly WorkStatementEntry[],
  mode: WorkCreditMode,
): WorkCreditGroup[] {
  const groups = new Map<string, WorkCreditGroup>();
  const ordered = [...entries].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id),
  );
  for (const e of ordered) {
    const key = mode === 'site' ? e.siteId : 'all';
    const group = groups.get(key) ?? {
      siteId: mode === 'site' ? e.siteId : null,
      siteCode: mode === 'site' ? e.siteCode : null,
      entries: [],
      amountPaise: 0,
    };
    group.entries.push(e);
    group.amountPaise += e.amountPaise;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Checks a credit request against the party's statement. */
export function validateWorkCreditRequest(
  request: WorkCreditRequest,
  statement: readonly WorkStatementEntry[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (request.mode !== 'site' && request.mode !== 'total')
    errors.mode = 'Choose site-wise or total.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(request.invoiceDate ?? ''))
    errors.invoiceDate = 'Enter the bill date.';
  if ((request.reference ?? '').length > 100) errors.reference = 'Use at most 100 characters.';
  if (!Array.isArray(request.entries) || request.entries.length === 0) {
    errors.entries = 'Select the work to credit.';
    return errors;
  }
  const byKey = new Map(statement.map((e) => [`${e.kind}:${e.id}`, e]));
  const seen = new Set<string>();
  for (const ref of request.entries) {
    const key = `${ref.kind}:${ref.id}`;
    const entry = byKey.get(key);
    if (!entry || seen.has(key)) {
      errors.entries = 'Some selected work is not on this statement.';
      break;
    }
    if (entry.creditedBillId) {
      errors.entries = 'Some selected work is already credited.';
      break;
    }
    if (entry.amountPaise <= 0) {
      errors.entries = 'Some selected work has no amount. Add a rate to it first.';
      break;
    }
    seen.add(key);
  }
  return errors;
}

/** Default contractor bill number for a credit: WS-<yyyymmdd>-<site or ALL>. */
export function workCreditReference(invoiceDate: string, siteCode: string | null): string {
  return `WS-${invoiceDate.replaceAll('-', '')}-${siteCode ?? 'ALL'}`;
}
