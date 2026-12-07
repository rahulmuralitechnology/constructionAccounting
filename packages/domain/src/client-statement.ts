/**
 * Client period bill: opening balance, work done in the period (labour incl. OT, materials,
 * equipment) as debits, money received as credits, and CP (contractor's profit) on the period's
 * work — never on the opening balance — added at the end.
 */

export type ClientWorkKind = 'labour' | 'material' | 'equipment';

export interface ClientWorkItem {
  date: string;
  projectCode: string;
  siteCode: string;
  kind: ClientWorkKind;
  /** e.g. "Mason · 2 workers @ ₹1,200/day · OT 1 × 2 hrs @ ₹300/hr" */
  description: string;
  amountPaise: number;
}

export interface ClientReceiptItem {
  date: string;
  projectCode: string | null;
  description: string;
  amountPaise: number;
}

export type ClientBillDetail = 'day' | 'item';

export interface ClientStatementRow {
  date: string;
  particulars: string;
  debitPaise: number;
  creditPaise: number;
  balancePaise: number;
}

export interface ClientStatement {
  from: string;
  to: string;
  detail: ClientBillDetail;
  openingPaise: number;
  rows: ClientStatementRow[];
  workPaise: number;
  cpRateBp: number;
  cpPaise: number;
  /** True when CP was typed in rather than worked out from the rate. */
  cpOverridden: boolean;
  receivedPaise: number;
  totalDebitPaise: number;
  closingPaise: number;
}

export interface BuildClientStatementInput {
  from: string;
  to: string;
  detail: ClientBillDetail;
  work: readonly ClientWorkItem[];
  receipts: readonly ClientReceiptItem[];
  /** CP charged on earlier saved bills (carried in the opening balance). */
  priorCpPaise: number;
  /** CP rate in basis points: 1000 = 10%. */
  cpRateBp: number;
  /** Fixed CP amount, overriding the rate. */
  cpPaiseOverride?: number | null;
}

export const DEFAULT_CP_RATE_BP = 1000;

const KIND_LABEL: Record<ClientWorkKind, string> = {
  labour: 'Labour',
  material: 'Material',
  equipment: 'Equipment',
};

export function formatCpRate(rateBp: number): string {
  const pct = rateBp / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0$/, '')}%`;
}

export function buildClientStatement(input: BuildClientStatementInput): ClientStatement {
  const { from, to } = input;
  const before = (d: string) => d < from;
  const within = (d: string) => d >= from && d <= to;
  const sum = <T extends { amountPaise: number }>(list: readonly T[]) =>
    list.reduce((s, x) => s + x.amountPaise, 0);

  const openingPaise =
    sum(input.work.filter((w) => before(w.date))) +
    input.priorCpPaise -
    sum(input.receipts.filter((r) => before(r.date)));

  const periodWork = input.work.filter((w) => within(w.date));
  const periodReceipts = input.receipts.filter((r) => within(r.date));
  const workPaise = sum(periodWork);
  const receivedPaise = sum(periodReceipts);
  const cpOverridden = input.cpPaiseOverride !== null && input.cpPaiseOverride !== undefined;
  const cpPaise = cpOverridden
    ? Math.max(0, Math.round(input.cpPaiseOverride!))
    : Math.round((workPaise * input.cpRateBp) / 10_000);

  type Entry = { date: string; order: number; particulars: string; debit: number; credit: number };
  const entries: Entry[] = [];
  if (input.detail === 'day') {
    const byDay = new Map<string, Map<ClientWorkKind, number>>();
    for (const w of periodWork) {
      const day = byDay.get(w.date) ?? new Map<ClientWorkKind, number>();
      day.set(w.kind, (day.get(w.kind) ?? 0) + w.amountPaise);
      byDay.set(w.date, day);
    }
    for (const [date, kinds] of byDay) {
      const parts = (['labour', 'material', 'equipment'] as const)
        .filter((k) => kinds.has(k))
        .map((k) => KIND_LABEL[k]);
      const debit = [...kinds.values()].reduce((s, v) => s + v, 0);
      entries.push({
        date,
        order: 0,
        particulars: `Work done: ${parts.join(', ')}`,
        debit,
        credit: 0,
      });
    }
  } else {
    for (const w of periodWork) {
      entries.push({
        date: w.date,
        order: 0,
        particulars: `${w.projectCode}/${w.siteCode} · ${KIND_LABEL[w.kind]} · ${w.description}`,
        debit: w.amountPaise,
        credit: 0,
      });
    }
  }
  for (const r of periodReceipts) {
    entries.push({
      date: r.date,
      order: 1,
      particulars: `Received${r.projectCode ? ` (${r.projectCode})` : ''} · ${r.description}`,
      debit: 0,
      credit: r.amountPaise,
    });
  }
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);

  let balance = openingPaise;
  const rows: ClientStatementRow[] = [
    {
      date: from,
      particulars: 'Opening balance',
      debitPaise: 0,
      creditPaise: 0,
      balancePaise: balance,
    },
  ];
  for (const e of entries) {
    balance += e.debit - e.credit;
    rows.push({
      date: e.date,
      particulars: e.particulars,
      debitPaise: e.debit,
      creditPaise: e.credit,
      balancePaise: balance,
    });
  }
  if (cpPaise > 0) {
    balance += cpPaise;
    rows.push({
      date: to,
      particulars: cpOverridden
        ? 'CP (contractor profit)'
        : `CP @ ${formatCpRate(input.cpRateBp)} on work done this period`,
      debitPaise: cpPaise,
      creditPaise: 0,
      balancePaise: balance,
    });
  }

  return {
    from,
    to,
    detail: input.detail,
    openingPaise,
    rows,
    workPaise,
    cpRateBp: input.cpRateBp,
    cpPaise,
    cpOverridden,
    receivedPaise,
    totalDebitPaise: workPaise + cpPaise,
    closingPaise: balance,
  };
}

export interface ClientBillRequest {
  partyId: string;
  /** One project, or null for all of the client's projects. */
  projectId: string | null;
  from: string;
  to: string;
  detail: ClientBillDetail;
  cpRateBp: number;
  cpPaiseOverride?: number | null;
}

export function validateClientBillRequest(request: ClientBillRequest): Record<string, string> {
  const errors: Record<string, string> = {};
  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
  if (!request.partyId) errors.partyId = 'Choose the client.';
  if (!isDate(request.from)) errors.from = 'Enter the start date.';
  if (!isDate(request.to)) errors.to = 'Enter the end date.';
  else if (isDate(request.from) && request.to < request.from)
    errors.to = 'The end date is before the start date.';
  if (request.detail !== 'day' && request.detail !== 'item')
    errors.detail = 'Choose day-wise or itemised.';
  if (!Number.isInteger(request.cpRateBp) || request.cpRateBp < 0 || request.cpRateBp > 10_000) {
    errors.cpRateBp = 'Enter a CP rate between 0 and 100%.';
  }
  const o = request.cpPaiseOverride;
  if (o !== null && o !== undefined && (!Number.isSafeInteger(o) || o < 0)) {
    errors.cpPaiseOverride = 'Enter a valid CP amount.';
  }
  return errors;
}

/** Saved client bill (its statement is a snapshot, so the PDF never changes). */
export interface ClientBill {
  /** An edit request on this bill: waiting for the Owner, or approved (unlocked). */
  editStatus?: 'pending' | 'approved' | null;
  id: string;
  number: string;
  partyId: string;
  partyName: string;
  projectId: string | null;
  projectLabel: string | null;
  from: string;
  to: string;
  cpRateBp: number;
  cpPaise: number;
  workPaise: number;
  receivedPaise: number;
  openingPaise: number;
  closingPaise: number;
  createdAt: string;
  statement: ClientStatement;
}
