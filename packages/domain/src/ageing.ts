import { billOutstanding } from './debit-note';
import type { IsoDate } from './financial-year';
import { invoiceOutstanding } from './invoice';
import type { PartyType } from './party';
import { daysBetween } from './payables';

export const AGEING_BUCKETS = [
  'current',
  'days1To30',
  'days31To60',
  'days61To90',
  'daysOver90',
] as const;

export type AgeingBucket = (typeof AGEING_BUCKETS)[number];

export const AGEING_BUCKET_LABELS: Record<AgeingBucket, string> = {
  current: 'Current',
  days1To30: '1–30 days',
  days31To60: '31–60 days',
  days61To90: '61–90 days',
  daysOver90: '90+ days',
};

export type AgeingKind = 'payables' | 'receivables';

export interface AgeingBucketTotals {
  currentPaise: number;
  days1To30Paise: number;
  days31To60Paise: number;
  days61To90Paise: number;
  daysOver90Paise: number;
  totalPaise: number;
}

export interface AgeingDocument {
  id: string;
  kind: AgeingKind;
  /** Supplier's invoice number on a bill, or company invoice number (`INV-00001`) on an invoice. */
  documentNumber: string;
  partyId: string;
  partyName: string;
  partyType: PartyType;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  projectId: string | null;
  projectLabel: string | null;
  /** Gross document total (or project line gross on a multi-project bill filtered by project). */
  totalPaise: number;
  /** Open amount included in this ageing report (`> 0`). */
  outstandingPaise: number;
  daysOverdue: number;
  bucket: AgeingBucket;
}

export interface PartyAgeingRow extends AgeingBucketTotals {
  partyId: string;
  partyName: string;
  partyType: PartyType;
  documentCount: number;
  oldestDueDate: IsoDate;
}

export interface AgeingSection {
  totals: AgeingBucketTotals;
  overduePaise: number;
  parties: PartyAgeingRow[];
  documents: AgeingDocument[];
}

export interface ReceivablesAgeingSection extends AgeingSection {
  /** On-account customer receipt balances not yet allocated to an invoice (company-wide only). */
  unallocatedReceiptsPaise: number;
}

export interface AgeingReport {
  asAt: IsoDate;
  projectId: string | null;
  projectLabel: string | null;
  payables: AgeingSection;
  receivables: ReceivablesAgeingSection;
}

export interface AgeingBillLineInput {
  lineNo: number;
  amountPaise: number;
  taxPaise: number;
  projectId: string | null;
  projectLabel: string | null;
}

export interface AgeingBillInput {
  billId: string;
  partyId: string;
  partyName: string;
  partyType: PartyType;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  totalPaise: number;
  tdsPaise: number;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise?: number;
  lines: AgeingBillLineInput[];
}

export interface AgeingInvoiceInput {
  invoiceId: string;
  partyId: string;
  partyName: string;
  partyType: PartyType;
  invoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  projectId: string | null;
  projectLabel: string | null;
  totalPaise: number;
  retentionPaise: number;
  retentionReleasedPaise: number;
  creditNotePaise: number;
  receivedPaise: number;
  nettedPaise?: number;
}

export interface AgeingFilter {
  projectId?: string | null;
  partyId?: string | null;
}

const BUCKET_FIELDS: Record<AgeingBucket, keyof Omit<AgeingBucketTotals, 'totalPaise'>> = {
  current: 'currentPaise',
  days1To30: 'days1To30Paise',
  days31To60: 'days31To60Paise',
  days61To90: 'days61To90Paise',
  daysOver90: 'daysOver90Paise',
};

/** Days past `dueDate` on `asAt`; zero or negative means due today or in the future (`current`). */
export const daysOverdueOn = (dueDate: IsoDate, asAt: IsoDate): number =>
  daysBetween(dueDate, asAt);

export function ageingBucket(dueDate: IsoDate, asAt: IsoDate): AgeingBucket {
  const overdue = daysOverdueOn(dueDate, asAt);
  if (overdue <= 0) return 'current';
  if (overdue <= 30) return 'days1To30';
  if (overdue <= 60) return 'days31To60';
  if (overdue <= 90) return 'days61To90';
  return 'daysOver90';
}

export const emptyAgeingTotals = (): AgeingBucketTotals => ({
  currentPaise: 0,
  days1To30Paise: 0,
  days31To60Paise: 0,
  days61To90Paise: 0,
  daysOver90Paise: 0,
  totalPaise: 0,
});

function addBucketAmount(
  totals: AgeingBucketTotals,
  bucket: AgeingBucket,
  amountPaise: number,
): void {
  totals[BUCKET_FIELDS[bucket]] += amountPaise;
  totals.totalPaise += amountPaise;
}

/**
 * Splits `amountPaise` across `weights` in integer paise by largest remainder, breaking ties by
 * earlier index so project shares on multi-line bills are deterministic and sum to `amountPaise`.
 */
export function allocateProportionally(amountPaise: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  if (amountPaise <= 0) return weights.map(() => 0);
  const totalWeight = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  if (totalWeight <= 0) return weights.map((_, index) => (index === 0 ? amountPaise : 0));

  const exact = weights.map((weight) => (amountPaise * Math.max(0, weight)) / totalWeight);
  const floors = exact.map((share) => Math.floor(share));
  const remainder = amountPaise - floors.reduce((sum, share) => sum + share, 0);

  const ranked = exact
    .map((share, index) => ({ index, fraction: share - floors[index]! }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (let i = 0; i < remainder; i++) {
    floors[ranked[i]!.index]! += 1;
  }
  return floors;
}

interface BillProjectGroup {
  projectId: string | null;
  projectLabel: string | null;
  subtotalPaise: number;
  grossPaise: number;
}

function groupBillLinesByProject(lines: readonly AgeingBillLineInput[]): BillProjectGroup[] {
  const ordered = [...lines].sort((a, b) => a.lineNo - b.lineNo);
  const groups = new Map<string, BillProjectGroup>();
  for (const line of ordered) {
    const key = line.projectId ?? '';
    const existing = groups.get(key);
    const gross = line.amountPaise + line.taxPaise;
    if (existing) {
      existing.subtotalPaise += line.amountPaise;
      existing.grossPaise += gross;
    } else {
      groups.set(key, {
        projectId: line.projectId,
        projectLabel: line.projectLabel,
        subtotalPaise: line.amountPaise,
        grossPaise: gross,
      });
    }
  }
  return [...groups.values()];
}

/** Groups open documents by party and totals each ageing bucket. */
export function summariseAgeingDocuments(documents: readonly AgeingDocument[]): AgeingSection {
  const sorted = [...documents].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.invoiceDate.localeCompare(b.invoiceDate) ||
      a.documentNumber.localeCompare(b.documentNumber),
  );
  const totals = emptyAgeingTotals();
  const byParty = new Map<string, PartyAgeingRow>();

  for (const doc of sorted) {
    addBucketAmount(totals, doc.bucket, doc.outstandingPaise);
    let row = byParty.get(doc.partyId);
    if (!row) {
      row = {
        partyId: doc.partyId,
        partyName: doc.partyName,
        partyType: doc.partyType,
        documentCount: 0,
        oldestDueDate: doc.dueDate,
        ...emptyAgeingTotals(),
      };
      byParty.set(doc.partyId, row);
    }
    row.documentCount += 1;
    if (doc.dueDate < row.oldestDueDate) row.oldestDueDate = doc.dueDate;
    addBucketAmount(row, doc.bucket, doc.outstandingPaise);
  }

  const parties = [...byParty.values()].sort((a, b) => {
    const overdueA = a.totalPaise - a.currentPaise;
    const overdueB = b.totalPaise - b.currentPaise;
    return (
      overdueB - overdueA ||
      a.oldestDueDate.localeCompare(b.oldestDueDate) ||
      b.totalPaise - a.totalPaise ||
      a.partyName.localeCompare(b.partyName)
    );
  });

  return {
    totals,
    overduePaise: totals.totalPaise - totals.currentPaise,
    parties,
    documents: sorted,
  };
}

/** Filters an ageing section to one party (or returns it unchanged when `partyId` is null). */
export function filterAgeingSection(section: AgeingSection, partyId: string | null): AgeingSection {
  if (!partyId) return section;
  return summariseAgeingDocuments(section.documents.filter((doc) => doc.partyId === partyId));
}

/**
 * Builds the AP ageing section from posted supplier bills as at `asAt`. Multi-line bills spanning
 * more than one project are attributed pro-rata by each project's net payable share.
 */
export function buildPayablesAgeing(
  bills: readonly AgeingBillInput[],
  asAt: IsoDate,
  filter: AgeingFilter = {},
): AgeingSection {
  const projectFilter = filter.projectId ?? null;
  const partyFilter = filter.partyId ?? null;
  const documents: AgeingDocument[] = [];

  for (const bill of bills) {
    if (bill.invoiceDate > asAt) continue;
    if (partyFilter && bill.partyId !== partyFilter) continue;

    const fullOutstanding = billOutstanding(bill);
    if (fullOutstanding <= 0) continue;

    const groups = groupBillLinesByProject(bill.lines);
    let outstandingPaise = fullOutstanding;
    let totalPaise = bill.totalPaise;
    let projectId: string | null = null;
    let projectLabel: string | null = null;

    if (projectFilter) {
      const targetIndex = groups.findIndex((group) => group.projectId === projectFilter);
      if (targetIndex === -1) continue;
      const target = groups[targetIndex]!;
      projectId = target.projectId;
      projectLabel = target.projectLabel;
      if (groups.length > 1) {
        const tdsShares = allocateProportionally(
          bill.tdsPaise,
          groups.map((group) => group.subtotalPaise),
        );
        const netWeights = groups.map((group, index) =>
          Math.max(0, group.grossPaise - tdsShares[index]!),
        );
        const weightSum = netWeights.reduce((sum, weight) => sum + weight, 0);
        const shares = allocateProportionally(
          fullOutstanding,
          weightSum > 0 ? netWeights : groups.map((group) => group.grossPaise),
        );
        outstandingPaise = shares[targetIndex]!;
        totalPaise = target.grossPaise;
      }
      if (outstandingPaise <= 0) continue;
    } else {
      const tagged = groups.filter((group) => group.projectId !== null);
      if (tagged.length === 1 && groups.length === 1) {
        projectId = tagged[0]!.projectId;
        projectLabel = tagged[0]!.projectLabel;
      } else if (tagged.length > 0) {
        projectLabel = tagged
          .map((group) => group.projectLabel)
          .filter((label): label is string => Boolean(label))
          .join(', ');
      }
    }

    documents.push({
      id: bill.billId,
      kind: 'payables',
      documentNumber: bill.supplierInvoiceNumber,
      partyId: bill.partyId,
      partyName: bill.partyName,
      partyType: bill.partyType,
      invoiceDate: bill.invoiceDate,
      dueDate: bill.dueDate,
      projectId,
      projectLabel,
      totalPaise,
      outstandingPaise,
      daysOverdue: daysOverdueOn(bill.dueDate, asAt),
      bucket: ageingBucket(bill.dueDate, asAt),
    });
  }

  return summariseAgeingDocuments(documents);
}

/** Builds the AR ageing section from posted client invoices as at `asAt`. */
export function buildReceivablesAgeing(
  invoices: readonly AgeingInvoiceInput[],
  asAt: IsoDate,
  filter: AgeingFilter = {},
): AgeingSection {
  const projectFilter = filter.projectId ?? null;
  const partyFilter = filter.partyId ?? null;
  const documents: AgeingDocument[] = [];

  for (const invoice of invoices) {
    if (invoice.invoiceDate > asAt) continue;
    if (projectFilter && invoice.projectId !== projectFilter) continue;
    if (partyFilter && invoice.partyId !== partyFilter) continue;

    const outstandingPaise = invoiceOutstanding(invoice);
    if (outstandingPaise <= 0) continue;

    documents.push({
      id: invoice.invoiceId,
      kind: 'receivables',
      documentNumber: invoice.invoiceNumber,
      partyId: invoice.partyId,
      partyName: invoice.partyName,
      partyType: invoice.partyType,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      projectId: invoice.projectId,
      projectLabel: invoice.projectLabel,
      totalPaise: invoice.totalPaise,
      outstandingPaise,
      daysOverdue: daysOverdueOn(invoice.dueDate, asAt),
      bucket: ageingBucket(invoice.dueDate, asAt),
    });
  }

  return summariseAgeingDocuments(documents);
}
