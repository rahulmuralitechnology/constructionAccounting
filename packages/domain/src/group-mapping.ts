import type { CompanyStatus } from './company';
import { isLedgerNature, natureLabel, type LedgerNature } from './ledger';

export const GROUP_REPORT_STATEMENTS = [
  { value: 'pnl', label: 'Profit & Loss' },
  { value: 'balance_sheet', label: 'Balance Sheet' },
] as const;

export type GroupReportStatement = (typeof GROUP_REPORT_STATEMENTS)[number]['value'];

export const isGroupReportStatement = (value: unknown): value is GroupReportStatement =>
  value === 'pnl' || value === 'balance_sheet';

export const groupReportStatementLabel = (statement: GroupReportStatement): string =>
  GROUP_REPORT_STATEMENTS.find((item) => item.value === statement)?.label ?? statement;

export function expectedStatementForNature(nature: LedgerNature): GroupReportStatement {
  return nature === 'income' || nature === 'expense' ? 'pnl' : 'balance_sheet';
}

export interface GroupReportLine {
  id: string;
  code: string;
  name: string;
  statement: GroupReportStatement;
  nature: LedgerNature;
  isIntercompany: boolean;
  sortOrder: number;
  active: boolean;
}

export interface DefaultGroupReportLineSpec {
  code: string;
  name: string;
  statement: GroupReportStatement;
  nature: LedgerNature;
  isIntercompany: boolean;
  sortOrder: number;
}

export const DEFAULT_GROUP_REPORT_LINES: readonly DefaultGroupReportLineSpec[] = [
  // Assets (Balance Sheet)
  {
    code: 'GRP-AST-CASH',
    name: 'Cash & Bank',
    statement: 'balance_sheet',
    nature: 'asset',
    isIntercompany: false,
    sortOrder: 100,
  },
  {
    code: 'GRP-AST-AR',
    name: 'Trade Receivables',
    statement: 'balance_sheet',
    nature: 'asset',
    isIntercompany: false,
    sortOrder: 110,
  },
  {
    code: 'GRP-AST-RET',
    name: 'Retention Receivable',
    statement: 'balance_sheet',
    nature: 'asset',
    isIntercompany: false,
    sortOrder: 120,
  },
  {
    code: 'GRP-AST-ADV',
    name: 'Advances & Tax Credits',
    statement: 'balance_sheet',
    nature: 'asset',
    isIntercompany: false,
    sortOrder: 130,
  },
  {
    code: 'GRP-AST-IC',
    name: 'Inter-company Receivables',
    statement: 'balance_sheet',
    nature: 'asset',
    isIntercompany: true,
    sortOrder: 140,
  },
  {
    code: 'GRP-AST-FIXED',
    name: 'Fixed & Other Assets',
    statement: 'balance_sheet',
    nature: 'asset',
    isIntercompany: false,
    sortOrder: 150,
  },

  // Liabilities (Balance Sheet)
  {
    code: 'GRP-LIB-AP',
    name: 'Trade & Contractor Payables',
    statement: 'balance_sheet',
    nature: 'liability',
    isIntercompany: false,
    sortOrder: 200,
  },
  {
    code: 'GRP-LIB-RET',
    name: 'Retention Payable',
    statement: 'balance_sheet',
    nature: 'liability',
    isIntercompany: false,
    sortOrder: 210,
  },
  {
    code: 'GRP-LIB-TAX',
    name: 'Duties Taxes & TDS Payable',
    statement: 'balance_sheet',
    nature: 'liability',
    isIntercompany: false,
    sortOrder: 220,
  },
  {
    code: 'GRP-LIB-IC',
    name: 'Inter-company Payables',
    statement: 'balance_sheet',
    nature: 'liability',
    isIntercompany: true,
    sortOrder: 230,
  },
  {
    code: 'GRP-LIB-LOAN',
    name: 'Loans & Borrowings',
    statement: 'balance_sheet',
    nature: 'liability',
    isIntercompany: false,
    sortOrder: 240,
  },

  // Equity (Balance Sheet)
  {
    code: 'GRP-EQ-CAP',
    name: 'Share Capital & Owner Equity',
    statement: 'balance_sheet',
    nature: 'equity',
    isIntercompany: false,
    sortOrder: 300,
  },
  {
    code: 'GRP-EQ-RES',
    name: 'Reserves & Opening Capital',
    statement: 'balance_sheet',
    nature: 'equity',
    isIntercompany: false,
    sortOrder: 310,
  },

  // Income (Profit & Loss)
  {
    code: 'GRP-INC-CONT',
    name: 'Contract & Project Revenue',
    statement: 'pnl',
    nature: 'income',
    isIntercompany: false,
    sortOrder: 400,
  },
  {
    code: 'GRP-INC-IC',
    name: 'Inter-company Income / Recoveries',
    statement: 'pnl',
    nature: 'income',
    isIntercompany: true,
    sortOrder: 410,
  },
  {
    code: 'GRP-INC-OTH',
    name: 'Other Income',
    statement: 'pnl',
    nature: 'income',
    isIntercompany: false,
    sortOrder: 420,
  },

  // Expense (Profit & Loss)
  {
    code: 'GRP-EXP-MAT',
    name: 'Material & Direct Project Costs',
    statement: 'pnl',
    nature: 'expense',
    isIntercompany: false,
    sortOrder: 500,
  },
  {
    code: 'GRP-EXP-LAB',
    name: 'Labour & Subcontractor Costs',
    statement: 'pnl',
    nature: 'expense',
    isIntercompany: false,
    sortOrder: 510,
  },
  {
    code: 'GRP-EXP-EQP',
    name: 'Plant & Equipment Costs',
    statement: 'pnl',
    nature: 'expense',
    isIntercompany: false,
    sortOrder: 520,
  },
  {
    code: 'GRP-EXP-OPS',
    name: 'Operating & Office Expenses',
    statement: 'pnl',
    nature: 'expense',
    isIntercompany: false,
    sortOrder: 530,
  },
  {
    code: 'GRP-EXP-IC',
    name: 'Inter-company Expenses / Charges',
    statement: 'pnl',
    nature: 'expense',
    isIntercompany: true,
    sortOrder: 540,
  },
  {
    code: 'GRP-EXP-FIN',
    name: 'Finance & Depreciation Costs',
    statement: 'pnl',
    nature: 'expense',
    isIntercompany: false,
    sortOrder: 550,
  },
] as const;

export interface CreateGroupReportLineInput {
  code: string;
  name: string;
  nature: LedgerNature;
  statement?: GroupReportStatement;
  isIntercompany?: boolean;
  sortOrder?: number;
}

export interface NormalizedGroupReportLineInput {
  code: string;
  name: string;
  nature: LedgerNature;
  statement: GroupReportStatement;
  isIntercompany: boolean;
  sortOrder: number | undefined;
}

export type GroupReportLineField = 'code' | 'name' | 'nature' | 'statement' | 'sortOrder';

const GROUP_LINE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

export function normalizeGroupLineCode(code: string): string {
  return code.trim().toUpperCase();
}

export function normalizeGroupReportLineInput(input: {
  code: string;
  name: string;
  nature: string;
  statement?: string;
  isIntercompany?: boolean;
  sortOrder?: number;
}): {
  code: string;
  name: string;
  nature: string;
  statement: string;
  isIntercompany: boolean;
  sortOrder: number | undefined;
} {
  const nature = input.nature.trim();
  const statement =
    input.statement !== undefined && input.statement.trim() !== ''
      ? input.statement.trim()
      : isLedgerNature(nature)
        ? expectedStatementForNature(nature)
        : '';

  return {
    code: normalizeGroupLineCode(input.code),
    name: input.name.trim(),
    nature,
    statement,
    isIntercompany: Boolean(input.isIntercompany),
    sortOrder: input.sortOrder,
  };
}

export function validateGroupReportLineInput(input: {
  code: string;
  name: string;
  nature: string;
  statement?: string;
  isIntercompany?: boolean;
  sortOrder?: number;
}): Partial<Record<GroupReportLineField, string>> {
  const normalized = normalizeGroupReportLineInput(input);
  const errors: Partial<Record<GroupReportLineField, string>> = {};

  if (!normalized.code) {
    errors.code = 'Enter a unique group line code.';
  } else if (normalized.code.length < 2 || normalized.code.length > 40) {
    errors.code = 'Code must be between 2 and 40 characters.';
  } else if (!GROUP_LINE_CODE_PATTERN.test(normalized.code)) {
    errors.code = 'Use letters, numbers, hyphens, or underscores only (e.g. GRP-EXP-SITE).';
  }

  if (!normalized.name) {
    errors.name = 'Enter a group line name.';
  } else if (normalized.name.length > 120) {
    errors.name = 'Use at most 120 characters.';
  }

  if (!isLedgerNature(normalized.nature)) {
    errors.nature = 'Choose a valid ledger nature.';
  } else {
    const expectedStatement = expectedStatementForNature(normalized.nature);
    if (!isGroupReportStatement(normalized.statement)) {
      errors.statement = 'Choose Profit & Loss or Balance Sheet.';
    } else if (normalized.statement !== expectedStatement) {
      errors.statement = `${natureLabel(normalized.nature)} lines must belong to ${groupReportStatementLabel(expectedStatement)}.`;
    }
  }

  if (normalized.sortOrder !== undefined) {
    if (
      !Number.isSafeInteger(normalized.sortOrder) ||
      normalized.sortOrder < 0 ||
      normalized.sortOrder > 1_000_000
    ) {
      errors.sortOrder = 'Sort order must be a whole number from 0 to 1,000,000.';
    }
  }

  return errors;
}

const NATURE_SORT_BASE: Record<LedgerNature, number> = {
  asset: 100,
  liability: 200,
  equity: 300,
  income: 400,
  expense: 500,
};

export function nextSortOrderForNature(
  nature: LedgerNature,
  existingLines: readonly Pick<GroupReportLine, 'nature' | 'sortOrder'>[],
): number {
  const sameNature = existingLines.filter((line) => line.nature === nature);
  if (sameNature.length === 0) return NATURE_SORT_BASE[nature];
  const maxOrder = Math.max(...sameNature.map((line) => line.sortOrder));
  return maxOrder + 10;
}

export interface GroupCompanySummary {
  id: string;
  code: string;
  legalName: string;
  status: CompanyStatus;
}

export interface GroupLedgerInfo {
  id: string;
  name: string;
  nature: LedgerNature;
  groupId?: string;
  groupName?: string;
  balancePaise?: number;
}

export interface LedgerMappingUpdateInput {
  companyId: string;
  ledgerId: string;
  groupLineId: string | null;
}

export interface PersistedLedgerMapping {
  companyId: string;
  ledgerId: string;
  groupLineId: string;
}

export interface CompanyLedgerMappingRow {
  id: string;
  companyId: string;
  companyCode: string;
  companyName: string;
  ledgerId: string;
  ledgerName: string;
  groupId: string;
  groupName: string;
  nature: LedgerNature;
  balancePaise: number;
  groupLineId: string | null;
  groupLineCode: string | null;
  groupLineName: string | null;
  groupLineIsIntercompany: boolean;
  updatedAt: string | null;
}

export interface UnmappedGroupLedger {
  companyId: string;
  companyCode: string;
  companyName: string;
  ledgerId: string;
  ledgerName: string;
  nature: LedgerNature;
  groupName: string;
}

export interface ConsolidationReadiness {
  ready: boolean;
  totalLedgers: number;
  mappedCount: number;
  unmappedCount: number;
  unmappedLedgers: UnmappedGroupLedger[];
}

export interface GroupAccountMappingsResponse {
  companies: GroupCompanySummary[];
  selectedCompanyIds: string[];
  groupLines: GroupReportLine[];
  companyLedgers: CompanyLedgerMappingRow[];
  readiness: ConsolidationReadiness;
}

export interface ConsolidationCheckResponse {
  ready: boolean;
  selectedCompanyIds: string[];
  companies: GroupCompanySummary[];
  readiness: ConsolidationReadiness;
  groupLines: GroupReportLine[];
}

export interface GroupMappingValidationError {
  index: number;
  companyId: string;
  ledgerId: string;
  code: 'VALIDATION_FAILED' | 'CONFLICT';
  message: string;
}

export interface ValidateLedgerMappingsResult {
  valid: boolean;
  errors: GroupMappingValidationError[];
}

export function validateLedgerMappings(params: {
  ledgersByCompany: ReadonlyMap<string, readonly GroupLedgerInfo[]>;
  mappings: readonly LedgerMappingUpdateInput[];
  groupLines: readonly GroupReportLine[];
}): ValidateLedgerMappingsResult {
  const { ledgersByCompany, mappings, groupLines } = params;
  const lineById = new Map(groupLines.map((line) => [line.id, line]));
  const ledgerLookupByCompany = new Map<string, Map<string, GroupLedgerInfo>>();
  for (const [companyId, companyLedgers] of ledgersByCompany.entries()) {
    ledgerLookupByCompany.set(
      companyId,
      new Map(companyLedgers.map((ledger) => [ledger.id, ledger])),
    );
  }

  const seenKeys = new Set<string>();
  const errors: GroupMappingValidationError[] = [];

  for (let index = 0; index < mappings.length; index++) {
    const item = mappings[index]!;
    const key = `${item.companyId}:${item.ledgerId}`;
    if (seenKeys.has(key)) {
      errors.push({
        index,
        companyId: item.companyId,
        ledgerId: item.ledgerId,
        code: 'CONFLICT',
        message: 'Duplicate mapping update for the same company ledger.',
      });
      continue;
    }
    seenKeys.add(key);

    const companyMap = ledgerLookupByCompany.get(item.companyId);
    if (!companyMap) {
      errors.push({
        index,
        companyId: item.companyId,
        ledgerId: item.ledgerId,
        code: 'VALIDATION_FAILED',
        message: 'Selected company was not found.',
      });
      continue;
    }

    const ledger = companyMap.get(item.ledgerId);
    if (!ledger) {
      errors.push({
        index,
        companyId: item.companyId,
        ledgerId: item.ledgerId,
        code: 'VALIDATION_FAILED',
        message: 'Ledger does not belong to the specified company.',
      });
      continue;
    }

    if (item.groupLineId === null) continue;

    const line = lineById.get(item.groupLineId);
    if (!line) {
      errors.push({
        index,
        companyId: item.companyId,
        ledgerId: item.ledgerId,
        code: 'VALIDATION_FAILED',
        message: `Group report line not found for "${ledger.name}".`,
      });
      continue;
    }
    if (!line.active) {
      errors.push({
        index,
        companyId: item.companyId,
        ledgerId: item.ledgerId,
        code: 'CONFLICT',
        message: `Group report line "${line.name}" is inactive.`,
      });
      continue;
    }
    if (ledger.nature !== line.nature) {
      errors.push({
        index,
        companyId: item.companyId,
        ledgerId: item.ledgerId,
        code: 'VALIDATION_FAILED',
        message: `Cannot map ${natureLabel(ledger.nature).toLowerCase()} ledger "${ledger.name}" to ${natureLabel(line.nature).toLowerCase()} group line "${line.name}".`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function compareUnmapped(a: UnmappedGroupLedger, b: UnmappedGroupLedger): number {
  const companyDiff = a.companyName.localeCompare(b.companyName, 'en-IN', { sensitivity: 'base' });
  if (companyDiff !== 0) return companyDiff;
  const codeDiff = a.companyCode.localeCompare(b.companyCode, 'en-IN', { sensitivity: 'base' });
  if (codeDiff !== 0) return codeDiff;
  const ledgerDiff = a.ledgerName.localeCompare(b.ledgerName, 'en-IN', { sensitivity: 'base' });
  if (ledgerDiff !== 0) return ledgerDiff;
  return a.ledgerId.localeCompare(b.ledgerId);
}

export function checkConsolidationReadiness(params: {
  companies: readonly GroupCompanySummary[];
  ledgersByCompany: ReadonlyMap<string, readonly GroupLedgerInfo[]>;
  mappings: readonly PersistedLedgerMapping[];
  groupLines: readonly GroupReportLine[];
}): ConsolidationReadiness {
  const { companies, ledgersByCompany, mappings, groupLines } = params;
  const lineById = new Map(groupLines.map((line) => [line.id, line]));
  const mappingByKey = new Map(
    mappings.map((mapping) => [`${mapping.companyId}:${mapping.ledgerId}`, mapping.groupLineId]),
  );

  let totalLedgers = 0;
  const unmappedLedgers: UnmappedGroupLedger[] = [];

  for (const company of companies) {
    const companyLedgers = ledgersByCompany.get(company.id) ?? [];
    for (const ledger of companyLedgers) {
      totalLedgers += 1;
      const mappedLineId = mappingByKey.get(`${company.id}:${ledger.id}`);
      const mappedLine = mappedLineId ? lineById.get(mappedLineId) : undefined;
      const isValidMapping =
        mappedLine !== undefined && mappedLine.active && mappedLine.nature === ledger.nature;
      if (!isValidMapping) {
        unmappedLedgers.push({
          companyId: company.id,
          companyCode: company.code,
          companyName: company.legalName,
          ledgerId: ledger.id,
          ledgerName: ledger.name,
          nature: ledger.nature,
          groupName: ledger.groupName ?? '',
        });
      }
    }
  }

  unmappedLedgers.sort(compareUnmapped);
  const unmappedCount = unmappedLedgers.length;

  return {
    ready: unmappedCount === 0,
    totalLedgers,
    mappedCount: totalLedgers - unmappedCount,
    unmappedCount,
    unmappedLedgers,
  };
}
