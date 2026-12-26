import type { LedgerNature } from './ledger';
import type { IsoDate } from './financial-year';
import type { VoucherSourceDocument, VoucherType } from './voucher';

/** Which balance a party line affects; payables and receivables are never offset. */
export type PartyAccountSide = 'payable' | 'receivable' | 'other';

export const PARTY_SIDE_LABELS: Record<PartyAccountSide, string> = {
  payable: 'Payable',
  receivable: 'Receivable',
  other: 'Other',
};

export const partySide = (nature: LedgerNature): PartyAccountSide =>
  nature === 'liability' ? 'payable' : nature === 'asset' ? 'receivable' : 'other';

export interface PartyLedgerLine {
  voucherId: string;
  voucherNumber: string | null;
  voucherType: VoucherType;
  voucherDate: IsoDate;
  narration: string;
  lineNo: number;
  ledgerName: string;
  ledgerNature: LedgerNature;
  debitPaise: number;
  creditPaise: number;
  projectName?: string | null;
  workType?: string | null;
  workers?: number | null;
  isReversed?: boolean;
  isReversal?: boolean;
  sourceDocument?: VoucherSourceDocument | null;
}

export interface PartyLedgerEntry extends Omit<PartyLedgerLine, 'ledgerNature'> {
  side: PartyAccountSide;
  projectName: string | null;
  workType: string | null;
  workers: number | null;
  isReversed?: boolean;
  isReversal?: boolean;
  sourceDocument?: VoucherSourceDocument | null;
}

export interface PartyLedger {
  /** What the company owes the party: credits less debits on liability ledgers. */
  payablePaise: number;
  /** What the party owes the company: debits less credits on asset ledgers. */
  receivablePaise: number;
  entries: PartyLedgerEntry[];
}

export interface PartyLedgerTotals {
  totalDebitPaise: number;
  totalCreditPaise: number;
  payablePaise: number;
  receivablePaise: number;
  entryCount: number;
}

/** Sums debit and credit columns across active (non-reversed, non-reversal) party ledger entries while preserving separate payable/receivable balances. */
export function partyLedgerTotals(ledger: PartyLedger): PartyLedgerTotals {
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;
  let entryCount = 0;
  for (const entry of ledger.entries) {
    if (entry.isReversed || entry.isReversal) continue;
    totalDebitPaise += entry.debitPaise;
    totalCreditPaise += entry.creditPaise;
    entryCount += 1;
  }
  return {
    totalDebitPaise,
    totalCreditPaise,
    payablePaise: ledger.payablePaise,
    receivablePaise: ledger.receivablePaise,
    entryCount,
  };
}

export const PARTY_LEDGER_UNASSIGNED_PROJECT = '__unassigned__' as const;

export const PARTY_LEDGER_SORTS = [
  'date_asc',
  'date_desc',
  'project_asc',
  'project_desc',
] as const;

export type PartyLedgerSort = (typeof PARTY_LEDGER_SORTS)[number];

/** Splits comma-separated project names attached to a party ledger entry into individual trimmed names. */
export function splitEntryProjects(projectName: string | null | undefined): string[] {
  if (!projectName) return [];
  return projectName
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Returns sorted unique individual project names appearing across party ledger entries. */
export function partyLedgerProjectNames(entries: readonly PartyLedgerEntry[]): string[] {
  const names = new Set<string>();
  for (const entry of entries) {
    for (const name of splitEntryProjects(entry.projectName)) {
      names.add(name);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** Returns true when at least one party ledger entry has no project assigned. */
export function partyLedgerHasUnassignedProject(entries: readonly PartyLedgerEntry[]): boolean {
  return entries.some((entry) => splitEntryProjects(entry.projectName).length === 0);
}

/** Human-readable label for a selected party ledger project filter value. */
export function partyLedgerProjectFilterLabel(
  projectName: string | null | undefined,
): string | null {
  const trimmed = projectName?.trim();
  if (!trimmed) return null;
  return trimmed === PARTY_LEDGER_UNASSIGNED_PROJECT ? 'No project' : trimmed;
}

function compareEntriesDateAsc(a: PartyLedgerEntry, b: PartyLedgerEntry): number {
  return (
    a.voucherDate.localeCompare(b.voucherDate) ||
    (a.voucherNumber ?? '').localeCompare(b.voucherNumber ?? '') ||
    a.lineNo - b.lineNo
  );
}

/** Filters a party ledger by project and sorts entries while recomputing un-netted payable/receivable totals. */
export function filterAndSortPartyLedger(
  ledger: PartyLedger,
  options?: { projectName?: string | null; sort?: PartyLedgerSort },
): PartyLedger {
  const filterValue = options?.projectName?.trim() || null;
  const sort = options?.sort ?? 'date_asc';

  const filtered = ledger.entries.filter((entry) => {
    if (!filterValue) return true;
    const projects = splitEntryProjects(entry.projectName);
    if (filterValue === PARTY_LEDGER_UNASSIGNED_PROJECT) {
      return projects.length === 0;
    }
    return projects.includes(filterValue);
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'date_asc') {
      return compareEntriesDateAsc(a, b);
    }
    if (sort === 'date_desc') {
      return compareEntriesDateAsc(b, a);
    }
    const projA = a.projectName?.trim() || null;
    const projB = b.projectName?.trim() || null;
    if (projA === null && projB !== null) return 1;
    if (projA !== null && projB === null) return -1;
    if (projA !== null && projB !== null) {
      const cmp = sort === 'project_asc' ? projA.localeCompare(projB) : projB.localeCompare(projA);
      if (cmp !== 0) return cmp;
    }
    return compareEntriesDateAsc(a, b);
  });

  let payablePaise = 0;
  let receivablePaise = 0;
  for (const entry of sorted) {
    if (entry.side === 'payable') payablePaise += entry.creditPaise - entry.debitPaise;
    if (entry.side === 'receivable') receivablePaise += entry.debitPaise - entry.creditPaise;
  }

  return { payablePaise, receivablePaise, entries: sorted };
}

export function buildPartyLedger(lines: PartyLedgerLine[]): PartyLedger {
  let payablePaise = 0;
  let receivablePaise = 0;
  const entries = [...lines]
    .sort(
      (a, b) =>
        a.voucherDate.localeCompare(b.voucherDate) ||
        (a.voucherNumber ?? '').localeCompare(b.voucherNumber ?? '') ||
        a.lineNo - b.lineNo,
    )
    .map(({ ledgerNature, projectName, workType, workers, ...line }) => {
      const side = partySide(ledgerNature);
      if (side === 'payable') payablePaise += line.creditPaise - line.debitPaise;
      if (side === 'receivable') receivablePaise += line.debitPaise - line.creditPaise;
      return {
        ...line,
        side,
        projectName: projectName ?? null,
        workType: workType ?? null,
        workers: workers ?? null,
      };
    });
  return { payablePaise, receivablePaise, entries };
}
