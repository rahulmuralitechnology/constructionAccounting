import type { IsoDate } from './financial-year';
import type { PartyType } from './party';

/** Bills falling due within this many days of the as-of date count as due soon. */
export const DUE_SOON_DAYS = 7;

export type PayableStatus = 'overdue' | 'due_soon' | 'not_due';

export const PAYABLE_STATUS_LABELS: Record<PayableStatus, string> = {
  overdue: 'Overdue',
  due_soon: `Due within ${DUE_SOON_DAYS} days`,
  not_due: 'Not yet due',
};

/** A posted bill with something still to pay. */
export interface PayableBill {
  billId: string;
  partyId: string;
  /** `code · name` of the supplier or contractor. */
  partyName: string;
  partyType: PartyType;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  totalPaise: number;
  /** TDS withheld, which is owed to the government rather than the supplier. */
  tdsPaise: number;
  paidPaise: number;
  outstandingPaise: number;
}

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export const daysBetween = (from: IsoDate, to: IsoDate) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export function payableStatus(dueDate: IsoDate, asOf: IsoDate): PayableStatus {
  const days = daysBetween(asOf, dueDate);
  if (days < 0) return 'overdue';
  return days <= DUE_SOON_DAYS ? 'due_soon' : 'not_due';
}

/** "Overdue by 30 days", "Due today", "Due in 3 days". */
export function describeDue(dueDate: IsoDate, asOf: IsoDate): string {
  const days = daysBetween(asOf, dueDate);
  const plural = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  if (days < 0) return `Overdue by ${plural(-days)}`;
  if (days === 0) return 'Due today';
  return `Due in ${plural(days)}`;
}

export interface PayablesTotals {
  outstandingPaise: number;
  dueSoonPaise: number;
  overduePaise: number;
}

export function payablesTotals(bills: PayableBill[], asOf: IsoDate): PayablesTotals {
  const totals: PayablesTotals = { outstandingPaise: 0, dueSoonPaise: 0, overduePaise: 0 };
  for (const bill of bills) {
    totals.outstandingPaise += bill.outstandingPaise;
    const status = payableStatus(bill.dueDate, asOf);
    if (status === 'overdue') totals.overduePaise += bill.outstandingPaise;
    if (status === 'due_soon') totals.dueSoonPaise += bill.outstandingPaise;
  }
  return totals;
}

export interface SupplierPayables extends PayablesTotals {
  partyId: string;
  partyName: string;
  partyType: PartyType;
  bills: number;
  /** Earliest due date among the supplier's outstanding bills. */
  oldestDueDate: IsoDate;
}

/** One row per supplier, most overdue first. */
export function payablesBySupplier(bills: PayableBill[], asOf: IsoDate): SupplierPayables[] {
  const groups = new Map<string, PayableBill[]>();
  for (const bill of bills) {
    groups.set(bill.partyId, [...(groups.get(bill.partyId) ?? []), bill]);
  }
  return [...groups.values()]
    .map((group) => ({
      partyId: group[0]!.partyId,
      partyName: group[0]!.partyName,
      partyType: group[0]!.partyType,
      bills: group.length,
      oldestDueDate: group.map((bill) => bill.dueDate).sort()[0]!,
      ...payablesTotals(group, asOf),
    }))
    .sort(
      (a, b) =>
        b.overduePaise - a.overduePaise ||
        a.oldestDueDate.localeCompare(b.oldestDueDate) ||
        a.partyName.localeCompare(b.partyName),
    );
}

export interface PayablesFilter {
  status: PayableStatus | 'all';
  partyId: string | null;
  partyType: PartyType | 'all';
}

export function filterPayables(
  bills: PayableBill[],
  asOf: IsoDate,
  filter: PayablesFilter,
): PayableBill[] {
  return bills
    .filter(
      (bill) =>
        (filter.status === 'all' || payableStatus(bill.dueDate, asOf) === filter.status) &&
        (!filter.partyId || bill.partyId === filter.partyId) &&
        (filter.partyType === 'all' || bill.partyType === filter.partyType),
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.partyName.localeCompare(b.partyName));
}
