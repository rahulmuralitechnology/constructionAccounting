import type { IsoDate } from './financial-year';
import { invoiceOutstanding, invoiceRetentionHeld, type InvoiceSummary } from './invoice';
import { partyTypeLabel, type Party, type PartyType } from './party';
import type { PayableBill } from './payables';
import type { ReceiptSummary } from './receipt';
import type { PayableClaim } from './reimbursement';

export type ReceivablePayableTab = 'receivable' | 'payable';
export type BalanceFilterMode = 'with_balance' | 'overdue' | 'all';
export type PayableSourceKind = 'bill' | 'claim';

export interface DateRangeFilter {
  from?: IsoDate | null;
  to?: IsoDate | null;
}

/** Returns true when `date` falls within the inclusive `[from, to]` bounds. */
export function isWithinDateRange(date: IsoDate, range?: DateRangeFilter | null): boolean {
  if (!range) return true;
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

export interface ReceivableInvoiceItem {
  id: string;
  invoiceNumber: string;
  partyId: string;
  partyCode: string;
  partyName: string;
  projectName: string | null;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  totalPaise: number;
  receivedPaise: number;
  retentionHeldPaise: number;
  outstandingPaise: number;
  isOverdue: boolean;
}

export interface ClientReceivableRow {
  partyId: string;
  partyCode: string;
  partyName: string;
  partyType: PartyType;
  phone: string;
  active: boolean;
  openInvoiceCount: number;
  openingBalancePaise: number;
  totalBilledPaise: number;
  receivedPaise: number;
  retentionHeldPaise: number;
  unallocatedReceiptPaise: number;
  overduePaise: number;
  receivablePaise: number;
  oldestDueDate: IsoDate | null;
  invoices: ReceivableInvoiceItem[];
}

export interface PayableDocumentItem {
  id: string;
  source: PayableSourceKind;
  documentNumber: string;
  partyId: string;
  partyCode: string;
  partyName: string;
  partyType: PartyType;
  date: IsoDate;
  dueDate: IsoDate | null;
  description: string;
  totalPaise: number;
  paidOrAppliedPaise: number;
  payablePaise: number;
  isOverdue: boolean;
}

export interface PartyPayableRow {
  partyId: string;
  partyCode: string;
  partyName: string;
  partyType: PartyType;
  phone: string;
  active: boolean;
  openItemCount: number;
  openingBalancePaise: number;
  openBillCount: number;
  openClaimCount: number;
  billPayablePaise: number;
  claimPayablePaise: number;
  overduePaise: number;
  payablePaise: number;
  oldestDueDate: IsoDate | null;
  items: PayableDocumentItem[];
}

export interface PayableCategoryTotal {
  partyType: PartyType;
  label: string;
  partyCount: number;
  itemCount: number;
  payablePaise: number;
  overduePaise: number;
}

export interface ReceivablePayableSummary {
  asOf: IsoDate;
  receivables: {
    totalPaise: number;
    overduePaise: number;
    retentionHeldPaise: number;
    unallocatedReceiptsPaise: number;
    openInvoiceCount: number;
    clientsWithDuesCount: number;
    clients: ClientReceivableRow[];
    openInvoices: ReceivableInvoiceItem[];
  };
  payables: {
    totalPaise: number;
    overduePaise: number;
    billPayablePaise: number;
    claimPayablePaise: number;
    openItemCount: number;
    partiesWithDuesCount: number;
    byCategory: PayableCategoryTotal[];
    parties: PartyPayableRow[];
    openItems: PayableDocumentItem[];
  };
  netPositionPaise: number;
}

interface ResolvedPartyInfo {
  partyCode: string;
  partyName: string;
  partyType: PartyType;
  phone: string;
  active: boolean;
}

function splitPartyLabel(label: string): { code: string; name: string } {
  const sepIndex = label.indexOf(' · ');
  if (sepIndex === -1) return { code: '', name: label.trim() };
  return {
    code: label.slice(0, sepIndex).trim(),
    name: label.slice(sepIndex + 3).trim(),
  };
}

function resolvePartyInfo(
  partyById: ReadonlyMap<string, Party>,
  partyId: string,
  fallback: { code?: string; label?: string; type: PartyType },
): ResolvedPartyInfo {
  const party = partyById.get(partyId);
  if (party) {
    return {
      partyCode: party.code,
      partyName: party.name,
      partyType: party.type,
      phone: party.phone,
      active: party.active,
    };
  }
  const parsed = splitPartyLabel(fallback.label ?? '');
  return {
    partyCode: fallback.code ?? parsed.code,
    partyName: parsed.name || fallback.label || 'Unknown contact',
    partyType: fallback.type,
    phone: '',
    active: true,
  };
}

function earlierDate(a: IsoDate | null, b: IsoDate | null): IsoDate | null {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b;
}

function createEmptyClientRow(partyId: string, info: ResolvedPartyInfo): ClientReceivableRow {
  return {
    partyId,
    partyCode: info.partyCode,
    partyName: info.partyName,
    partyType: info.partyType,
    phone: info.phone,
    active: info.active,
    openInvoiceCount: 0,
    openingBalancePaise: 0,
    totalBilledPaise: 0,
    receivedPaise: 0,
    retentionHeldPaise: 0,
    unallocatedReceiptPaise: 0,
    overduePaise: 0,
    receivablePaise: 0,
    oldestDueDate: null,
    invoices: [],
  };
}

function createEmptyPayableRow(partyId: string, info: ResolvedPartyInfo): PartyPayableRow {
  return {
    partyId,
    partyCode: info.partyCode,
    partyName: info.partyName,
    partyType: info.partyType,
    phone: info.phone,
    active: info.active,
    openItemCount: 0,
    openingBalancePaise: 0,
    openBillCount: 0,
    openClaimCount: 0,
    billPayablePaise: 0,
    claimPayablePaise: 0,
    overduePaise: 0,
    payablePaise: 0,
    oldestDueDate: null,
    items: [],
  };
}

/**
 * Aggregates amounts to receive from each client and amounts to pay/share with each labour
 * contractor, supplier, subcontractor, employee, or other contact. Payables and receivables are
 * kept strictly separate and never auto-offset.
 */
export function buildReceivablePayableSummary(input: {
  parties: readonly Party[];
  invoices: readonly InvoiceSummary[];
  payables: readonly PayableBill[];
  payableClaims: readonly PayableClaim[];
  receipts?: readonly ReceiptSummary[];
  asOf: IsoDate;
  receivableDateRange?: DateRangeFilter | null;
  payableDateRange?: DateRangeFilter | null;
}): ReceivablePayableSummary {
  const {
    parties,
    invoices,
    payables,
    payableClaims,
    receipts = [],
    asOf,
    receivableDateRange,
    payableDateRange,
  } = input;
  const partyById = new Map(parties.map((party) => [party.id, party]));

  const clientMap = new Map<string, ClientReceivableRow>();
  const payableMap = new Map<string, PartyPayableRow>();

  let receivablesTotalPaise = 0;

  for (const party of parties) {
    const info = resolvePartyInfo(partyById, party.id, { type: party.type });
    if (party.type === 'customer') {
      clientMap.set(party.id, createEmptyClientRow(party.id, info));
    } else {
      payableMap.set(party.id, createEmptyPayableRow(party.id, info));
    }
  }
  let receivablesOverduePaise = 0;
  let receivablesRetentionHeldPaise = 0;
  let unallocatedReceiptsPaise = 0;
  const allOpenInvoices: ReceivableInvoiceItem[] = [];

  for (const inv of invoices) {
    if (inv.status !== 'posted' || inv.reversed) continue;
    if (!isWithinDateRange(inv.invoiceDate, receivableDateRange)) continue;
    let client = clientMap.get(inv.partyId);
    if (!client) {
      const info = resolvePartyInfo(partyById, inv.partyId, {
        label: inv.partyName,
        type: 'customer',
      });
      client = createEmptyClientRow(inv.partyId, info);
      clientMap.set(inv.partyId, client);
    }

    const outstandingPaise = Math.max(0, invoiceOutstanding(inv));
    const retentionHeldPaise = invoiceRetentionHeld(inv);
    const settledPaise = inv.receivedPaise + inv.creditNotePaise + inv.nettedPaise;
    const isOverdue = outstandingPaise > 0 && inv.dueDate < asOf;

    client.totalBilledPaise += inv.totalPaise;
    client.receivedPaise += settledPaise;
    client.retentionHeldPaise += retentionHeldPaise;
    client.receivablePaise += outstandingPaise;

    receivablesRetentionHeldPaise += retentionHeldPaise;
    receivablesTotalPaise += outstandingPaise;

    if (outstandingPaise > 0) {
      client.openInvoiceCount += 1;
      client.oldestDueDate = earlierDate(client.oldestDueDate, inv.dueDate);
      if (isOverdue) {
        client.overduePaise += outstandingPaise;
        receivablesOverduePaise += outstandingPaise;
      }
      const item: ReceivableInvoiceItem = {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyId: inv.partyId,
        partyCode: client.partyCode,
        partyName: client.partyName,
        projectName: inv.projectName,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        totalPaise: inv.totalPaise,
        receivedPaise: settledPaise,
        retentionHeldPaise,
        outstandingPaise,
        isOverdue,
      };
      client.invoices.push(item);
      allOpenInvoices.push(item);
    }
  }

  for (const receipt of receipts) {
    if (receipt.reversed || receipt.unallocatedPaise <= 0) continue;
    if (!isWithinDateRange(receipt.receiptDate, receivableDateRange)) continue;
    unallocatedReceiptsPaise += receipt.unallocatedPaise;
    const client = clientMap.get(receipt.partyId);
    if (client) {
      client.unallocatedReceiptPaise += receipt.unallocatedPaise;
    }
  }

  // Apply client opening balances dynamically, netting unallocated receipts and standalone receipt/journal credits
  for (const party of parties) {
    if (party.type !== 'customer') continue;
    const client = clientMap.get(party.id);
    if (!client) continue;
    const rawOpening = party.openingBalancePaise ?? 0;
    const openingReceivable = rawOpening > 0 ? rawOpening : 0;
    const standaloneCredit = party.standaloneReceivableCreditPaise ?? 0;
    const extraManualDebit = standaloneCredit < 0 ? -standaloneCredit : 0;
    const availableCredits =
      client.unallocatedReceiptPaise + (standaloneCredit > 0 ? standaloneCredit : 0);
    const appliedToOpening = Math.min(openingReceivable, availableCredits);
    const appliedFromReceipts = Math.min(appliedToOpening, client.unallocatedReceiptPaise);
    const openingRemaining = openingReceivable - appliedToOpening;

    client.openingBalancePaise = openingReceivable;
    client.receivedPaise += appliedToOpening;
    client.unallocatedReceiptPaise -= appliedFromReceipts;
    unallocatedReceiptsPaise -= appliedFromReceipts;
    client.receivablePaise += openingRemaining + extraManualDebit;
    receivablesTotalPaise += openingRemaining + extraManualDebit;
  }

  let payablesTotalPaise = 0;
  let payablesOverduePaise = 0;
  let billPayablePaise = 0;
  let claimPayablePaise = 0;
  const allOpenPayableItems: PayableDocumentItem[] = [];

  for (const bill of payables) {
    if (bill.outstandingPaise <= 0) continue;
    if (!isWithinDateRange(bill.invoiceDate, payableDateRange)) continue;
    let row = payableMap.get(bill.partyId);
    if (!row) {
      const info = resolvePartyInfo(partyById, bill.partyId, {
        label: bill.partyName,
        type: bill.partyType,
      });
      row = createEmptyPayableRow(bill.partyId, info);
      payableMap.set(bill.partyId, row);
    }

    const isOverdue = bill.dueDate < asOf;
    row.openBillCount += 1;
    row.openItemCount += 1;
    row.billPayablePaise += bill.outstandingPaise;
    row.payablePaise += bill.outstandingPaise;
    row.oldestDueDate = earlierDate(row.oldestDueDate, bill.dueDate);

    billPayablePaise += bill.outstandingPaise;
    payablesTotalPaise += bill.outstandingPaise;
    if (isOverdue) {
      row.overduePaise += bill.outstandingPaise;
      payablesOverduePaise += bill.outstandingPaise;
    }

    const item: PayableDocumentItem = {
      id: bill.billId,
      source: 'bill',
      documentNumber: bill.supplierInvoiceNumber,
      partyId: bill.partyId,
      partyCode: row.partyCode,
      partyName: row.partyName,
      partyType: row.partyType,
      date: bill.invoiceDate,
      dueDate: bill.dueDate,
      description: 'Purchase / Contractor Bill',
      totalPaise: bill.totalPaise,
      paidOrAppliedPaise: bill.paidPaise,
      payablePaise: bill.outstandingPaise,
      isOverdue,
    };
    row.items.push(item);
    allOpenPayableItems.push(item);
  }

  for (const claim of payableClaims) {
    if (claim.payablePaise <= 0) continue;
    if (!isWithinDateRange(claim.toDate, payableDateRange)) continue;
    let row = payableMap.get(claim.employeeId);
    if (!row) {
      const info = resolvePartyInfo(partyById, claim.employeeId, {
        code: claim.employeeCode,
        label: claim.employeeName,
        type: 'employee',
      });
      row = createEmptyPayableRow(claim.employeeId, info);
      payableMap.set(claim.employeeId, row);
    }

    row.openClaimCount += 1;
    row.openItemCount += 1;
    row.claimPayablePaise += claim.payablePaise;
    row.payablePaise += claim.payablePaise;

    claimPayablePaise += claim.payablePaise;
    payablesTotalPaise += claim.payablePaise;

    const item: PayableDocumentItem = {
      id: claim.claimId,
      source: 'claim',
      documentNumber: claim.claimNumber,
      partyId: claim.employeeId,
      partyCode: row.partyCode,
      partyName: row.partyName,
      partyType: row.partyType,
      date: claim.toDate,
      dueDate: null,
      description: claim.purpose || 'TA/DA Claim',
      totalPaise: claim.totalPaise,
      paidOrAppliedPaise: claim.advanceAppliedPaise,
      payablePaise: claim.payablePaise,
      isOverdue: false,
    };
    row.items.push(item);
    allOpenPayableItems.push(item);
  }

  // Apply non-client opening balances dynamically, netting unallocated payments and standalone payment/journal debits
  for (const party of parties) {
    if (party.type === 'customer') continue;
    const row = payableMap.get(party.id);
    if (!row) continue;
    const rawOpening = party.openingBalancePaise ?? 0;
    const openingPayable = rawOpening < 0 ? -rawOpening : 0;
    const unallocatedPay = party.unallocatedPaymentPaise ?? 0;
    const extraManualCredit = unallocatedPay < 0 ? -unallocatedPay : 0;
    const availableDebits = unallocatedPay > 0 ? unallocatedPay : 0;
    const appliedToOpening = Math.min(openingPayable, availableDebits);
    const openingRemaining = openingPayable - appliedToOpening;

    row.openingBalancePaise = openingPayable;
    row.payablePaise += openingRemaining + extraManualCredit;
    payablesTotalPaise += openingRemaining + extraManualCredit;
  }

  const sortInvoices = (list: ReceivableInvoiceItem[]) =>
    list.sort(
      (a, b) =>
        a.dueDate.localeCompare(b.dueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber),
    );

  const sortPayableItems = (list: PayableDocumentItem[]) =>
    list.sort((a, b) => {
      if (a.dueDate && b.dueDate) {
        const cmp = a.dueDate.localeCompare(b.dueDate);
        if (cmp !== 0) return cmp;
      } else if (a.dueDate) {
        return -1;
      } else if (b.dueDate) {
        return 1;
      }
      return a.date.localeCompare(b.date) || a.documentNumber.localeCompare(b.documentNumber);
    });

  const clients = [...clientMap.values()].map((row) => {
    sortInvoices(row.invoices);
    return row;
  });
  clients.sort(
    (a, b) =>
      b.receivablePaise - a.receivablePaise ||
      b.overduePaise - a.overduePaise ||
      a.partyName.localeCompare(b.partyName),
  );
  sortInvoices(allOpenInvoices);

  const payableParties = [...payableMap.values()].map((row) => {
    sortPayableItems(row.items);
    return row;
  });
  payableParties.sort(
    (a, b) =>
      b.payablePaise - a.payablePaise ||
      b.overduePaise - a.overduePaise ||
      a.partyName.localeCompare(b.partyName),
  );
  sortPayableItems(allOpenPayableItems);

  const categoryMap = new Map<PartyType, PayableCategoryTotal>();
  for (const row of payableParties) {
    if (row.payablePaise <= 0) continue;
    const existing = categoryMap.get(row.partyType);
    if (existing) {
      existing.partyCount += 1;
      existing.itemCount += row.openItemCount;
      existing.payablePaise += row.payablePaise;
      existing.overduePaise += row.overduePaise;
    } else {
      categoryMap.set(row.partyType, {
        partyType: row.partyType,
        label: partyTypeLabel(row.partyType),
        partyCount: 1,
        itemCount: row.openItemCount,
        payablePaise: row.payablePaise,
        overduePaise: row.overduePaise,
      });
    }
  }
  const byCategory = [...categoryMap.values()].sort(
    (a, b) => b.payablePaise - a.payablePaise || a.label.localeCompare(b.label),
  );

  return {
    asOf,
    receivables: {
      totalPaise: receivablesTotalPaise,
      overduePaise: receivablesOverduePaise,
      retentionHeldPaise: receivablesRetentionHeldPaise,
      unallocatedReceiptsPaise,
      openInvoiceCount: allOpenInvoices.length,
      clientsWithDuesCount: clients.filter((c) => c.receivablePaise > 0).length,
      clients,
      openInvoices: allOpenInvoices,
    },
    payables: {
      totalPaise: payablesTotalPaise,
      overduePaise: payablesOverduePaise,
      billPayablePaise,
      claimPayablePaise,
      openItemCount: allOpenPayableItems.length,
      partiesWithDuesCount: payableParties.filter((p) => p.payablePaise > 0).length,
      byCategory,
      parties: payableParties,
      openItems: allOpenPayableItems,
    },
    netPositionPaise: receivablesTotalPaise - payablesTotalPaise,
  };
}

function matchesSearch(
  row: { partyName: string; partyCode: string; phone: string },
  query: string,
): boolean {
  if (!query) return true;
  return (
    row.partyName.toLowerCase().includes(query) ||
    row.partyCode.toLowerCase().includes(query) ||
    row.phone.toLowerCase().includes(query)
  );
}

/** Filters client receivable rows by search query and balance/overdue mode. */
export function filterClientReceivables(
  rows: readonly ClientReceivableRow[],
  filter: { search?: string; mode?: BalanceFilterMode },
): ClientReceivableRow[] {
  const query = (filter.search ?? '').trim().toLowerCase();
  const mode = filter.mode ?? 'with_balance';
  return rows.filter((row) => {
    if (mode === 'with_balance' && row.receivablePaise <= 0) return false;
    if (mode === 'overdue' && row.overduePaise <= 0) return false;
    return matchesSearch(row, query);
  });
}

/** Filters payable party rows by search query, balance/overdue mode, and party category. */
export function filterPartyPayables(
  rows: readonly PartyPayableRow[],
  filter: { search?: string; mode?: BalanceFilterMode; partyType?: PartyType | 'all' },
): PartyPayableRow[] {
  const query = (filter.search ?? '').trim().toLowerCase();
  const mode = filter.mode ?? 'with_balance';
  const partyType = filter.partyType ?? 'all';
  return rows.filter((row) => {
    if (mode === 'with_balance' && row.payablePaise <= 0) return false;
    if (mode === 'overdue' && row.overduePaise <= 0) return false;
    if (partyType !== 'all' && row.partyType !== partyType) return false;
    return matchesSearch(row, query);
  });
}
