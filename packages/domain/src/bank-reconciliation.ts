import { normalizeChequeNumber } from './cheque-register';
import type { BankAccount } from './bank-account';
import type { IsoDate } from './financial-year';
import { parseRupees } from './money';
import type { PaymentMode } from './payment';
import { parseSpreadsheet, SpreadsheetError } from './spreadsheet';
import { MAX_LINE_PAISE, type VoucherLineInput, type VoucherType } from './voucher';

export const BANK_STATEMENT_FORMATS = ['generic', 'hdfc', 'icici', 'sbi'] as const;
export type BankStatementFormat = (typeof BANK_STATEMENT_FORMATS)[number];

export const BANK_STATEMENT_FORMAT_LABELS: Record<BankStatementFormat, string> = {
  generic: 'Generic CSV / Excel',
  hdfc: 'HDFC Bank',
  icici: 'ICICI Bank',
  sbi: 'SBI',
};

export const BANK_STATEMENT_FORMAT_HINTS: Record<BankStatementFormat, string> = {
  generic:
    'Columns: Date, Description/Narration, Reference/Cheque No, Withdrawal/Debit, Deposit/Credit, Balance (optional)',
  hdfc: 'HDFC format: Date, Narration, Chq./Ref.No., Withdrawal Amt., Deposit Amt., Closing Balance',
  icici:
    'ICICI format: Transaction Date, Cheque Number, Transaction Remarks, Withdrawal Amount (INR), Deposit Amount (INR), Balance (INR)',
  sbi: 'SBI format: Txn Date, Description, Ref No./Cheque No., Debit, Credit, Balance',
};

export const isBankStatementFormat = (value: unknown): value is BankStatementFormat =>
  typeof value === 'string' && (BANK_STATEMENT_FORMATS as readonly string[]).includes(value);

export const BANK_STATEMENT_LINE_STATUSES = ['unmatched', 'matched', 'adjusted'] as const;
export type BankStatementLineStatus = (typeof BANK_STATEMENT_LINE_STATUSES)[number];

export const BANK_STATEMENT_LINE_STATUS_LABELS: Record<BankStatementLineStatus, string> = {
  unmatched: 'Unmatched',
  matched: 'Matched',
  adjusted: 'Adjusted',
};

export interface ParsedStatementLine {
  lineNo: number;
  txnDate: IsoDate;
  description: string;
  reference: string;
  debitPaise: number;
  creditPaise: number;
  balancePaise: number | null;
}

export interface ParsedBankStatement {
  format: BankStatementFormat;
  fileName: string;
  kind: 'csv' | 'xlsx';
  statementFrom: IsoDate;
  statementTo: IsoDate;
  derivedClosingBalancePaise: number | null;
  lines: ParsedStatementLine[];
}

export interface ParseBankStatementInput {
  format: BankStatementFormat;
  fileName: string;
  csvText?: string;
  fileBytes?: Uint8Array;
  inflateRaw?: (bytes: Uint8Array) => Uint8Array;
}

export class BankStatementParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BankStatementParseError';
  }
}

interface FormatColumnAliases {
  date: readonly string[];
  description: readonly string[];
  reference: readonly string[];
  debit: readonly string[];
  credit: readonly string[];
  balance: readonly string[];
  amount?: readonly string[];
  drCr?: readonly string[];
}

const FORMAT_PRESETS: Record<BankStatementFormat, FormatColumnAliases> = {
  hdfc: {
    date: ['date', 'txn date', 'transaction date', 'value dt', 'value date'],
    description: ['narration', 'description', 'particulars', 'remarks'],
    reference: ['chq ref no', 'chq no', 'cheque no', 'cheque number', 'ref no', 'reference'],
    debit: ['withdrawal amt', 'withdrawal amt inr', 'withdrawal', 'debit', 'debit amt'],
    credit: ['deposit amt', 'deposit amt inr', 'deposit', 'credit', 'credit amt'],
    balance: ['closing balance', 'balance', 'closing bal'],
  },
  icici: {
    date: ['transaction date', 'tran date', 'txn date', 'date', 'value date'],
    description: ['transaction remarks', 'particulars', 'narration', 'description', 'remarks'],
    reference: ['cheque number', 'cheque no', 'chq no', 'reference', 'ref no'],
    debit: ['withdrawal amount inr', 'withdrawal amount', 'withdrawal', 'debit', 'debit amount'],
    credit: ['deposit amount inr', 'deposit amount', 'deposit', 'credit', 'credit amount'],
    balance: ['balance inr', 'balance', 'closing balance'],
  },
  sbi: {
    date: ['txn date', 'transaction date', 'date', 'value date'],
    description: ['description', 'particulars', 'narration', 'details'],
    reference: ['ref no cheque no', 'cheque no', 'cheque number', 'ref no', 'reference', 'chq no'],
    debit: ['debit', 'withdrawal', 'withdrawal amt', 'dr'],
    credit: ['credit', 'deposit', 'deposit amt', 'cr'],
    balance: ['balance', 'closing balance'],
  },
  generic: {
    date: ['date', 'txn date', 'transaction date', 'posting date', 'tran date', 'value date'],
    description: [
      'description',
      'narration',
      'particulars',
      'details',
      'remarks',
      'transaction remarks',
    ],
    reference: [
      'reference',
      'ref',
      'ref no',
      'cheque no',
      'cheque number',
      'chq no',
      'chq ref no',
      'ref no cheque no',
      'utr',
      'instrument no',
    ],
    debit: [
      'withdrawal',
      'withdrawals',
      'withdrawal amt',
      'withdrawal amount',
      'withdrawal amount inr',
      'debit',
      'debit amt',
      'debit amount',
      'dr',
    ],
    credit: [
      'deposit',
      'deposits',
      'deposit amt',
      'deposit amount',
      'deposit amount inr',
      'credit',
      'credit amt',
      'credit amount',
      'cr',
    ],
    balance: ['balance', 'closing balance', 'running balance', 'available balance', 'balance inr'],
    amount: ['amount', 'txn amount', 'transaction amount'],
    drCr: ['dr cr', 'cr dr', 'type', 'txn type'],
  },
};

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findColumnIndex(
  normalizedHeaders: readonly string[],
  aliases: readonly string[],
  excludeIndices: ReadonlySet<number>,
): number {
  for (const alias of aliases) {
    const idx = normalizedHeaders.findIndex(
      (header, index) => !excludeIndices.has(index) && header === alias,
    );
    if (idx !== -1) return idx;
  }
  return -1;
}

interface DetectedColumns {
  headerRowIndex: number;
  dateIdx: number;
  descriptionIdx: number;
  referenceIdx: number;
  debitIdx: number;
  creditIdx: number;
  balanceIdx: number;
  amountIdx: number;
  drCrIdx: number;
}

function detectHeaderRow(
  rows: readonly (readonly string[])[],
  format: BankStatementFormat,
): DetectedColumns | null {
  const preset = FORMAT_PRESETS[format];
  const scanLimit = Math.min(rows.length, 30);

  for (let rowIndex = 0; rowIndex < scanLimit; rowIndex += 1) {
    const row = rows[rowIndex]!;
    if (row.every((cell) => !cell.trim())) continue;

    const normalized = row.map(normalizeHeader);
    const used = new Set<number>();

    const dateIdx = findColumnIndex(normalized, preset.date, used);
    if (dateIdx === -1) continue;
    used.add(dateIdx);

    const descriptionIdx = findColumnIndex(normalized, preset.description, used);
    if (descriptionIdx !== -1) used.add(descriptionIdx);

    const referenceIdx = findColumnIndex(normalized, preset.reference, used);
    if (referenceIdx !== -1) used.add(referenceIdx);

    const debitIdx = findColumnIndex(normalized, preset.debit, used);
    if (debitIdx !== -1) used.add(debitIdx);

    const creditIdx = findColumnIndex(normalized, preset.credit, used);
    if (creditIdx !== -1) used.add(creditIdx);

    const balanceIdx = findColumnIndex(normalized, preset.balance, used);
    if (balanceIdx !== -1) used.add(balanceIdx);

    const amountIdx = preset.amount ? findColumnIndex(normalized, preset.amount, used) : -1;
    if (amountIdx !== -1) used.add(amountIdx);

    const drCrIdx = preset.drCr ? findColumnIndex(normalized, preset.drCr, used) : -1;

    const hasSeparateDebitCredit = debitIdx !== -1 && creditIdx !== -1;
    const hasSingleAmount = amountIdx !== -1 && format === 'generic';
    if (!hasSeparateDebitCredit && !hasSingleAmount) continue;

    return {
      headerRowIndex: rowIndex,
      dateIdx,
      descriptionIdx,
      referenceIdx,
      debitIdx,
      creditIdx,
      balanceIdx,
      amountIdx,
      drCrIdx,
    };
  }

  return null;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function toValidIsoDate(year: number, month: number, day: number): IsoDate | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function expandTwoDigitYear(yearNum: number): number {
  return yearNum >= 70 ? 1900 + yearNum : 2000 + yearNum;
}

/** Parses common bank statement date formats (`YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY`, `DD-MMM-YYYY`). */
export function parseStatementDate(raw: string): IsoDate | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  // YYYY-MM-DD or YYYY/MM/DD (optionally followed by timestamp)
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    return toValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/);
  if (dmyMatch) {
    const rawYear = Number(dmyMatch[3]);
    const year = dmyMatch[3]!.length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    return toValidIsoDate(year, Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // DD MMM YYYY or DD-MMM-YYYY or DD/MMM/YY
  const monthNameMatch = cleaned.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[-\s/](\d{2,4})$/);
  if (monthNameMatch) {
    const month = MONTH_INDEX[monthNameMatch[2]!.toLowerCase()];
    if (!month) return null;
    const rawYear = Number(monthNameMatch[3]);
    const year = monthNameMatch[3]!.length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    return toValidIsoDate(year, month, Number(monthNameMatch[1]));
  }

  return null;
}

/** Parses a bank statement currency cell into integer paise. */
export function parseStatementAmountPaise(
  raw: string,
  options?: { allowSigned?: boolean },
): number | null {
  let text = raw.trim();
  if (!text || text === '-' || text === '—' || text.toLowerCase() === 'nil') {
    return options?.allowSigned ? null : 0;
  }

  let sign = 1;
  if (/^\(.*\)$/.test(text)) {
    sign = -1;
    text = text.slice(1, -1).trim();
  }
  const drCrSuffix = text.match(/\s+(dr|cr)\.?$/i);
  if (drCrSuffix) {
    if (drCrSuffix[1]!.toLowerCase() === 'dr') sign = -1;
    text = text.slice(0, drCrSuffix.index).trim();
  }

  text = text
    .replaceAll('₹', '')
    .replace(/\b(?:INR|RS\.?)\b/gi, '')
    .replaceAll(',', '')
    .trim();

  if (!text || text === '-') {
    return options?.allowSigned ? null : 0;
  }

  try {
    const parsed = parseRupees(text) * sign;
    if (!Number.isSafeInteger(parsed) || Math.abs(parsed) > MAX_LINE_PAISE) return null;
    if (!options?.allowSigned && parsed < 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Parses a CSV or Excel (`.xlsx`) bank statement file according to the chosen bank format preset.
 */
export function parseBankStatement(input: ParseBankStatementInput): ParsedBankStatement {
  if (!isBankStatementFormat(input.format)) {
    throw new BankStatementParseError('Choose a supported bank statement format.');
  }

  let sheetKind: 'csv' | 'xlsx';
  let rows: string[][];
  try {
    const parsed = parseSpreadsheet({
      fileName: input.fileName,
      text: input.csvText,
      bytes: input.fileBytes,
      inflateRaw: input.inflateRaw,
    });
    sheetKind = parsed.kind;
    rows = parsed.rows;
  } catch (error) {
    if (error instanceof SpreadsheetError) {
      throw new BankStatementParseError(error.message);
    }
    throw error;
  }

  if (rows.length === 0) {
    throw new BankStatementParseError('The uploaded statement file is empty.');
  }

  const detected = detectHeaderRow(rows, input.format);
  if (!detected) {
    throw new BankStatementParseError(
      `Could not match ${BANK_STATEMENT_FORMAT_LABELS[input.format]} columns. ${BANK_STATEMENT_FORMAT_HINTS[input.format]}.`,
    );
  }

  const lines: ParsedStatementLine[] = [];
  for (let rowIndex = detected.headerRowIndex + 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]!;
    if (row.every((cell) => !cell.trim())) continue;

    const rawDate = row[detected.dateIdx] ?? '';
    const description =
      detected.descriptionIdx !== -1 ? (row[detected.descriptionIdx] ?? '').trim() : '';
    const reference = detected.referenceIdx !== -1 ? (row[detected.referenceIdx] ?? '').trim() : '';

    let debitPaise = 0;
    let creditPaise = 0;

    if (detected.debitIdx !== -1 && detected.creditIdx !== -1) {
      const rawDebit = row[detected.debitIdx] ?? '';
      const rawCredit = row[detected.creditIdx] ?? '';
      const parsedDate = parseStatementDate(rawDate);

      // Skip trailing summary/opening-balance footer rows that have no transaction date and no amounts.
      if (!parsedDate && !rawDebit.trim() && !rawCredit.trim()) {
        continue;
      }

      if (!parsedDate) {
        throw new BankStatementParseError(
          `Row ${rowIndex + 1}: "${rawDate || '(blank)'}" is not a valid transaction date.`,
        );
      }

      const d = parseStatementAmountPaise(rawDebit);
      const c = parseStatementAmountPaise(rawCredit);
      if (d === null) {
        throw new BankStatementParseError(
          `Row ${rowIndex + 1}: "${rawDebit}" is not a valid withdrawal/debit amount.`,
        );
      }
      if (c === null) {
        throw new BankStatementParseError(
          `Row ${rowIndex + 1}: "${rawCredit}" is not a valid deposit/credit amount.`,
        );
      }
      debitPaise = d;
      creditPaise = c;
    } else {
      const rawAmount = row[detected.amountIdx] ?? '';
      const parsedDate = parseStatementDate(rawDate);
      if (!parsedDate && !rawAmount.trim()) continue;
      if (!parsedDate) {
        throw new BankStatementParseError(
          `Row ${rowIndex + 1}: "${rawDate || '(blank)'}" is not a valid transaction date.`,
        );
      }
      const signed = parseStatementAmountPaise(rawAmount, { allowSigned: true });
      if (signed === null) {
        throw new BankStatementParseError(
          `Row ${rowIndex + 1}: "${rawAmount}" is not a valid transaction amount.`,
        );
      }
      const drCrRaw =
        detected.drCrIdx !== -1 ? (row[detected.drCrIdx] ?? '').trim().toLowerCase() : '';
      if (drCrRaw) {
        if (['dr', 'debit', 'withdrawal', 'w', 'out'].includes(drCrRaw)) {
          debitPaise = Math.abs(signed);
        } else if (['cr', 'credit', 'deposit', 'd', 'in'].includes(drCrRaw)) {
          creditPaise = Math.abs(signed);
        } else {
          throw new BankStatementParseError(
            `Row ${rowIndex + 1}: unrecognized Dr/Cr indicator "${row[detected.drCrIdx]}".`,
          );
        }
      } else if (signed < 0) {
        debitPaise = Math.abs(signed);
      } else {
        creditPaise = signed;
      }
    }

    const txnDate = parseStatementDate(rawDate)!;
    if (debitPaise > 0 && creditPaise > 0) {
      throw new BankStatementParseError(
        `Row ${rowIndex + 1}: a statement line cannot have both a withdrawal and a deposit.`,
      );
    }
    if (debitPaise === 0 && creditPaise === 0) {
      throw new BankStatementParseError(
        `Row ${rowIndex + 1}: enter a withdrawal or deposit amount greater than zero.`,
      );
    }

    let balancePaise: number | null = null;
    if (detected.balanceIdx !== -1) {
      const rawBalance = row[detected.balanceIdx] ?? '';
      if (rawBalance.trim()) {
        const parsedBalance = parseStatementAmountPaise(rawBalance, { allowSigned: true });
        if (parsedBalance === null) {
          throw new BankStatementParseError(
            `Row ${rowIndex + 1}: "${rawBalance}" is not a valid balance amount.`,
          );
        }
        balancePaise = parsedBalance;
      }
    }

    lines.push({
      lineNo: lines.length + 1,
      txnDate,
      description,
      reference,
      debitPaise,
      creditPaise,
      balancePaise,
    });
  }

  if (lines.length === 0) {
    throw new BankStatementParseError('The statement file contains no transaction lines.');
  }

  let statementFrom = lines[0]!.txnDate;
  let statementTo = lines[0]!.txnDate;
  for (const line of lines) {
    if (line.txnDate < statementFrom) statementFrom = line.txnDate;
    if (line.txnDate > statementTo) statementTo = line.txnDate;
  }

  // Reverse-chronological statements list the closing balance on the first line; chronological on the last.
  const firstDate = lines[0]!.txnDate;
  const lastDate = lines[lines.length - 1]!.txnDate;
  const derivedClosingBalancePaise =
    firstDate > lastDate ? lines[0]!.balancePaise : lines[lines.length - 1]!.balancePaise;

  return {
    format: input.format,
    fileName: input.fileName.trim() || 'statement',
    kind: sheetKind,
    statementFrom,
    statementTo,
    derivedClosingBalancePaise,
    lines,
  };
}

export interface ReconciliationBookLine {
  voucherLineId: string;
  voucherId: string;
  voucherNumber: string | null;
  voucherType: VoucherType;
  voucherDate: IsoDate;
  transactionKind: string;
  partyName: string;
  mode: PaymentMode | null;
  reference: string;
  bankReference: string;
  chequeDate: IsoDate | null;
  narration: string;
  debitPaise: number;
  creditPaise: number;
}

export type MatchConfidence = 'high' | 'medium';

export interface BankMatchSuggestion {
  voucherLineId: string;
  voucherId: string;
  voucherNumber: string | null;
  voucherType: VoucherType;
  voucherDate: IsoDate;
  transactionKind: string;
  partyName: string;
  mode: PaymentMode | null;
  reference: string;
  bankReference: string;
  narration: string;
  amountPaise: number;
  confidence: MatchConfidence;
  score: number;
  reason: string;
}

export interface StatementLineMatchTarget {
  id: string;
  txnDate: IsoDate;
  description: string;
  reference: string;
  debitPaise: number;
  creditPaise: number;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'paid',
  'payment',
  'receipt',
  'received',
  'bank',
  'cheque',
  'chq',
  'neft',
  'rtgs',
  'imps',
  'upi',
  'pvt',
  'ltd',
  'llp',
  'india',
]);

function daysBetween(a: IsoDate, b: IsoDate): number {
  const msA = Date.parse(`${a}T00:00:00Z`);
  const msB = Date.parse(`${b}T00:00:00Z`);
  return Math.round(Math.abs(msA - msB) / 86_400_000);
}

function alphaNumKey(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function extractTrailingDigits(value: string): string {
  const digits = value.replace(/[^0-9]/g, '').replace(/^0+/, '');
  return digits.length >= 4 ? digits : '';
}

function tokenizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function evaluateReferenceMatch(
  stmt: StatementLineMatchTarget,
  book: ReconciliationBookLine,
): { score: number; reason: string | null; strong: boolean } {
  const stmtRef = normalizeChequeNumber(stmt.reference);
  const bookRefs = [book.reference, book.bankReference].map(normalizeChequeNumber).filter(Boolean);

  if (stmtRef && bookRefs.some((ref) => ref === stmtRef)) {
    return { score: 60, reason: `Exact reference match (${stmtRef})`, strong: true };
  }

  const stmtAlpha = alphaNumKey(stmt.reference);
  const bookAlphas = bookRefs.map(alphaNumKey).filter((val) => val.length >= 4);
  if (stmtAlpha.length >= 4 && bookAlphas.some((val) => val === stmtAlpha)) {
    return { score: 55, reason: `Reference match (${stmt.reference.trim()})`, strong: true };
  }

  const stmtDigits = extractTrailingDigits(stmt.reference);
  const bookDigits = bookRefs.map(extractTrailingDigits).filter(Boolean);
  if (stmtDigits && bookDigits.some((d) => d === stmtDigits)) {
    return { score: 50, reason: `Cheque / ref digits match (${stmtDigits})`, strong: true };
  }

  const stmtText = `${stmt.reference} ${stmt.description}`.toUpperCase();
  const stmtTextAlpha = alphaNumKey(stmtText);
  for (const ref of bookRefs) {
    const refAlpha = alphaNumKey(ref);
    if (
      ref.length >= 4 &&
      (stmtText.includes(ref) || (refAlpha.length >= 4 && stmtTextAlpha.includes(refAlpha)))
    ) {
      return { score: 45, reason: `Reference ${ref} found in statement text`, strong: true };
    }
    const refDigits = extractTrailingDigits(ref);
    if (refDigits && stmtText.includes(refDigits)) {
      return {
        score: 42,
        reason: `Reference digits ${refDigits} found in statement text`,
        strong: true,
      };
    }
  }

  if (stmtRef.length >= 4) {
    const bookText = `${book.reference} ${book.bankReference} ${book.narration}`.toUpperCase();
    if (
      bookText.includes(stmtRef) ||
      (stmtAlpha.length >= 4 && alphaNumKey(bookText).includes(stmtAlpha))
    ) {
      return { score: 40, reason: `Statement reference ${stmtRef} found in voucher`, strong: true };
    }
  }

  return { score: 0, reason: null, strong: false };
}

/**
 * Ranks unlinked posted book lines on the bank ledger that match an unmatched statement line's
 * opposite accounting side and exact amount.
 * - Statement withdrawal (`debitPaise > 0`) matches book asset ledger credit (`creditPaise === debitPaise`).
 * - Statement deposit (`creditPaise > 0`) matches book asset ledger debit (`debitPaise === creditPaise`).
 */
export function suggestBankMatches(
  statementLine: StatementLineMatchTarget,
  bookLines: readonly ReconciliationBookLine[],
  alreadyMatchedVoucherLineIds: ReadonlySet<string>,
  limit = 5,
): BankMatchSuggestion[] {
  const isWithdrawal = statementLine.debitPaise > 0;
  const targetAmount = isWithdrawal ? statementLine.debitPaise : statementLine.creditPaise;
  if (targetAmount <= 0) return [];

  const stmtWords = new Set(
    tokenizeWords(`${statementLine.description} ${statementLine.reference}`),
  );
  const suggestions: Array<{ suggestion: BankMatchSuggestion; dateDiff: number }> = [];

  for (const book of bookLines) {
    if (alreadyMatchedVoucherLineIds.has(book.voucherLineId)) continue;

    const amountMatches = isWithdrawal
      ? book.creditPaise === targetAmount && book.debitPaise === 0
      : book.debitPaise === targetAmount && book.creditPaise === 0;
    if (!amountMatches) continue;

    const reasons: string[] = ['Exact amount'];
    let score = 20;

    const refMatch = evaluateReferenceMatch(statementLine, book);
    if (refMatch.score > 0 && refMatch.reason) {
      score += refMatch.score;
      reasons.push(refMatch.reason);
    }

    const voucherDiff = daysBetween(statementLine.txnDate, book.voucherDate);
    const chequeDiff = book.chequeDate
      ? daysBetween(statementLine.txnDate, book.chequeDate)
      : voucherDiff;
    const dateDiff = Math.min(voucherDiff, chequeDiff);

    if (dateDiff === 0) {
      score += 25;
      reasons.push('Same date');
    } else if (dateDiff <= 3) {
      score += 18;
      reasons.push(`Within ${dateDiff} day${dateDiff === 1 ? '' : 's'}`);
    } else if (dateDiff <= 10) {
      score += 10;
      reasons.push(`Within ${dateDiff} days`);
    } else if (dateDiff <= 30) {
      score += 3;
    }

    const bookWords = tokenizeWords(
      `${book.partyName} ${book.narration} ${book.voucherNumber ?? ''}`,
    );
    const overlapCount = bookWords.filter((word) => stmtWords.has(word)).length;
    if (overlapCount >= 2) {
      score += 15;
      reasons.push('Party / narration match');
    } else if (overlapCount === 1) {
      score += 8;
      reasons.push('Description keyword match');
    }

    const confidence: MatchConfidence =
      refMatch.strong || (dateDiff <= 3 && overlapCount >= 1) ? 'high' : 'medium';

    suggestions.push({
      suggestion: {
        voucherLineId: book.voucherLineId,
        voucherId: book.voucherId,
        voucherNumber: book.voucherNumber,
        voucherType: book.voucherType,
        voucherDate: book.voucherDate,
        transactionKind: book.transactionKind,
        partyName: book.partyName,
        mode: book.mode,
        reference: book.reference,
        bankReference: book.bankReference,
        narration: book.narration,
        amountPaise: targetAmount,
        confidence,
        score,
        reason: reasons.join(' · '),
      },
      dateDiff,
    });
  }

  suggestions.sort(
    (a, b) =>
      b.suggestion.score - a.suggestion.score ||
      a.dateDiff - b.dateDiff ||
      b.suggestion.voucherDate.localeCompare(a.suggestion.voucherDate) ||
      (b.suggestion.voucherNumber ?? '').localeCompare(a.suggestion.voucherNumber ?? ''),
  );

  return suggestions.slice(0, limit).map((entry) => entry.suggestion);
}

export interface BankStatementImportSummary {
  id: string;
  bankAccountId: string;
  format: BankStatementFormat;
  fileName: string;
  statementFrom: IsoDate;
  statementTo: IsoDate;
  closingBalancePaise: number | null;
  lineCount: number;
  matchedCount: number;
  unmatchedCount: number;
  adjustedCount: number;
  importedAt: string;
}

export interface BankStatementLineView {
  id: string;
  importId: string;
  lineNo: number;
  txnDate: IsoDate;
  description: string;
  reference: string;
  debitPaise: number;
  creditPaise: number;
  balancePaise: number | null;
  status: BankStatementLineStatus;
  matchedVoucherId: string | null;
  matchedVoucherNumber: string | null;
  matchedVoucherDate: IsoDate | null;
  matchedVoucherNarration: string | null;
  matchedVoucherLineId: string | null;
  adjustmentVoucherId: string | null;
  adjustmentVoucherNumber: string | null;
  matchedAt: string | null;
  notes: string;
  suggestions: BankMatchSuggestion[];
}

export interface BankReconciliationReport {
  bookBalancePaise: number;
  statementClosingBalancePaise: number | null;
  totalStatementWithdrawalsPaise: number;
  totalStatementDepositsPaise: number;
  matchedCount: number;
  matchedWithdrawalsPaise: number;
  matchedDepositsPaise: number;
  unmatchedCount: number;
  unmatchedWithdrawalsPaise: number;
  unmatchedDepositsPaise: number;
  adjustedCount: number;
  adjustedWithdrawalsPaise: number;
  adjustedDepositsPaise: number;
  unreconciledBookCount: number;
  unpresentedPaymentsPaise: number;
  uncreditedDepositsPaise: number;
  reconciledBookBalancePaise: number;
  differencePaise: number | null;
  isReconciled: boolean;
}

export interface BankReconciliationView {
  account: BankAccount;
  imports: BankStatementImportSummary[];
  activeImport: BankStatementImportSummary | null;
  lines: BankStatementLineView[];
  unreconciledBookLines: ReconciliationBookLine[];
  report: BankReconciliationReport;
}

export interface ImportBankStatementRequest {
  format: BankStatementFormat;
  fileName: string;
  csvText?: string;
  fileBase64?: string;
  closingBalancePaise?: number | null;
}

export interface MatchStatementLineRequest {
  voucherLineId: string;
  notes?: string;
}

export interface AdjustStatementLineRequest {
  contraLedgerId: string;
  entryDate?: IsoDate;
  narration?: string;
}

/**
 * Builds the bank reconciliation summary bridging the ledger book balance and the imported
 * statement closing balance via unpresented payments and uncredited deposits.
 */
export function buildBankReconciliationReport(params: {
  bookBalancePaise: number;
  statementClosingBalancePaise: number | null;
  statementLines: readonly Pick<BankStatementLineView, 'status' | 'debitPaise' | 'creditPaise'>[];
  unreconciledBookLines: readonly Pick<ReconciliationBookLine, 'debitPaise' | 'creditPaise'>[];
}): BankReconciliationReport {
  let totalStatementWithdrawalsPaise = 0;
  let totalStatementDepositsPaise = 0;
  let matchedCount = 0;
  let matchedWithdrawalsPaise = 0;
  let matchedDepositsPaise = 0;
  let unmatchedCount = 0;
  let unmatchedWithdrawalsPaise = 0;
  let unmatchedDepositsPaise = 0;
  let adjustedCount = 0;
  let adjustedWithdrawalsPaise = 0;
  let adjustedDepositsPaise = 0;

  for (const line of params.statementLines) {
    totalStatementWithdrawalsPaise += line.debitPaise;
    totalStatementDepositsPaise += line.creditPaise;

    if (line.status === 'matched') {
      matchedCount += 1;
      matchedWithdrawalsPaise += line.debitPaise;
      matchedDepositsPaise += line.creditPaise;
    } else if (line.status === 'adjusted') {
      adjustedCount += 1;
      adjustedWithdrawalsPaise += line.debitPaise;
      adjustedDepositsPaise += line.creditPaise;
    } else {
      unmatchedCount += 1;
      unmatchedWithdrawalsPaise += line.debitPaise;
      unmatchedDepositsPaise += line.creditPaise;
    }
  }

  let unpresentedPaymentsPaise = 0;
  let uncreditedDepositsPaise = 0;
  for (const bookLine of params.unreconciledBookLines) {
    unpresentedPaymentsPaise += bookLine.creditPaise;
    uncreditedDepositsPaise += bookLine.debitPaise;
  }

  const reconciledBookBalancePaise =
    params.bookBalancePaise + unpresentedPaymentsPaise - uncreditedDepositsPaise;
  const differencePaise =
    params.statementClosingBalancePaise !== null
      ? reconciledBookBalancePaise - params.statementClosingBalancePaise
      : null;

  const isReconciled =
    params.statementLines.length > 0 &&
    unmatchedCount === 0 &&
    (differencePaise === null || differencePaise === 0);

  return {
    bookBalancePaise: params.bookBalancePaise,
    statementClosingBalancePaise: params.statementClosingBalancePaise,
    totalStatementWithdrawalsPaise,
    totalStatementDepositsPaise,
    matchedCount,
    matchedWithdrawalsPaise,
    matchedDepositsPaise,
    unmatchedCount,
    unmatchedWithdrawalsPaise,
    unmatchedDepositsPaise,
    adjustedCount,
    adjustedWithdrawalsPaise,
    adjustedDepositsPaise,
    unreconciledBookCount: params.unreconciledBookLines.length,
    unpresentedPaymentsPaise,
    uncreditedDepositsPaise,
    reconciledBookBalancePaise,
    differencePaise,
    isReconciled,
  };
}

/**
 * Produces balanced double-entry lines for a bank statement adjustment voucher:
 * - Statement withdrawal (`debitPaise > 0`): Dr `contraLedgerId`, Cr `bankLedgerId` (lineNo 2)
 * - Statement deposit (`creditPaise > 0`): Dr `bankLedgerId` (lineNo 1), Cr `contraLedgerId`
 */
export function buildBankAdjustmentLines(params: {
  bankLedgerId: string;
  contraLedgerId: string;
  debitPaise: number;
  creditPaise: number;
}): { lines: VoucherLineInput[]; bankLineNo: number } {
  if (params.debitPaise > 0) {
    return {
      lines: [
        {
          ledgerId: params.contraLedgerId,
          debitPaise: params.debitPaise,
          creditPaise: 0,
          dimensions: {},
          partyId: null,
        },
        {
          ledgerId: params.bankLedgerId,
          debitPaise: 0,
          creditPaise: params.debitPaise,
          dimensions: {},
          partyId: null,
        },
      ],
      bankLineNo: 2,
    };
  }
  return {
    lines: [
      {
        ledgerId: params.bankLedgerId,
        debitPaise: params.creditPaise,
        creditPaise: 0,
        dimensions: {},
        partyId: null,
      },
      {
        ledgerId: params.contraLedgerId,
        debitPaise: 0,
        creditPaise: params.creditPaise,
        dimensions: {},
        partyId: null,
      },
    ],
    bankLineNo: 1,
  };
}
