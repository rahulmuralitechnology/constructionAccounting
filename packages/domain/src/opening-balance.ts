import type { AccountingPeriod, FinancialYear } from './financial-year';
import type { LedgerNature } from './ledger';
import { MAX_LINE_PAISE, voucherTotals } from './voucher';

export interface OpeningBalanceLineInput {
  ledgerId: string;
  /** Optional: the project the balance belongs to, e.g. retention held on one site. */
  projectId: string | null;
  debitPaise: number;
  creditPaise: number;
}

export interface OpeningBalanceLine extends OpeningBalanceLineInput {
  ledgerName: string;
  projectCode: string | null;
}

/** Opening balances are entered once, as at the start of the company's first financial year. */
export interface OpeningBalances {
  year: FinancialYear | null;
  lines: OpeningBalanceLine[];
}

export const MAX_OPENING_LINES = 2000;

export function validateOpeningBalances(lines: OpeningBalanceLineInput[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (lines.length > MAX_OPENING_LINES) {
    errors.lines = `Use at most ${MAX_OPENING_LINES} rows.`;
  }
  const seen = new Map<string, number>();
  lines.forEach((line, index) => {
    if (!line.ledgerId) {
      errors[`lines.${index}.ledgerId`] = 'Choose a ledger.';
    } else {
      const key = `${line.ledgerId}|${line.projectId ?? ''}`;
      const first = seen.get(key);
      if (first === undefined) seen.set(key, index);
      else {
        errors[`lines.${index}.ledgerId`] =
          `This ledger and project are already on row ${first + 1}.`;
      }
    }
    const amounts = [line.debitPaise, line.creditPaise];
    if (
      amounts.some(
        (amount) => !Number.isSafeInteger(amount) || amount < 0 || amount > MAX_LINE_PAISE,
      )
    ) {
      errors[`lines.${index}.amount`] = 'Enter a valid amount.';
    } else if (line.debitPaise > 0 === line.creditPaise > 0) {
      errors[`lines.${index}.amount`] = 'Enter either a debit or a credit.';
    }
  });
  return errors;
}

/** Null when the set balances, otherwise the message to show. */
export function openingMismatch(
  lines: Pick<OpeningBalanceLineInput, 'debitPaise' | 'creditPaise'>[],
  format: (paise: number) => string,
): string | null {
  const totals = voucherTotals(lines);
  if (totals.debit === totals.credit) return null;
  return `Opening debits (${format(totals.debit)}) and credits (${format(totals.credit)}) must be equal. The difference is ${format(totals.difference)}.`;
}

export const OPENING_TEMPLATE_HEADER = ['Ledger', 'Project code', 'Debit', 'Credit'] as const;

const csvCell = (value: string) =>
  /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** A CSV with the expected header and one row per ledger name, for filling in a spreadsheet. */
export function openingTemplateCsv(ledgerNames: string[]): string {
  const rows = [[...OPENING_TEMPLATE_HEADER], ...ledgerNames.map((name) => [name, '', '', ''])];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Minimal RFC 4180 reader: quoted cells, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export interface OpeningImportRow {
  /** Spreadsheet row number, counting the header as row 1. */
  rowNo: number;
  ledger: string;
  projectCode: string;
  debit: string;
  credit: string;
}

/** Reads a filled-in template; rows with nothing in them are skipped. */
export function readOpeningCsv(text: string): { rows: OpeningImportRow[]; error: string | null } {
  const [header, ...body] = parseCsv(text);
  const expected = OPENING_TEMPLATE_HEADER.join(',');
  if (
    !header ||
    header
      .map((cell) => cell.trim())
      .join(',')
      .toLowerCase() !== expected.toLowerCase()
  ) {
    return { rows: [], error: `The first row must be the template header: ${expected}.` };
  }
  const rows = body
    .map((cells, index) => ({
      rowNo: index + 2,
      ledger: (cells[0] ?? '').trim(),
      projectCode: (cells[1] ?? '').trim(),
      debit: (cells[2] ?? '').trim(),
      credit: (cells[3] ?? '').trim(),
    }))
    .filter((row) => row.debit || row.credit);
  return { rows, error: rows.length === 0 ? 'The file has no rows with an amount.' : null };
}

export interface TrialBalanceRow {
  ledgerId: string;
  ledgerName: string;
  groupName: string;
  nature: LedgerNature;
  /** Signed: debit balances are positive, credit balances negative. */
  openingPaise: number;
  debitPaise: number;
  creditPaise: number;
  closingPaise: number;
}

export interface TrialBalance {
  year: FinancialYear;
  /** The month reported, or null for the whole year. */
  period: AccountingPeriod | null;
  from: string;
  to: string;
  rows: TrialBalanceRow[];
}

export function trialBalanceTotals(rows: TrialBalanceRow[]) {
  const sum = (pick: (row: TrialBalanceRow) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    openingDebit: sum((row) => Math.max(row.openingPaise, 0)),
    openingCredit: sum((row) => Math.max(-row.openingPaise, 0)),
    debit: sum((row) => row.debitPaise),
    credit: sum((row) => row.creditPaise),
    closingDebit: sum((row) => Math.max(row.closingPaise, 0)),
    closingCredit: sum((row) => Math.max(-row.closingPaise, 0)),
  };
}
