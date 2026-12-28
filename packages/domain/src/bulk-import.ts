import { isTdsSection } from './bill';
import { DIMENSIONS, isDimensionKey, type DimensionKey } from './dimension';
import type { YearStatus } from './financial-year';
import { isInvoiceableParty } from './invoice';
import { isLedgerNature, validateLedger, type LedgerNature } from './ledger';
import { formatPaise, rupeesToPaise } from './money';
import { MAX_OPENING_LINES, openingMismatch } from './opening-balance';
import {
  EMPTY_PARTY,
  PARTY_TYPES,
  isPartyType,
  normalizePartyInput,
  partyTypeLabel,
  validateParty,
  type PartyInput,
  type PartyType,
} from './party';
import {
  MAX_PROJECT_PAISE,
  PROJECT_COST_CATEGORIES,
  PROJECT_STATUSES,
  isProjectCostCategory,
  isProjectStatus,
  normalizeProjectBudgets,
  normalizeProjectInput,
  projectStatusLabel,
  totalProjectBudgetPaise,
  validateProject,
  type ProjectCategoryBudgets,
  type ProjectCostCategory,
  type ProjectStatus,
} from './project';
import type { ExportFilePayload } from './report-export';
import { buildXlsx, encodeUtf8, serializeCsv, type SpreadsheetCell } from './spreadsheet';
import { normalizeTdsSectionCode } from './tds';
import { MAX_LINE_PAISE } from './voucher';

export const BULK_IMPORT_KINDS = ['parties', 'ledgers', 'opening_balances', 'projects'] as const;

export type BulkImportKind = (typeof BULK_IMPORT_KINDS)[number];

export const isBulkImportKind = (value: unknown): value is BulkImportKind =>
  typeof value === 'string' && (BULK_IMPORT_KINDS as readonly string[]).includes(value);

export const BULK_IMPORT_KIND_LABELS: Record<BulkImportKind, string> = {
  parties: 'Parties',
  ledgers: 'Ledgers',
  opening_balances: 'Opening balances',
  projects: 'Projects',
};

export const MAX_BULK_IMPORT_ROWS = MAX_OPENING_LINES;

export const PARTY_TEMPLATE_HEADERS = [
  'name',
  'type',
  'contact_name',
  'phone',
  'email',
  'address',
  'state_code',
  'pincode',
  'pan',
  'gstin',
  'payment_terms_days',
  'credit_limit',
  'default_tax_code',
  'default_tds_section',
  'active',
] as const;

export const LEDGER_TEMPLATE_HEADERS = [
  'name',
  'group_name',
  'nature',
  'required_dimensions',
  'cost_category',
  'default_tax_code',
] as const;

export const OPENING_BALANCE_TEMPLATE_HEADERS = [
  'ledger_name',
  'project',
  'debit',
  'credit',
] as const;

export const PROJECT_TEMPLATE_HEADERS = [
  'name',
  'client_code',
  'location',
  'manager_email',
  'contract_value',
  'start_date',
  'end_date',
  'status',
  'budget_labour',
  'budget_subcontractor',
  'budget_material',
  'budget_equipment',
  'budget_travel',
  'budget_other',
  'notes',
] as const;

export const BULK_IMPORT_TEMPLATE_HEADERS: Record<BulkImportKind, readonly string[]> = {
  parties: PARTY_TEMPLATE_HEADERS,
  ledgers: LEDGER_TEMPLATE_HEADERS,
  opening_balances: OPENING_BALANCE_TEMPLATE_HEADERS,
  projects: PROJECT_TEMPLATE_HEADERS,
};

const REQUIRED_HEADERS_BY_KIND: Record<BulkImportKind, readonly string[]> = {
  parties: ['name', 'type'],
  ledgers: ['name'],
  opening_balances: ['ledger_name', 'debit', 'credit'],
  projects: ['name'],
};

const HEADER_ALIASES_BY_KIND: Record<BulkImportKind, Readonly<Record<string, string>>> = {
  parties: {},
  ledgers: {
    group: 'group_name',
  },
  opening_balances: {
    ledger: 'ledger_name',
    project_code: 'project',
    project_name: 'project',
  },
  projects: {
    client: 'client_code',
    manager: 'manager_email',
  },
};

const TEMPLATE_SAMPLE_ROWS: Record<BulkImportKind, readonly (readonly SpreadsheetCell[])[]> = {
  parties: [
    [
      'Shree Cement Distributors',
      'supplier',
      'Ramesh Kulkarni',
      '+91 9822012345',
      'accounts@shreecement.example',
      'Plot 14 MIDC Bhosari, Pune',
      '27',
      '411026',
      'AAPFU0939F',
      '27AAPFU0939F1ZV',
      '30',
      '500000.00',
      '',
      '194C',
      'TRUE',
    ],
    [
      'Sahyadri Infra Developers',
      'customer',
      'Anita Deshmukh',
      '+91 9823012345',
      'billing@sahyadri.example',
      '82 FC Road, Pune',
      '27',
      '411004',
      'AAACL1234F',
      '',
      '45',
      '1000000.00',
      '',
      '',
      'TRUE',
    ],
  ],
  ledgers: [
    ['Ready Mix Concrete', 'Materials Consumed', 'expense', 'project, site', 'material', ''],
    ['HDFC Project Escrow', 'Bank Accounts', 'asset', '', '', ''],
  ],
  opening_balances: [
    ['Cash in Hand', '', '100000.00', '0.00'],
    ['Share Capital', '', '0.00', '100000.00'],
  ],
  projects: [
    [
      'Hinjewadi Phase 2 Tower',
      '',
      'Pune, Maharashtra',
      '',
      '25000000.00',
      '2026-04-01',
      '2027-03-31',
      'active',
      '5000000.00',
      '7000000.00',
      '8000000.00',
      '2000000.00',
      '500000.00',
      '500000.00',
      'Sample residential tower project',
    ],
  ],
};

const TEMPLATE_INSTRUCTIONS: Record<BulkImportKind, readonly (readonly string[])[]> = {
  parties: [
    ['Field', 'Required', 'Format / Allowed values', 'Notes'],
    ['name', 'Yes', 'Text (max 200 chars)', 'Legal or display name of the party.'],
    ['type', 'Yes', PARTY_TYPES.map((t) => t.value).join(', '), 'Canonical party type.'],
    ['contact_name', 'No', 'Text (max 120 chars)', 'Primary contact person.'],
    ['phone', 'No', 'Phone number (e.g. +91 9822012345)', ''],
    ['email', 'No', 'Valid email address', ''],
    ['address', 'No', 'Text (max 500 chars)', ''],
    [
      'state_code',
      'No',
      '2-digit Indian GST state code (e.g. 27)',
      'Must match the first 2 digits of GSTIN if both are provided.',
    ],
    ['pincode', 'No', '6-digit Indian PIN code', ''],
    [
      'pan',
      'No',
      '10-character PAN (e.g. AAPFU0939F)',
      'Must match characters 3-12 of GSTIN if both are provided.',
    ],
    [
      'gstin',
      'No',
      '15-character GSTIN with valid checksum',
      'Checked for format, state code, and check digit.',
    ],
    ['payment_terms_days', 'No', 'Whole integer 0 to 365', 'Leave blank if not agreed.'],
    [
      'credit_limit',
      'No',
      'INR amount in rupees (e.g. 500000.00)',
      'Non-negative; leave blank for no limit.',
    ],
    [
      'default_tax_code',
      'No',
      'Active tax code in this company',
      'Must already exist and be active.',
    ],
    [
      'default_tds_section',
      'No',
      'TDS section code (e.g. 194C, 194J)',
      'Must be an active company or statutory TDS section.',
    ],
    [
      'active',
      'No',
      'TRUE or FALSE (defaults to TRUE)',
      'Controls whether the party starts active.',
    ],
  ],
  ledgers: [
    ['Field', 'Required', 'Format / Allowed values', 'Notes'],
    [
      'name',
      'Yes',
      'Text (max 120 chars)',
      'Must be unique (case-insensitive) in the company and file.',
    ],
    [
      'group_name',
      'Recommended',
      'Exact ledger group name in this company',
      'Case-insensitive match; if blank, falls back to primary group for nature.',
    ],
    [
      'nature',
      'If group_name blank',
      'asset, liability, equity, income, expense',
      'Must match the resolved group nature when both are supplied.',
    ],
    [
      'required_dimensions',
      'No',
      'Comma-separated: project, site, department, cost_code, cost_centre',
      'Dimensions required on every voucher line using this ledger.',
    ],
    [
      'cost_category',
      'No',
      PROJECT_COST_CATEGORIES.map((c) => c.value).join(', '),
      'Allowed only on expense ledgers.',
    ],
    [
      'default_tax_code',
      'No',
      'Active tax code in this company',
      'Must already exist and be active.',
    ],
  ],
  opening_balances: [
    ['Field', 'Required', 'Format / Allowed values', 'Notes'],
    ['ledger_name', 'Yes', 'Existing ledger name in this company', 'Case-insensitive match.'],
    [
      'project',
      'Conditional',
      'Existing project name in this company',
      'Required when the ledger mandates the project dimension.',
    ],
    [
      'debit',
      'Yes (or 0.00)',
      'INR rupees >= 0 (e.g. 100000.00)',
      'Each row must have either debit > 0 or credit > 0 (not both).',
    ],
    [
      'credit',
      'Yes (or 0.00)',
      'INR rupees >= 0 (e.g. 0.00)',
      'Total debits across all rows must equal total credits.',
    ],
  ],
  projects: [
    ['Field', 'Required', 'Format / Allowed values', 'Notes'],
    ['name', 'Yes', 'Text (max 200 chars)', 'Project title.'],
    [
      'client_code',
      'No',
      'Active customer party code',
      'Must be an active customer or other invoiceable party.',
    ],
    ['location', 'No', 'Text (max 200 chars)', 'Site city or address.'],
    [
      'manager_email',
      'No',
      'Email of an active company user',
      'Automatically adds the manager to the project team.',
    ],
    ['contract_value', 'No', 'INR rupees >= 0 (e.g. 25000000.00)', 'Defaults to 0.00.'],
    ['start_date', 'No', 'YYYY-MM-DD', ''],
    ['end_date', 'No', 'YYYY-MM-DD', 'Must be on or after start_date.'],
    ['status', 'No', PROJECT_STATUSES.map((s) => s.value).join(', '), 'Defaults to active.'],
    ['budget_labour', 'No', 'INR rupees >= 0', 'Defaults to 0.00.'],
    ['budget_subcontractor', 'No', 'INR rupees >= 0', 'Defaults to 0.00.'],
    ['budget_material', 'No', 'INR rupees >= 0', 'Defaults to 0.00.'],
    ['budget_equipment', 'No', 'INR rupees >= 0', 'Defaults to 0.00.'],
    ['budget_travel', 'No', 'INR rupees >= 0', 'Defaults to 0.00.'],
    ['budget_other', 'No', 'INR rupees >= 0', 'Defaults to 0.00.'],
    ['notes', 'No', 'Text (max 1000 chars)', ''],
  ],
};

/** Generates a downloadable `.csv` or `.xlsx` bulk import template with sample rows and instructions. */
export function buildBulkImportTemplate(
  kind: BulkImportKind,
  format: 'csv' | 'xlsx',
  options?: { companyCode?: string },
): ExportFilePayload {
  const headers = BULK_IMPORT_TEMPLATE_HEADERS[kind];
  const sampleRows = TEMPLATE_SAMPLE_ROWS[kind];
  const rows: SpreadsheetCell[][] = [[...headers], ...sampleRows.map((row) => [...row])];

  const slug = kind.replaceAll('_', '-');
  const safeCompany = options?.companyCode
    ? `${options.companyCode.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-`
    : '';
  const filename = `${safeCompany}${slug}-template.${format}`;

  if (format === 'csv') {
    const csv = serializeCsv(rows, { lineEnding: '\r\n', bom: true });
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      bytes: encodeUtf8(csv),
    };
  }

  const bytes = buildXlsx([
    { name: BULK_IMPORT_KIND_LABELS[kind], rows },
    { name: 'Instructions', rows: TEMPLATE_INSTRUCTIONS[kind].map((row) => [...row]) },
  ]);
  return {
    filename,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes,
  };
}

export interface BulkImportCellError {
  column: string;
  message: string;
}

export interface BulkImportNormalizedParty {
  input: PartyInput;
  active: boolean;
}

export interface BulkImportNormalizedLedger {
  name: string;
  groupId: string;
  groupName: string;
  nature: LedgerNature;
  requiredDimensions: DimensionKey[];
  costCategory: ProjectCostCategory | null;
  defaultTaxCodeId: string | null;
}

export interface BulkImportNormalizedOpeningBalance {
  ledgerId: string;
  ledgerName: string;
  projectId: string | null;
  projectCode: string | null;
  debitPaise: number;
  creditPaise: number;
}

export interface BulkImportNormalizedProject {
  code: string;
  name: string;
  clientId: string | null;
  location: string;
  managerUserId: string | null;
  contractValuePaise: number;
  startDate: string | null;
  endDate: string | null;
  status: ProjectStatus;
  budgets: ProjectCategoryBudgets;
  notes: string;
}

export type BulkImportNormalizedByKind = {
  parties: BulkImportNormalizedParty;
  ledgers: BulkImportNormalizedLedger;
  opening_balances: BulkImportNormalizedOpeningBalance;
  projects: BulkImportNormalizedProject;
};

export interface BulkImportPreviewRow<TNormalized = unknown> {
  /** 1-based spreadsheet row number (header row = 1, first data row = 2). */
  rowNumber: number;
  identifier: string;
  details: string;
  amountPaise: number | null;
  debitPaise: number | null;
  creditPaise: number | null;
  raw: Record<string, string>;
  errors: BulkImportCellError[];
  status: 'valid' | 'error';
  normalized: TNormalized | null;
}

export interface BulkImportPreviewResult<TNormalized = unknown> {
  valid: boolean;
  kind: BulkImportKind;
  totalRows: number;
  validCount: number;
  errorCount: number;
  summaryErrors: string[];
  rows: BulkImportPreviewRow<TNormalized>[];
  downloadableErrorCsv: string;
}

export interface BulkImportCommitResult {
  kind: BulkImportKind;
  importedCount: number;
  createdIds: string[];
  message: string;
}

export interface BulkImportPartyContext {
  kind: 'parties';
  existingPartyCodes: readonly string[];
  taxCodes: readonly { id: string; code: string; name: string; active: boolean }[];
  tdsSections: readonly { section: string; active: boolean }[];
}

export interface BulkImportLedgerContext {
  kind: 'ledgers';
  existingLedgerNames: readonly string[];
  ledgerGroups: readonly { id: string; name: string; nature: LedgerNature; isPrimary: boolean }[];
  taxCodes: readonly { id: string; code: string; name: string; active: boolean }[];
}

export interface BulkImportOpeningBalanceContext {
  kind: 'opening_balances';
  openingYear: {
    id: string;
    label: string;
    startDate: string;
    status: YearStatus;
  } | null;
  ledgers: readonly { id: string; name: string; requiredDimensions: readonly DimensionKey[] }[];
  projects: readonly { id: string; code: string; name: string }[];
}

export interface BulkImportProjectContext {
  kind: 'projects';
  existingProjectCodes: readonly string[];
  parties: readonly { id: string; code: string; name: string; type: PartyType; active: boolean }[];
  companyPeople: readonly { userId: string; email: string; displayName: string }[];
}

export type BulkImportValidationContext =
  | BulkImportPartyContext
  | BulkImportLedgerContext
  | BulkImportOpeningBalanceContext
  | BulkImportProjectContext;

function normalizeHeaderKey(header: string, kind: BulkImportKind): string {
  const base = header
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return HEADER_ALIASES_BY_KIND[kind][base] ?? base;
}

function parseActiveFlag(raw: string): boolean | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return true;
  if (['true', '1', 'yes', 'active'].includes(cleaned)) return true;
  if (['false', '0', 'no', 'inactive'].includes(cleaned)) return false;
  return null;
}

function normalizeStateCodeCell(raw: string): string {
  const trimmed = raw.trim();
  if (/^[1-9]$/.test(trimmed)) return `0${trimmed}`;
  return trimmed;
}

function parseNonNegativeRupees(raw: string): { paise: number; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { paise: 0, error: null };
  const parsed = rupeesToPaise(trimmed);
  if (Number.isNaN(parsed) || !Number.isSafeInteger(parsed)) {
    return { paise: Number.NaN, error: 'Enter a valid INR amount (up to 2 decimal places).' };
  }
  if (parsed < 0) {
    return { paise: parsed, error: 'Amount cannot be negative.' };
  }
  if (parsed > MAX_LINE_PAISE) {
    return { paise: parsed, error: 'Amount exceeds the maximum allowed limit.' };
  }
  return { paise: parsed, error: null };
}

function addError(errors: BulkImportCellError[], column: string, message: string): void {
  if (!errors.some((e) => e.column === column && e.message === message)) {
    errors.push({ column, message });
  }
}

const PARTY_FIELD_TO_COLUMN: Partial<Record<keyof PartyInput, string>> = {
  code: 'code',
  name: 'name',
  type: 'type',
  contactName: 'contact_name',
  phone: 'phone',
  email: 'email',
  address: 'address',
  stateCode: 'state_code',
  pincode: 'pincode',
  pan: 'pan',
  gstin: 'gstin',
  paymentTermsDays: 'payment_terms_days',
  creditLimitPaise: 'credit_limit',
  defaultTaxCodeId: 'default_tax_code',
  defaultTdsSection: 'default_tds_section',
};

const PROJECT_FIELD_TO_COLUMN: Record<string, string> = {
  code: 'code',
  name: 'name',
  clientId: 'client_code',
  location: 'location',
  managerUserId: 'manager_email',
  contractValuePaise: 'contract_value',
  startDate: 'start_date',
  endDate: 'end_date',
  status: 'status',
  notes: 'notes',
  'budgets.labour': 'budget_labour',
  'budgets.subcontractor': 'budget_subcontractor',
  'budgets.material': 'budget_material',
  'budgets.equipment': 'budget_equipment',
  'budgets.travel': 'budget_travel',
  'budgets.other': 'budget_other',
};

/** Builds a downloadable CSV containing row numbers, validation status, row errors, and raw columns. */
export function buildBulkImportErrorReportCsv(
  kind: BulkImportKind,
  summaryErrors: readonly string[],
  rows: readonly BulkImportPreviewRow[],
): string {
  const templateHeaders = BULK_IMPORT_TEMPLATE_HEADERS[kind];
  const header = ['row_number', 'status', 'errors', ...templateHeaders];
  const outRows: SpreadsheetCell[][] = [header];

  for (const summaryError of summaryErrors) {
    outRows.push(['Batch', 'error', summaryError, ...templateHeaders.map(() => '')]);
  }

  for (const row of rows) {
    if (row.status !== 'error' && summaryErrors.length === 0) continue;
    const errText = row.errors.map((e) => `${e.column}: ${e.message}`).join('; ');
    outRows.push([
      row.rowNumber,
      row.status,
      errText,
      ...templateHeaders.map((col) => row.raw[col] ?? ''),
    ]);
  }

  return serializeCsv(outRows, { lineEnding: '\r\n', bom: true });
}

function finalizePreview<T>(
  kind: BulkImportKind,
  summaryErrors: string[],
  rows: BulkImportPreviewRow<T>[],
): BulkImportPreviewResult<T> {
  const validCount = rows.filter((r) => r.status === 'valid').length;
  const errorCount = rows.filter((r) => r.status === 'error').length;
  const valid = summaryErrors.length === 0 && errorCount === 0 && rows.length > 0;
  return {
    valid,
    kind,
    totalRows: rows.length,
    validCount,
    errorCount,
    summaryErrors,
    rows,
    downloadableErrorCsv: buildBulkImportErrorReportCsv(kind, summaryErrors, rows),
  };
}

/**
 * Pure row-level parser and validator for bulk imports. Validates headers, all row fields,
 * cross-row uniqueness, foreign references against company context, and batch invariants
 * (such as debits === credits for opening balances).
 */
export function parseAndValidateBulkImport<K extends BulkImportKind>(
  kind: K,
  rawRows: readonly (readonly string[])[],
  context: Extract<BulkImportValidationContext, { kind: K }>,
): BulkImportPreviewResult<BulkImportNormalizedByKind[K]> {
  type TNorm = BulkImportNormalizedByKind[K];

  if (rawRows.length === 0 || rawRows[0]!.every((cell) => !cell.trim())) {
    return finalizePreview<TNorm>(
      kind,
      ['The uploaded file is empty or missing a header row.'],
      [],
    );
  }

  const headerRow = rawRows[0]!;
  const columnMap = new Map<string, number>();
  const duplicateHeaders: string[] = [];

  headerRow.forEach((cell, index) => {
    const normalized = normalizeHeaderKey(cell, kind);
    if (!normalized) return;
    if (columnMap.has(normalized)) {
      duplicateHeaders.push(normalized);
    } else {
      columnMap.set(normalized, index);
    }
  });

  const summaryErrors: string[] = [];
  if (duplicateHeaders.length > 0) {
    summaryErrors.push(`Duplicate column header(s): ${[...new Set(duplicateHeaders)].join(', ')}.`);
  }

  const requiredHeaders = REQUIRED_HEADERS_BY_KIND[kind];
  const missingHeaders = requiredHeaders.filter((h) => !columnMap.has(h));
  if (kind === 'ledgers' && !columnMap.has('group_name') && !columnMap.has('nature')) {
    missingHeaders.push('group_name (or nature)');
  }
  if (missingHeaders.length > 0) {
    summaryErrors.push(`Missing required column(s): ${missingHeaders.join(', ')}.`);
  }

  const nonEmptyDataRows: { rowNumber: number; cells: readonly string[] }[] = [];
  for (let i = 1; i < rawRows.length; i += 1) {
    const cells = rawRows[i]!;
    if (cells.every((cell) => cell.trim() === '')) continue;
    nonEmptyDataRows.push({ rowNumber: i + 1, cells });
  }

  if (nonEmptyDataRows.length === 0) {
    summaryErrors.push('The uploaded file contains no data rows to import.');
  } else if (nonEmptyDataRows.length > MAX_BULK_IMPORT_ROWS) {
    summaryErrors.push(`Use at most ${MAX_BULK_IMPORT_ROWS} rows per import file.`);
  }

  if (summaryErrors.length > 0) {
    return finalizePreview<TNorm>(kind, summaryErrors, []);
  }

  const canonicalHeaders = BULK_IMPORT_TEMPLATE_HEADERS[kind];
  const extractRaw = (cells: readonly string[]): Record<string, string> => {
    const record: Record<string, string> = {};
    for (const col of canonicalHeaders) {
      const idx = columnMap.get(col);
      record[col] = idx !== undefined ? (cells[idx] ?? '').trim() : '';
    }
    return record;
  };

  const ctx = context as BulkImportValidationContext;
  if (ctx.kind === 'parties') {
    const result = validatePartyRows(nonEmptyDataRows, extractRaw, ctx);
    return result as BulkImportPreviewResult<TNorm>;
  }
  if (ctx.kind === 'ledgers') {
    const result = validateLedgerRows(nonEmptyDataRows, extractRaw, ctx);
    return result as BulkImportPreviewResult<TNorm>;
  }
  if (ctx.kind === 'opening_balances') {
    const result = validateOpeningBalanceRows(nonEmptyDataRows, extractRaw, ctx);
    return result as BulkImportPreviewResult<TNorm>;
  }
  const result = validateProjectRows(nonEmptyDataRows, extractRaw, ctx);
  return result as BulkImportPreviewResult<TNorm>;
}

function validatePartyRows(
  dataRows: readonly { rowNumber: number; cells: readonly string[] }[],
  extractRaw: (cells: readonly string[]) => Record<string, string>,
  context: BulkImportPartyContext,
): BulkImportPreviewResult<BulkImportNormalizedParty> {
  const existingCodes = new Set(context.existingPartyCodes.map((c) => c.trim().toUpperCase()));
  const taxCodesByCode = new Map(context.taxCodes.map((tc) => [tc.code.trim().toUpperCase(), tc]));
  const tdsByCode = new Map(
    context.tdsSections.map((s) => [normalizeTdsSectionCode(s.section), s]),
  );
  const seenInFile = new Map<string, number>();

  const rows: BulkImportPreviewRow<BulkImportNormalizedParty>[] = dataRows.map(
    ({ rowNumber, cells }) => {
      const raw = extractRaw(cells);
      const errors: BulkImportCellError[] = [];

      const rawType = raw.type!.trim().toLowerCase().replace(/\s+/g, '_');
      if (!raw.type) {
        addError(errors, 'type', 'Enter the party type.');
      } else if (!isPartyType(rawType)) {
        addError(
          errors,
          'type',
          `Invalid party type "${raw.type}". Use: ${PARTY_TYPES.map((t) => t.value).join(', ')}.`,
        );
      }

      let paymentTermsDays: number | null = null;
      if (raw.payment_terms_days) {
        if (!/^\d+$/.test(raw.payment_terms_days)) {
          addError(errors, 'payment_terms_days', 'Enter whole days from 0 to 365.');
        } else {
          const parsedDays = Number(raw.payment_terms_days);
          if (!Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 365) {
            addError(errors, 'payment_terms_days', 'Enter whole days from 0 to 365.');
          } else {
            paymentTermsDays = parsedDays;
          }
        }
      }

      let creditLimitPaise: number | null = null;
      if (raw.credit_limit) {
        const parsedLimit = parseNonNegativeRupees(raw.credit_limit);
        if (parsedLimit.error) {
          addError(errors, 'credit_limit', parsedLimit.error);
        } else {
          creditLimitPaise = parsedLimit.paise;
        }
      }

      let defaultTaxCodeId: string | null = null;
      if (raw.default_tax_code) {
        const tc = taxCodesByCode.get(raw.default_tax_code.trim().toUpperCase());
        if (!tc) {
          addError(
            errors,
            'default_tax_code',
            `Tax code "${raw.default_tax_code}" was not found in this company.`,
          );
        } else if (!tc.active) {
          addError(
            errors,
            'default_tax_code',
            `Tax code ${tc.code} is inactive, so it cannot be assigned.`,
          );
        } else {
          defaultTaxCodeId = tc.id;
        }
      }

      let defaultTdsSection: string | null = null;
      if (raw.default_tds_section) {
        const normalizedSection = normalizeTdsSectionCode(raw.default_tds_section);
        const configured = tdsByCode.get(normalizedSection);
        if (configured) {
          if (!configured.active) {
            addError(
              errors,
              'default_tds_section',
              `TDS section ${configured.section} is inactive, so it cannot be assigned.`,
            );
          } else {
            defaultTdsSection = configured.section;
          }
        } else if (isTdsSection(normalizedSection)) {
          defaultTdsSection = normalizedSection;
        } else {
          addError(
            errors,
            'default_tds_section',
            `Choose a valid TDS section configured for this company (got "${raw.default_tds_section}").`,
          );
        }
      }

      const active = parseActiveFlag(raw.active ?? '');
      if (active === null) {
        addError(errors, 'active', 'Enter TRUE or FALSE for active.');
      }

      const normalizedInput = normalizePartyInput({
        ...EMPTY_PARTY,
        code: raw.code ?? '',
        name: raw.name ?? '',
        type: (isPartyType(rawType) ? rawType : 'other') as PartyType,
        contactName: raw.contact_name ?? '',
        phone: raw.phone ?? '',
        email: raw.email ?? '',
        address: raw.address ?? '',
        stateCode: normalizeStateCodeCell(raw.state_code ?? ''),
        pincode: raw.pincode ?? '',
        pan: raw.pan ?? '',
        gstin: raw.gstin ?? '',
        paymentTermsDays,
        creditLimitPaise,
        defaultTaxCodeId,
        defaultTdsSection,
      });

      const fieldErrors = validateParty(normalizedInput);
      for (const [field, message] of Object.entries(fieldErrors)) {
        if (!message) continue;
        if (field === 'type' && errors.some((e) => e.column === 'type')) continue;
        if (field === 'paymentTermsDays' && errors.some((e) => e.column === 'payment_terms_days')) {
          continue;
        }
        if (field === 'creditLimitPaise' && errors.some((e) => e.column === 'credit_limit')) {
          continue;
        }
        if (
          field === 'defaultTdsSection' &&
          errors.some((e) => e.column === 'default_tds_section')
        ) {
          continue;
        }
        const col = PARTY_FIELD_TO_COLUMN[field as keyof PartyInput] ?? field;
        addError(errors, col, message);
      }

      if (normalizedInput.code) {
        if (existingCodes.has(normalizedInput.code)) {
          addError(
            errors,
            'code',
            `Party code ${normalizedInput.code} already exists in this company.`,
          );
        } else {
          const firstRow = seenInFile.get(normalizedInput.code);
          if (firstRow !== undefined) {
            addError(
              errors,
              'code',
              `Duplicate party code ${normalizedInput.code} (already on row ${firstRow}).`,
            );
          } else {
            seenInFile.set(normalizedInput.code, rowNumber);
          }
        }
      }

      const detailParts: string[] = [];
      if (raw.name) detailParts.push(raw.name);
      if (isPartyType(rawType)) detailParts.push(partyTypeLabel(rawType));
      if (normalizedInput.gstin) detailParts.push(`GSTIN ${normalizedInput.gstin}`);

      const isValid = errors.length === 0;
      return {
        rowNumber,
        identifier: raw.name || `Row ${rowNumber}`,
        details: detailParts.join(' · '),
        amountPaise: creditLimitPaise,
        debitPaise: null,
        creditPaise: null,
        raw,
        errors,
        status: isValid ? 'valid' : 'error',
        normalized: isValid ? { input: normalizedInput, active: active ?? true } : null,
      };
    },
  );

  return finalizePreview('parties', [], rows);
}

function validateLedgerRows(
  dataRows: readonly { rowNumber: number; cells: readonly string[] }[],
  extractRaw: (cells: readonly string[]) => Record<string, string>,
  context: BulkImportLedgerContext,
): BulkImportPreviewResult<BulkImportNormalizedLedger> {
  const existingNames = new Set(context.existingLedgerNames.map((n) => n.trim().toLowerCase()));
  const groupsByName = new Map(context.ledgerGroups.map((g) => [g.name.trim().toLowerCase(), g]));
  const primaryByNature = new Map(
    context.ledgerGroups.filter((g) => g.isPrimary).map((g) => [g.nature, g]),
  );
  const taxCodesByCode = new Map(context.taxCodes.map((tc) => [tc.code.trim().toUpperCase(), tc]));
  const seenInFile = new Map<string, number>();

  const rows: BulkImportPreviewRow<BulkImportNormalizedLedger>[] = dataRows.map(
    ({ rowNumber, cells }) => {
      const raw = extractRaw(cells);
      const errors: BulkImportCellError[] = [];

      const name = (raw.name ?? '').trim();
      const rawGroup = (raw.group_name ?? '').trim();
      const rawNature = (raw.nature ?? '').trim().toLowerCase();

      if (rawNature && !isLedgerNature(rawNature)) {
        addError(
          errors,
          'nature',
          `Invalid nature "${raw.nature}". Use: asset, liability, equity, income, or expense.`,
        );
      }

      let resolvedGroup: (typeof context.ledgerGroups)[number] | undefined;
      if (rawGroup) {
        resolvedGroup = groupsByName.get(rawGroup.toLowerCase());
        if (!resolvedGroup) {
          addError(errors, 'group_name', `Unknown ledger group "${rawGroup}".`);
        } else if (rawNature && isLedgerNature(rawNature) && rawNature !== resolvedGroup.nature) {
          addError(
            errors,
            'nature',
            `Nature "${rawNature}" does not match group "${resolvedGroup.name}" (${resolvedGroup.nature}).`,
          );
        }
      } else if (rawNature) {
        if (isLedgerNature(rawNature)) {
          resolvedGroup = primaryByNature.get(rawNature);
          if (!resolvedGroup) {
            addError(errors, 'group_name', `No primary group found for nature "${rawNature}".`);
          }
        }
      } else {
        addError(errors, 'group_name', 'Enter a group name (or a valid nature).');
      }

      const rawDims = (raw.required_dimensions ?? '').trim();
      const dimSet = new Set<DimensionKey>();
      if (rawDims) {
        const tokens = rawDims
          .split(/[,;]+/)
          .map((t) =>
            t
              .trim()
              .toLowerCase()
              .replace(/[\s-]+/g, '_'),
          )
          .filter(Boolean);
        for (const token of tokens) {
          if (isDimensionKey(token)) {
            dimSet.add(token);
          } else {
            addError(
              errors,
              'required_dimensions',
              `Unknown dimension "${token}". Use: project, site, department, cost_code, or cost_centre.`,
            );
          }
        }
      }
      const requiredDimensions = DIMENSIONS.map((d) => d.value).filter((k) => dimSet.has(k));

      let costCategory: ProjectCostCategory | null = null;
      const rawCostCategory = (raw.cost_category ?? '').trim().toLowerCase();
      if (rawCostCategory) {
        if (!isProjectCostCategory(rawCostCategory)) {
          addError(
            errors,
            'cost_category',
            `Invalid cost category "${raw.cost_category}". Use: ${PROJECT_COST_CATEGORIES.map((c) => c.value).join(', ')}.`,
          );
        } else if (resolvedGroup && resolvedGroup.nature !== 'expense') {
          addError(
            errors,
            'cost_category',
            `Cost category "${rawCostCategory}" is allowed only on expense ledgers.`,
          );
        } else {
          costCategory = rawCostCategory;
        }
      }

      let defaultTaxCodeId: string | null = null;
      if (raw.default_tax_code) {
        const tc = taxCodesByCode.get(raw.default_tax_code.trim().toUpperCase());
        if (!tc) {
          addError(
            errors,
            'default_tax_code',
            `Tax code "${raw.default_tax_code}" was not found in this company.`,
          );
        } else if (!tc.active) {
          addError(
            errors,
            'default_tax_code',
            `Tax code ${tc.code} is inactive, so it cannot be assigned.`,
          );
        } else {
          defaultTaxCodeId = tc.id;
        }
      }

      const ledgerErrors = validateLedger({
        name,
        groupId: resolvedGroup?.id ?? 'pending',
        requiredDimensions,
        costCategory,
        defaultTaxCodeId,
      });
      if (ledgerErrors.name) addError(errors, 'name', ledgerErrors.name);
      if (ledgerErrors.costCategory && !errors.some((e) => e.column === 'cost_category')) {
        addError(errors, 'cost_category', ledgerErrors.costCategory);
      }

      if (name) {
        const key = name.toLowerCase();
        if (existingNames.has(key)) {
          addError(errors, 'name', `A ledger named "${name}" already exists in this company.`);
        } else {
          const firstRow = seenInFile.get(key);
          if (firstRow !== undefined) {
            addError(
              errors,
              'name',
              `Duplicate ledger name "${name}" (already on row ${firstRow}).`,
            );
          } else {
            seenInFile.set(key, rowNumber);
          }
        }
      }

      const isValid = errors.length === 0 && Boolean(resolvedGroup);
      return {
        rowNumber,
        identifier: name || `Row ${rowNumber}`,
        details: resolvedGroup
          ? `${resolvedGroup.name} (${resolvedGroup.nature})${costCategory ? ` · ${costCategory}` : ''}`
          : rawGroup || rawNature || '',
        amountPaise: null,
        debitPaise: null,
        creditPaise: null,
        raw,
        errors,
        status: isValid ? 'valid' : 'error',
        normalized:
          isValid && resolvedGroup
            ? {
                name,
                groupId: resolvedGroup.id,
                groupName: resolvedGroup.name,
                nature: resolvedGroup.nature,
                requiredDimensions,
                costCategory: resolvedGroup.nature === 'expense' ? costCategory : null,
                defaultTaxCodeId,
              }
            : null,
      };
    },
  );

  return finalizePreview('ledgers', [], rows);
}

function validateOpeningBalanceRows(
  dataRows: readonly { rowNumber: number; cells: readonly string[] }[],
  extractRaw: (cells: readonly string[]) => Record<string, string>,
  context: BulkImportOpeningBalanceContext,
): BulkImportPreviewResult<BulkImportNormalizedOpeningBalance> {
  const summaryErrors: string[] = [];
  if (!context.openingYear) {
    summaryErrors.push('Create a financial year before importing opening balances.');
  } else if (context.openingYear.status === 'closed') {
    summaryErrors.push(
      `Opening balances belong to ${context.openingYear.label}, which is closed. Reopen it first.`,
    );
  }

  const ledgersByName = new Map(context.ledgers.map((l) => [l.name.trim().toLowerCase(), l]));
  const projectsByName = new Map(context.projects.map((p) => [p.name.trim().toLowerCase(), p]));
  const projectsByCode = new Map(context.projects.map((p) => [p.code.trim().toUpperCase(), p]));
  const seenPairs = new Map<string, number>();

  let hasUnparseableAmount = false;
  const parsedAmounts: { debitPaise: number; creditPaise: number }[] = [];

  const rows: BulkImportPreviewRow<BulkImportNormalizedOpeningBalance>[] = dataRows.map(
    ({ rowNumber, cells }) => {
      const raw = extractRaw(cells);
      const errors: BulkImportCellError[] = [];

      const ledgerName = (raw.ledger_name ?? '').trim();
      const rawProject = (raw.project ?? '').trim();

      const ledger = ledgerName ? ledgersByName.get(ledgerName.toLowerCase()) : undefined;
      if (!ledgerName) {
        addError(errors, 'ledger_name', 'Enter a ledger name.');
      } else if (!ledger) {
        addError(errors, 'ledger_name', `There is no ledger named "${ledgerName}".`);
      }

      const project = rawProject
        ? (projectsByName.get(rawProject.toLowerCase()) ??
          projectsByCode.get(rawProject.toUpperCase()))
        : undefined;
      if (rawProject && !project) {
        addError(errors, 'project', `There is no project named "${rawProject}".`);
      } else if (ledger && ledger.requiredDimensions.includes('project') && !project) {
        addError(errors, 'project', `Ledger "${ledger.name}" requires a project.`);
      }

      const debit = parseNonNegativeRupees(raw.debit ?? '');
      const credit = parseNonNegativeRupees(raw.credit ?? '');
      if (debit.error) {
        hasUnparseableAmount = true;
        addError(errors, 'debit', debit.error);
      }
      if (credit.error) {
        hasUnparseableAmount = true;
        addError(errors, 'credit', credit.error);
      }

      if (!debit.error && !credit.error) {
        parsedAmounts.push({ debitPaise: debit.paise, creditPaise: credit.paise });
        if (debit.paise > 0 === credit.paise > 0) {
          const msg =
            debit.paise > 0
              ? 'Enter either a debit or a credit amount, not both.'
              : 'Enter a positive amount on either debit or credit.';
          addError(errors, 'debit', msg);
        }
      }

      const pairKey = ledger
        ? `${ledger.id}|${project?.id ?? ''}`
        : ledgerName
          ? `name:${ledgerName.toLowerCase()}|${rawProject.toLowerCase()}`
          : '';
      if (pairKey) {
        const firstRow = seenPairs.get(pairKey);
        if (firstRow !== undefined) {
          addError(
            errors,
            'ledger_name',
            `Duplicate ledger and project combination (already on row ${firstRow}).`,
          );
        } else {
          seenPairs.set(pairKey, rowNumber);
        }
      }

      const isValid = errors.length === 0 && Boolean(ledger) && summaryErrors.length === 0;
      const validDebit = debit.error ? null : debit.paise;
      const validCredit = credit.error ? null : credit.paise;
      return {
        rowNumber,
        identifier: ledger?.name ?? (ledgerName || `Row ${rowNumber}`),
        details: project ? `Project: ${project.name}` : 'No project',
        amountPaise:
          validDebit !== null && validCredit !== null ? Math.max(validDebit, validCredit) : null,
        debitPaise: validDebit,
        creditPaise: validCredit,
        raw,
        errors,
        status: errors.length === 0 ? 'valid' : 'error',
        normalized:
          isValid && ledger
            ? {
                ledgerId: ledger.id,
                ledgerName: ledger.name,
                projectId: project?.id ?? null,
                projectCode: project?.code ?? null,
                debitPaise: debit.paise,
                creditPaise: credit.paise,
              }
            : null,
      };
    },
  );

  if (!hasUnparseableAmount && parsedAmounts.length > 0) {
    const mismatch = openingMismatch(parsedAmounts, formatPaise);
    if (mismatch) {
      summaryErrors.push(mismatch);
    }
  }

  return finalizePreview('opening_balances', summaryErrors, rows);
}

function validateProjectRows(
  dataRows: readonly { rowNumber: number; cells: readonly string[] }[],
  extractRaw: (cells: readonly string[]) => Record<string, string>,
  context: BulkImportProjectContext,
): BulkImportPreviewResult<BulkImportNormalizedProject> {
  const existingCodes = new Set(context.existingProjectCodes.map((c) => c.trim().toUpperCase()));
  const partiesByCode = new Map(context.parties.map((p) => [p.code.trim().toUpperCase(), p]));
  const peopleByEmail = new Map(
    context.companyPeople.map((person) => [person.email.trim().toLowerCase(), person]),
  );
  const seenInFile = new Map<string, number>();

  const budgetColMap: Record<ProjectCostCategory, string> = {
    labour: 'budget_labour',
    subcontractor: 'budget_subcontractor',
    material: 'budget_material',
    equipment: 'budget_equipment',
    travel: 'budget_travel',
    other: 'budget_other',
  };

  const rows: BulkImportPreviewRow<BulkImportNormalizedProject>[] = dataRows.map(
    ({ rowNumber, cells }) => {
      const raw = extractRaw(cells);
      const errors: BulkImportCellError[] = [];

      let clientId: string | null = null;
      if (raw.client_code) {
        const party = partiesByCode.get(raw.client_code.trim().toUpperCase());
        if (!party) {
          addError(errors, 'client_code', `There is no party with code "${raw.client_code}".`);
        } else if (!party.active || !isInvoiceableParty(party.type)) {
          addError(
            errors,
            'client_code',
            `Party ${party.name} must be an active customer (customer or other).`,
          );
        } else {
          clientId = party.id;
        }
      }

      let managerUserId: string | null = null;
      if (raw.manager_email) {
        const person = peopleByEmail.get(raw.manager_email.trim().toLowerCase());
        if (!person) {
          addError(
            errors,
            'manager_email',
            `No active company member has email "${raw.manager_email}".`,
          );
        } else {
          managerUserId = person.userId;
        }
      }

      const contractRes = parseNonNegativeRupees(raw.contract_value ?? '');
      let contractValuePaise = 0;
      if (contractRes.error) {
        addError(errors, 'contract_value', contractRes.error);
      } else if (contractRes.paise > MAX_PROJECT_PAISE) {
        addError(errors, 'contract_value', 'Contract value exceeds the maximum allowed limit.');
      } else {
        contractValuePaise = contractRes.paise;
      }

      const rawStatus = (raw.status ?? '').trim().toLowerCase().replace(/\s+/g, '_');
      const status = rawStatus || 'active';
      if (!isProjectStatus(status)) {
        addError(
          errors,
          'status',
          `Invalid status "${raw.status}". Use: ${PROJECT_STATUSES.map((s) => s.value).join(', ')}.`,
        );
      }

      const parsedBudgets: Partial<Record<ProjectCostCategory, number>> = {};
      for (const { value: category } of PROJECT_COST_CATEGORIES) {
        const col = budgetColMap[category];
        const res = parseNonNegativeRupees(raw[col] ?? '');
        if (res.error) {
          addError(errors, col, res.error);
        } else if (res.paise > MAX_PROJECT_PAISE) {
          addError(errors, col, 'Budget exceeds the maximum allowed limit.');
        } else {
          parsedBudgets[category] = res.paise;
        }
      }
      const budgets = normalizeProjectBudgets(parsedBudgets);

      const normalizedInput = normalizeProjectInput({
        code: raw.code ?? '',
        name: raw.name ?? '',
        clientId,
        location: raw.location ?? '',
        managerUserId,
        contractValuePaise,
        startDate: raw.start_date || null,
        endDate: raw.end_date || null,
        status: (isProjectStatus(status) ? status : 'active') as ProjectStatus,
        notes: raw.notes ?? '',
        budgets,
      });

      const projectErrors = validateProject({
        ...normalizedInput,
        status: status as ProjectStatus,
      });
      for (const [field, message] of Object.entries(projectErrors)) {
        if (!message) continue;
        if (field === 'status' && errors.some((e) => e.column === 'status')) continue;
        if (field === 'contractValuePaise' && errors.some((e) => e.column === 'contract_value')) {
          continue;
        }
        if (field === 'budgets') continue;
        const col = PROJECT_FIELD_TO_COLUMN[field] ?? field;
        if (col.startsWith('budget_') && errors.some((e) => e.column === col)) continue;
        addError(errors, col, message);
      }

      if (normalizedInput.code) {
        if (existingCodes.has(normalizedInput.code)) {
          addError(
            errors,
            'code',
            `Project code ${normalizedInput.code} already exists in this company.`,
          );
        } else {
          const firstRow = seenInFile.get(normalizedInput.code);
          if (firstRow !== undefined) {
            addError(
              errors,
              'code',
              `Duplicate project code ${normalizedInput.code} (already on row ${firstRow}).`,
            );
          } else {
            seenInFile.set(normalizedInput.code, rowNumber);
          }
        }
      }

      const totalBudget = totalProjectBudgetPaise(budgets);
      const detailParts: string[] = [];
      if (normalizedInput.name) detailParts.push(normalizedInput.name);
      if (isProjectStatus(status)) detailParts.push(projectStatusLabel(status));
      if (totalBudget > 0) detailParts.push(`Budget ${formatPaise(totalBudget)}`);

      const isValid = errors.length === 0;
      return {
        rowNumber,
        identifier: normalizedInput.name || `Row ${rowNumber}`,
        details: detailParts.join(' · '),
        amountPaise: contractValuePaise,
        debitPaise: null,
        creditPaise: null,
        raw,
        errors,
        status: isValid ? 'valid' : 'error',
        normalized: isValid
          ? {
              code: normalizedInput.code,
              name: normalizedInput.name,
              clientId: normalizedInput.clientId,
              location: normalizedInput.location,
              managerUserId: normalizedInput.managerUserId,
              contractValuePaise: normalizedInput.contractValuePaise,
              startDate: normalizedInput.startDate,
              endDate: normalizedInput.endDate,
              status: normalizedInput.status,
              budgets: normalizedInput.budgets,
              notes: normalizedInput.notes,
            }
          : null,
      };
    },
  );

  return finalizePreview('projects', [], rows);
}
