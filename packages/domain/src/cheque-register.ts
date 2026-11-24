import { formatIsoDate, type IsoDate } from './financial-year';

export const CHEQUE_DIRECTIONS = ['issued', 'received'] as const;
export type ChequeDirection = (typeof CHEQUE_DIRECTIONS)[number];

export const CHEQUE_DIRECTION_LABELS: Record<ChequeDirection, string> = {
  issued: 'Issued',
  received: 'Received',
};

export const isChequeDirection = (value: unknown): value is ChequeDirection =>
  typeof value === 'string' && (CHEQUE_DIRECTIONS as readonly string[]).includes(value);

export const CHEQUE_SOURCE_TYPES = [
  'supplier_payment',
  'customer_receipt',
  'account_transfer',
  'employee_advance',
  'advance_return',
  'reimbursement_payment',
  'expense_claim',
  'petty_cash',
] as const;

export type ChequeSourceType = (typeof CHEQUE_SOURCE_TYPES)[number];

export const CHEQUE_SOURCE_LABELS: Record<ChequeSourceType, string> = {
  supplier_payment: 'Supplier payment',
  customer_receipt: 'Customer receipt',
  account_transfer: 'Account transfer',
  employee_advance: 'Employee advance',
  advance_return: 'Advance return',
  reimbursement_payment: 'Reimbursement',
  expense_claim: 'Expense claim',
  petty_cash: 'Petty cash',
};

export interface ChequeEntryInput {
  id: string;
  sourceType: ChequeSourceType;
  direction: ChequeDirection;
  chequeNumber: string;
  paymentDate: IsoDate;
  chequeDate: IsoDate | null;
  bankReference: string;
  ledgerId: string;
  ledgerName: string;
  accountId: string | null;
  accountName: string | null;
  partyId: string | null;
  partyName: string;
  documentNumber: string;
  documentId: string;
  documentPath: string;
  voucherId: string | null;
  voucherNumber: string | null;
  amountPaise: number;
  attachmentCount: number;
  narration: string;
}

export interface ChequeDuplicateMatch {
  id: string;
  sourceType: ChequeSourceType;
  direction: ChequeDirection;
  chequeNumber: string;
  normalizedChequeNumber: string;
  paymentDate: IsoDate;
  chequeDate: IsoDate | null;
  ledgerId: string;
  ledgerName: string;
  accountName: string | null;
  partyId: string | null;
  partyName: string;
  documentNumber: string;
  documentId: string;
  documentPath: string;
  voucherNumber: string | null;
  amountPaise: number;
}

export interface ChequeCheckResponse {
  duplicate: boolean;
  normalizedChequeNumber: string;
  matches: ChequeDuplicateMatch[];
}

export interface ChequeRegisterRow extends ChequeEntryInput {
  normalizedChequeNumber: string;
  isDuplicate: boolean;
  duplicateCount: number;
}

export interface ChequeRegisterSummary {
  totalCount: number;
  issuedCount: number;
  issuedPaise: number;
  receivedCount: number;
  receivedPaise: number;
  duplicateCount: number;
}

export interface ChequeRegisterFilter {
  direction?: ChequeDirection | 'all' | null;
  accountId?: string | null;
  ledgerId?: string | null;
  fromDate?: IsoDate | null;
  toDate?: IsoDate | null;
  search?: string | null;
  duplicatesOnly?: boolean;
}

export interface ChequeRegisterResponse {
  rows: ChequeRegisterRow[];
  summary: ChequeRegisterSummary;
}

/** Normalizes cheque numbers for duplicate detection and register matching. */
export function normalizeChequeNumber(chequeNumber: string): string {
  return chequeNumber.trim().toUpperCase();
}

function duplicateGroupKey(entry: {
  direction: ChequeDirection;
  ledgerId: string;
  normalizedChequeNumber: string;
}): string {
  return `${entry.direction}:${entry.ledgerId}:${entry.normalizedChequeNumber}`;
}

/**
 * Finds existing cheques on the same bank/cash ledger and direction with the same normalized
 * cheque number. Issued cheques are scoped per issuing ledger; received cheques are scoped per
 * deposit ledger.
 */
export function findDuplicateCheques(
  target: {
    chequeNumber: string;
    ledgerId: string;
    direction: ChequeDirection;
    excludeId?: string;
  },
  entries: readonly ChequeEntryInput[],
): ChequeDuplicateMatch[] {
  const normalized = normalizeChequeNumber(target.chequeNumber);
  if (!normalized || !target.ledgerId) return [];

  return entries
    .filter(
      (entry) =>
        entry.id !== target.excludeId &&
        entry.direction === target.direction &&
        entry.ledgerId === target.ledgerId &&
        normalizeChequeNumber(entry.chequeNumber) === normalized,
    )
    .sort(
      (a, b) =>
        b.paymentDate.localeCompare(a.paymentDate) ||
        a.documentNumber.localeCompare(b.documentNumber),
    )
    .map((entry) => ({
      id: entry.id,
      sourceType: entry.sourceType,
      direction: entry.direction,
      chequeNumber: entry.chequeNumber.trim(),
      normalizedChequeNumber: normalized,
      paymentDate: entry.paymentDate,
      chequeDate: entry.chequeDate,
      ledgerId: entry.ledgerId,
      ledgerName: entry.ledgerName,
      accountName: entry.accountName,
      partyId: entry.partyId,
      partyName: entry.partyName,
      documentNumber: entry.documentNumber,
      documentId: entry.documentId,
      documentPath: entry.documentPath,
      voucherNumber: entry.voucherNumber,
      amountPaise: entry.amountPaise,
    }));
}

export function formatDuplicateChequeWarning(
  chequeNumber: string,
  matches: readonly ChequeDuplicateMatch[],
): string {
  const normalized = normalizeChequeNumber(chequeNumber);
  if (matches.length === 0) return '';
  const summary = matches
    .slice(0, 3)
    .map(
      (match) =>
        `${match.documentNumber}${match.partyName ? ` (${match.partyName})` : ''} on ${formatIsoDate(match.paymentDate)}`,
    )
    .join('; ');
  const extra = matches.length > 3 ? ` and ${matches.length - 3} more` : '';
  return `Duplicate cheque number ${normalized}: already recorded on ${summary}${extra}.`;
}

/**
 * Computes duplicate flags across all company cheque records first, then applies UI/API filters
 * and builds summary totals.
 */
export function buildChequeRegister(
  entries: readonly ChequeEntryInput[],
  filter?: ChequeRegisterFilter,
): ChequeRegisterResponse {
  const groupCounts = new Map<string, number>();
  const normalizedEntries = entries.map((entry) => {
    const normalizedChequeNumber = normalizeChequeNumber(entry.chequeNumber);
    const key = duplicateGroupKey({
      direction: entry.direction,
      ledgerId: entry.ledgerId,
      normalizedChequeNumber,
    });
    if (normalizedChequeNumber) {
      groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
    }
    return {
      entry: {
        ...entry,
        chequeNumber: entry.chequeNumber.trim(),
      },
      normalizedChequeNumber,
      key,
    };
  });

  const search = filter?.search?.trim().toLowerCase() ?? '';
  const direction = filter?.direction && filter.direction !== 'all' ? filter.direction : null;
  const accountId = filter?.accountId?.trim() || null;
  const ledgerId = filter?.ledgerId?.trim() || null;
  const fromDate = filter?.fromDate?.trim() || null;
  const toDate = filter?.toDate?.trim() || null;
  const duplicatesOnly = Boolean(filter?.duplicatesOnly);

  const rows: ChequeRegisterRow[] = [];
  for (const item of normalizedEntries) {
    const { entry, normalizedChequeNumber, key } = item;
    const duplicateCount = normalizedChequeNumber ? (groupCounts.get(key) ?? 1) : 1;
    const isDuplicate = duplicateCount > 1;

    if (direction && entry.direction !== direction) continue;
    if (accountId && entry.accountId !== accountId && entry.ledgerId !== accountId) continue;
    if (ledgerId && entry.ledgerId !== ledgerId) continue;
    if (fromDate && entry.paymentDate < fromDate) continue;
    if (toDate && entry.paymentDate > toDate) continue;
    if (duplicatesOnly && !isDuplicate) continue;

    if (search) {
      const haystack = [
        entry.chequeNumber,
        entry.bankReference,
        entry.partyName,
        entry.documentNumber,
        entry.voucherNumber ?? '',
        entry.ledgerName,
        entry.accountName ?? '',
        entry.narration,
        CHEQUE_SOURCE_LABELS[entry.sourceType],
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) continue;
    }

    rows.push({
      ...entry,
      normalizedChequeNumber,
      isDuplicate,
      duplicateCount,
    });
  }

  rows.sort(
    (a, b) =>
      b.paymentDate.localeCompare(a.paymentDate) ||
      a.normalizedChequeNumber.localeCompare(b.normalizedChequeNumber) ||
      b.documentNumber.localeCompare(a.documentNumber),
  );

  let issuedCount = 0;
  let issuedPaise = 0;
  let receivedCount = 0;
  let receivedPaise = 0;
  let duplicateCount = 0;

  for (const row of rows) {
    if (row.direction === 'issued') {
      issuedCount += 1;
      issuedPaise += row.amountPaise;
    } else {
      receivedCount += 1;
      receivedPaise += row.amountPaise;
    }
    if (row.isDuplicate) duplicateCount += 1;
  }

  return {
    rows,
    summary: {
      totalCount: rows.length,
      issuedCount,
      issuedPaise,
      receivedCount,
      receivedPaise,
      duplicateCount,
    },
  };
}
