import { gstinCheckCharacter } from './india';
import { isLedgerNature, type LedgerNature } from './ledger';
import { formatPaise, rupeesToPaise } from './money';
import {
  PARTY_TYPES,
  isPartyType,
  normalizePartyInput,
  validateParty,
  type PartyInput,
  type PartyType,
} from './party';
import {
  PROJECT_COST_CATEGORIES,
  PROJECT_STATUSES,
  isProjectStatus,
  normalizeProjectBudgets,
  normalizeProjectInput,
  validateProject,
  type ProjectCategoryBudgets,
  type ProjectStatus,
} from './project';
import type { TrialBalance } from './opening-balance';
import type { ExportFilePayload } from './report-export';
import {
  buildXlsx,
  decodeUtf8,
  encodeUtf8,
  parseXlsx,
  serializeCsv,
  type ParseXlsxOptions,
  type SpreadsheetCell,
} from './spreadsheet';
import { normalizeTdsSectionCode } from './tds';
import { isTdsSection } from './bill';
import { VOUCHER_TYPES, isVoucherType, type VoucherType } from './voucher';

export const MIGRATION_SOURCE_FORMATS = ['excel_workbook', 'tally_xml'] as const;
export type MigrationSourceFormat = (typeof MIGRATION_SOURCE_FORMATS)[number];

export const isMigrationSourceFormat = (value: unknown): value is MigrationSourceFormat =>
  typeof value === 'string' && (MIGRATION_SOURCE_FORMATS as readonly string[]).includes(value);

export const MIGRATION_SOURCE_FORMAT_LABELS: Record<MigrationSourceFormat, string> = {
  excel_workbook: 'Excel / CSV workbook (.xlsx)',
  tally_xml: 'Tally XML export (.xml)',
};

export interface MigrationLedgerSpec {
  name: string;
  groupName: string;
  nature: LedgerNature;
  defaultTaxCode: string | null;
}

export interface MigrationNormalizedLedger {
  name: string;
  groupId: string;
  groupName: string;
  nature: LedgerNature;
  defaultTaxCodeId: string | null;
  existingLedgerId: string | null;
}

export interface MigrationNormalizedParty {
  input: PartyInput;
  active: boolean;
  existingPartyId: string | null;
}

export interface MigrationNormalizedProject {
  code: string;
  name: string;
  status: ProjectStatus;
  clientId: string | null;
  clientCode: string | null;
  location: string;
  managerUserId: string | null;
  contractValuePaise: number;
  startDate: string | null;
  endDate: string | null;
  notes: string;
  budgets: ProjectCategoryBudgets;
  existingProjectId: string | null;
}

export interface MigrationOpeningRow {
  rowNo: number;
  ledgerName: string;
  ledgerId: string | null;
  projectCode: string | null;
  projectId: string | null;
  debitPaise: number;
  creditPaise: number;
}

export interface MigrationVoucherLineSpec {
  ledgerName: string;
  ledgerId: string | null;
  debitPaise: number;
  creditPaise: number;
  projectCode: string | null;
  projectId: string | null;
  partyCode: string | null;
  partyId: string | null;
}

export interface MigrationVoucherSpec {
  voucherRef: string;
  type: VoucherType;
  voucherDate: string;
  narration: string;
  lines: MigrationVoucherLineSpec[];
}

export interface MigrationSourceLedgerTotal {
  ledgerName: string;
  groupName: string;
  nature: LedgerNature;
  openingDebitPaise: number;
  openingCreditPaise: number;
  openingPaise: number;
  periodDebitPaise: number;
  periodCreditPaise: number;
  closingDebitPaise: number;
  closingCreditPaise: number;
  closingPaise: number;
}

export interface MigrationSourceSummary {
  totalLedgers: number;
  newLedgersCount: number;
  existingLedgersMatched: number;
  newPartiesCount: number;
  existingPartiesMatched: number;
  newProjectsCount: number;
  existingProjectsMatched: number;
  openingRowsCount: number;
  vouchersCount: number;
  openingDebitPaise: number;
  openingCreditPaise: number;
  periodDebitPaise: number;
  periodCreditPaise: number;
  closingDebitPaise: number;
  closingCreditPaise: number;
  ledgerTotals: MigrationSourceLedgerTotal[];
}

export interface MigrationIssue {
  section:
    'ledger' | 'party' | 'project' | 'opening_balance' | 'voucher' | 'source_totals' | 'general';
  rowRef: string;
  message: string;
}

export interface MigrationPreviewRow {
  id: string;
  section: string;
  reference: string;
  detail: string;
  debitPaise: number;
  creditPaise: number;
  status: 'Create' | 'Link existing' | 'Post' | 'Error';
}

export interface MigrationPreviewResult {
  format: MigrationSourceFormat;
  fileName: string;
  financialYearId: string;
  financialYearLabel: string;
  valid: boolean;
  issues: MigrationIssue[];
  summary: MigrationSourceSummary;
  ledgers: MigrationNormalizedLedger[];
  parties: MigrationNormalizedParty[];
  projects: MigrationNormalizedProject[];
  openingBalances: MigrationOpeningRow[];
  vouchers: MigrationVoucherSpec[];
  previewRows: MigrationPreviewRow[];
}

export interface MigrationBatchSummary {
  id: string;
  companyId: string;
  financialYearId: string;
  financialYearLabel: string;
  sourceFormat: MigrationSourceFormat;
  sourceFileName: string;
  importedLedgersCount: number;
  importedPartiesCount: number;
  importedProjectsCount: number;
  importedOpeningRowsCount: number;
  importedVouchersCount: number;
  reconciled: boolean;
  createdAt: string;
}

export interface MigrationReconciliationRow {
  id: string;
  ledgerId: string | null;
  ledgerName: string;
  groupName: string;
  nature: LedgerNature;
  sourceOpeningPaise: number;
  targetOpeningPaise: number;
  sourceDebitPaise: number;
  targetDebitPaise: number;
  sourceCreditPaise: number;
  targetCreditPaise: number;
  sourceClosingPaise: number;
  targetClosingPaise: number;
  variancePaise: number;
  matched: boolean;
}

export interface MigrationReconciliationReport {
  batchId: string;
  companyId: string;
  financialYearId: string;
  financialYearLabel: string;
  sourceFormat: MigrationSourceFormat;
  sourceFileName: string;
  committedAt: string;
  reconciled: boolean;
  mismatchedCount: number;
  totalVariancePaise: number;
  sourceOpeningDebitPaise: number;
  targetOpeningDebitPaise: number;
  sourceOpeningCreditPaise: number;
  targetOpeningCreditPaise: number;
  sourcePeriodDebitPaise: number;
  targetPeriodDebitPaise: number;
  sourcePeriodCreditPaise: number;
  targetPeriodCreditPaise: number;
  sourceClosingDebitPaise: number;
  targetClosingDebitPaise: number;
  sourceClosingCreditPaise: number;
  targetClosingCreditPaise: number;
  rows: MigrationReconciliationRow[];
}

export interface MigrationCompanyContext {
  financialYear: {
    id: string;
    label: string;
    startDate: string;
    endDate: string;
    status: 'open' | 'closed';
  } | null;
  openPeriods: readonly { id: string; startDate: string; endDate: string; status: string }[];
  ledgerGroups: readonly {
    id: string;
    name: string;
    nature: LedgerNature;
    isPrimary: boolean;
  }[];
  existingLedgers: readonly { id: string; name: string; nature: LedgerNature; groupName: string }[];
  existingParties: readonly { id: string; code: string; name: string; type: PartyType }[];
  existingProjects: readonly { id: string; code: string; name: string }[];
  taxCodes: readonly { id: string; code: string; name: string; active: boolean }[];
  tdsSections: readonly { section: string; active: boolean }[];
  companyPeople: readonly { userId: string; email: string; displayName: string }[];
  canCreateProjects?: boolean;
}

const TALLY_GROUP_ALIASES: Record<string, string> = {
  'capital account': 'Share Capital',
  'capital accounts': 'Share Capital',
  'share capital': 'Share Capital',
  'reserves & surplus': 'Reserves and Surplus',
  'reserves and surplus': 'Reserves and Surplus',
  'bank accounts': 'Bank Accounts',
  'bank occ a/c': 'Secured Loans',
  'bank od a/c': 'Secured Loans',
  'cash-in-hand': 'Cash-in-Hand',
  'cash in hand': 'Cash-in-Hand',
  'sundry debtors': 'Sundry Debtors',
  'accounts receivable': 'Sundry Debtors',
  'sundry creditors': 'Sundry Creditors',
  'accounts payable': 'Sundry Creditors',
  'duties & taxes': 'Duties and Taxes',
  'duties and taxes': 'Duties and Taxes',
  'deposits (asset)': 'Deposits and Advances',
  'loans & advances (asset)': 'Deposits and Advances',
  'current assets': 'Current Assets',
  'current liabilities': 'Current Liabilities',
  'fixed assets': 'Fixed Assets',
  'loans (liability)': 'Loans (Liability)',
  'secured loans': 'Secured Loans',
  'unsecured loans': 'Unsecured Loans',
  'sales accounts': 'Contract Revenue',
  'contract revenue': 'Contract Revenue',
  'direct incomes': 'Contract Revenue',
  'indirect incomes': 'Other Income',
  'other income': 'Other Income',
  'purchase accounts': 'Materials Consumed',
  'materials consumed': 'Materials Consumed',
  'direct expenses': 'Direct Expenses',
  'construction expenses': 'Direct Expenses',
  'subcontractor charges': 'Subcontractor Charges',
  'labour charges': 'Labour Charges',
  'equipment hire': 'Equipment Hire',
  'site expenses': 'Site Expenses',
  'indirect expenses': 'Indirect Expenses',
  'administrative expenses': 'Administrative Expenses',
  'employee costs': 'Employee Costs',
  'finance costs': 'Finance Costs',
  depreciation: 'Depreciation',
  'stock-in-hand': 'Stock-in-Hand',
};

export function normalizeTallyGroupAlias(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  return TALLY_GROUP_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}

function normKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function parseMoneyCell(raw: string): number | null {
  const cleaned = raw.trim().replace(/[₹,\s]/g, '');
  if (!cleaned) return 0;
  const numeric = Number(cleaned);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return rupeesToPaise(cleaned);
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function xmlAttr(tagAttrs: string, attrName: string): string | null {
  const pattern = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tagAttrs);
  return match ? decodeXmlEntities((match[1] ?? match[2] ?? '').trim()) : null;
}

function xmlTagText(block: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = pattern.exec(block);
  return match ? decodeXmlEntities(match[1]!.trim()) : null;
}

function xmlAllBlocks(xml: string, tagName: string): { attrs: string; body: string }[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<${escaped}(\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'gi');
  const out: { attrs: string; body: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    out.push({ attrs: match[1] ?? '', body: match[2] ?? '' });
  }
  return out;
}

function normalizeTallyDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  return null;
}

function parseTallySignedAmount(
  amountText: string | null,
  deemedPositiveText: string | null,
): { debitPaise: number; creditPaise: number } | null {
  if (!amountText) return { debitPaise: 0, creditPaise: 0 };
  const raw = amountText.trim().replace(/,/g, '');
  if (!raw) return { debitPaise: 0, creditPaise: 0 };
  const drSuffix = /\bdr$/i.test(raw);
  const crSuffix = /\bcr$/i.test(raw);
  const numPart = raw.replace(/\s*(dr|cr)$/i, '').trim();
  const parsed = Number(numPart);
  if (!Number.isFinite(parsed)) return null;
  const absPaise = rupeesToPaise(Math.abs(parsed).toFixed(2));
  if (absPaise === null) return null;
  if (absPaise === 0) return { debitPaise: 0, creditPaise: 0 };

  if (drSuffix) return { debitPaise: absPaise, creditPaise: 0 };
  if (crSuffix) return { debitPaise: 0, creditPaise: absPaise };
  if (deemedPositiveText) {
    const isDebit = /^yes$/i.test(deemedPositiveText.trim());
    return isDebit
      ? { debitPaise: absPaise, creditPaise: 0 }
      : { debitPaise: 0, creditPaise: absPaise };
  }
  // Tally convention: negative numbers indicate debit, positive numbers indicate credit.
  return parsed < 0
    ? { debitPaise: absPaise, creditPaise: 0 }
    : { debitPaise: 0, creditPaise: absPaise };
}

function inferNatureFromGroupName(groupName: string): LedgerNature {
  const lower = normalizeTallyGroupAlias(groupName).toLowerCase();
  if (
    lower.includes('asset') ||
    lower.includes('bank') ||
    lower.includes('cash') ||
    lower.includes('debtor') ||
    lower.includes('stock') ||
    lower.includes('receivable') ||
    lower.includes('deposit') ||
    lower.includes('unbilled')
  ) {
    return 'asset';
  }
  if (lower.includes('capital') || lower.includes('equity') || lower.includes('reserve')) {
    return 'equity';
  }
  if (lower.includes('revenue') || lower.includes('income') || lower.includes('sales')) {
    return 'income';
  }
  if (
    lower.includes('expense') ||
    lower.includes('cost') ||
    lower.includes('material') ||
    lower.includes('labour') ||
    lower.includes('subcontractor') ||
    lower.includes('equipment') ||
    lower.includes('site') ||
    lower.includes('depreciation')
  ) {
    return 'expense';
  }
  return 'liability';
}

function mapVoucherType(raw: string): VoucherType | null {
  const lower = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (isVoucherType(lower)) return lower;
  if (lower.includes('journal') || lower === 'jv') return 'journal';
  if (lower.includes('payment')) return 'payment';
  if (lower.includes('receipt')) return 'receipt';
  if (lower.includes('contra')) return 'journal';
  if (lower.includes('debit_note') || lower.includes('debitnote')) return 'journal';
  if (lower.includes('credit_note') || lower.includes('creditnote')) return 'journal';
  if (lower.includes('sales') || lower.includes('invoice')) return 'journal';
  if (lower.includes('purchase')) return 'journal';
  return null;
}

interface ParsedMigrationRaw {
  ledgers: {
    rowRef: string;
    name: string;
    groupName: string;
    nature: LedgerNature | null;
    defaultTaxCode: string | null;
  }[];
  parties: {
    rowRef: string;
    cells: Record<string, string>;
  }[];
  projects: {
    rowRef: string;
    cells: Record<string, string>;
  }[];
  openingBalances: {
    rowRef: string;
    ledgerName: string;
    projectCode: string;
    debitText: string;
    creditText: string;
    explicitDebitPaise?: number;
    explicitCreditPaise?: number;
  }[];
  vouchers: {
    rowRef: string;
    voucherRef: string;
    typeText: string;
    dateText: string;
    narration: string;
    lines: {
      rowRef: string;
      ledgerName: string;
      debitPaise: number | null;
      creditPaise: number | null;
      projectCode: string;
      partyCode: string;
    }[];
  }[];
  expectedSourceTotals: {
    rowRef: string;
    ledgerName: string;
    closingDebitPaise: number | null;
    closingCreditPaise: number | null;
  }[];
}

export function parseTallyXmlMigration(xmlInput: string | Uint8Array): ParsedMigrationRaw {
  const xml = typeof xmlInput === 'string' ? xmlInput : decodeUtf8(xmlInput);
  if (!/<(?:ENVELOPE|TALLYMESSAGE|LEDGER|VOUCHER)/i.test(xml)) {
    throw new Error('File does not look like a Tally XML export (<ENVELOPE> / <TALLYMESSAGE>).');
  }

  const parsed: ParsedMigrationRaw = {
    ledgers: [],
    parties: [],
    projects: [],
    openingBalances: [],
    vouchers: [],
    expectedSourceTotals: [],
  };

  // Optional cost centres -> projects
  const costCentres = xmlAllBlocks(xml, 'COSTCENTRE');
  costCentres.forEach((cc, idx) => {
    const name = xmlAttr(cc.attrs, 'NAME') ?? xmlTagText(cc.body, 'NAME') ?? '';
    const code =
      xmlTagText(cc.body, 'CODE') ??
      name
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .slice(0, 20);
    if (!name.trim()) return;
    parsed.projects.push({
      rowRef: `COSTCENTRE#${idx + 1}`,
      cells: {
        code,
        name: name.trim(),
        status: xmlTagText(cc.body, 'STATUS') ?? 'active',
        contract_value: xmlTagText(cc.body, 'CONTRACTVALUE') ?? '0',
        start_date: normalizeTallyDate(xmlTagText(cc.body, 'STARTDATE') ?? '') ?? '',
        location: xmlTagText(cc.body, 'LOCATION') ?? '',
        notes: xmlTagText(cc.body, 'NARRATION') ?? '',
      },
    });
  });

  const ledgerBlocks = xmlAllBlocks(xml, 'LEDGER');
  ledgerBlocks.forEach((block, idx) => {
    const name = (xmlAttr(block.attrs, 'NAME') ?? xmlTagText(block.body, 'NAME') ?? '').trim();
    if (!name) return;
    const rawParent = (xmlTagText(block.body, 'PARENT') ?? 'Current Assets').trim();
    const groupName = normalizeTallyGroupAlias(rawParent);
    const natureAttr = xmlTagText(block.body, 'NATURE');
    const nature =
      natureAttr && isLedgerNature(natureAttr.toLowerCase())
        ? (natureAttr.toLowerCase() as LedgerNature)
        : null;

    parsed.ledgers.push({
      rowRef: `LEDGER#${idx + 1}`,
      name,
      groupName,
      nature,
      defaultTaxCode: xmlTagText(block.body, 'TAXCODE'),
    });

    const partyCode = xmlTagText(block.body, 'PARTYCODE');
    const gstin = xmlTagText(block.body, 'PARTYGSTIN') ?? xmlTagText(block.body, 'GSTIN');
    const pan = xmlTagText(block.body, 'INCOMETAXNUMBER');
    const isDebtor = normKey(groupName) === 'sundry debtors';
    const isCreditor = normKey(groupName) === 'sundry creditors';
    if (partyCode || gstin || pan || isDebtor || isCreditor) {
      const code =
        partyCode?.trim() || `${isCreditor ? 'SUP' : 'CUS'}-${String(idx + 1).padStart(3, '0')}`;
      parsed.parties.push({
        rowRef: `LEDGER_PARTY#${idx + 1}`,
        cells: {
          code,
          name,
          type: isCreditor ? 'supplier' : 'customer',
          gstin: gstin ?? '',
          pan: pan ?? '',
          state_code: xmlTagText(block.body, 'STATECODE') ?? (gstin ? gstin.slice(0, 2) : ''),
          contact_name: xmlTagText(block.body, 'LEDGERCONTACT') ?? '',
          phone: xmlTagText(block.body, 'LEDGERPHONE') ?? '',
          email: xmlTagText(block.body, 'EMAIL') ?? '',
          address: xmlTagText(block.body, 'ADDRESS') ?? '',
        },
      });
    }

    const openingText = xmlTagText(block.body, 'OPENINGBALANCE');
    const opening = parseTallySignedAmount(openingText, null);
    if (opening === null) {
      parsed.openingBalances.push({
        rowRef: `LEDGER_OB#${idx + 1}`,
        ledgerName: name,
        projectCode: '',
        debitText: openingText ?? '',
        creditText: '',
      });
    } else if (opening.debitPaise > 0 || opening.creditPaise > 0) {
      parsed.openingBalances.push({
        rowRef: `LEDGER_OB#${idx + 1}`,
        ledgerName: name,
        projectCode: '',
        debitText: (opening.debitPaise / 100).toFixed(2),
        creditText: (opening.creditPaise / 100).toFixed(2),
        explicitDebitPaise: opening.debitPaise,
        explicitCreditPaise: opening.creditPaise,
      });
    }
  });

  const voucherBlocks = xmlAllBlocks(xml, 'VOUCHER');
  voucherBlocks.forEach((vBlock, vIdx) => {
    const vchType =
      xmlTagText(vBlock.body, 'VOUCHERTYPENAME') ?? xmlAttr(vBlock.attrs, 'VCHTYPE') ?? 'Journal';
    const voucherRef =
      xmlTagText(vBlock.body, 'VOUCHERNUMBER') ?? `TALLY-${String(vIdx + 1).padStart(4, '0')}`;
    const rawDate = xmlTagText(vBlock.body, 'DATE') ?? '';
    const voucherDate = normalizeTallyDate(rawDate) ?? rawDate;
    const narration = xmlTagText(vBlock.body, 'NARRATION') ?? `Migrated ${vchType} ${voucherRef}`;

    const entryBlocks = [
      ...xmlAllBlocks(vBlock.body, 'ALLLEDGERENTRIES.LIST'),
      ...xmlAllBlocks(vBlock.body, 'LEDGERENTRIES.LIST'),
    ];
    const lines = entryBlocks.map((entry, lIdx) => {
      const ledgerName = (xmlTagText(entry.body, 'LEDGERNAME') ?? '').trim();
      const deemedPositive = xmlTagText(entry.body, 'ISDEEMEDPOSITIVE');
      const amount = parseTallySignedAmount(xmlTagText(entry.body, 'AMOUNT'), deemedPositive);
      const ccAlloc =
        xmlTagText(entry.body, 'COSTCENTRE') ??
        xmlTagText(xmlAllBlocks(entry.body, 'COSTCENTREALLOCATIONS.LIST')[0]?.body ?? '', 'NAME') ??
        '';
      return {
        rowRef: `VOUCHER#${vIdx + 1}:L${lIdx + 1}`,
        ledgerName,
        debitPaise: amount ? amount.debitPaise : null,
        creditPaise: amount ? amount.creditPaise : null,
        projectCode: ccAlloc.trim(),
        partyCode: (xmlTagText(entry.body, 'PARTYCODE') ?? '').trim(),
      };
    });

    parsed.vouchers.push({
      rowRef: `VOUCHER#${vIdx + 1}`,
      voucherRef,
      typeText: vchType,
      dateText: voucherDate,
      narration,
      lines,
    });
  });

  const tbBlocks = xmlAllBlocks(xml, 'TB_LEDGER');
  tbBlocks.forEach((tb, idx) => {
    const ledgerName = (
      xmlAttr(tb.attrs, 'NAME') ??
      xmlTagText(tb.body, 'LEDGERNAME') ??
      ''
    ).trim();
    if (!ledgerName) return;
    parsed.expectedSourceTotals.push({
      rowRef: `TB_LEDGER#${idx + 1}`,
      ledgerName,
      closingDebitPaise: parseMoneyCell(xmlTagText(tb.body, 'CLOSINGDEBIT') ?? '0'),
      closingCreditPaise: parseMoneyCell(xmlTagText(tb.body, 'CLOSINGCREDIT') ?? '0'),
    });
  });

  return parsed;
}

function sheetToRowMaps(rows: readonly (readonly string[])[]): Record<string, string>[] {
  if (rows.length < 2) return [];
  const headers = rows[0]!.map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_'),
  );
  const result: Record<string, string>[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.every((cell) => cell.trim() === '')) continue;
    const map: Record<string, string> = {};
    headers.forEach((header, colIdx) => {
      if (header) map[header] = (row[colIdx] ?? '').trim();
    });
    result.push(map);
  }
  return result;
}

export function parseExcelWorkbookMigration(
  xlsxBytes: Uint8Array,
  xlsxOptions?: ParseXlsxOptions,
): ParsedMigrationRaw {
  const workbook = parseXlsx(xlsxBytes, xlsxOptions);
  const parsed: ParsedMigrationRaw = {
    ledgers: [],
    parties: [],
    projects: [],
    openingBalances: [],
    vouchers: [],
    expectedSourceTotals: [],
  };

  for (const sheet of workbook.sheets) {
    const key = sheet.name
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
    const maps = sheetToRowMaps(sheet.rows);

    if (key === 'ledgers' || key === 'coa' || key === 'chartofaccounts') {
      maps.forEach((row, idx) => {
        const name = (row.name ?? row.ledger_name ?? row.ledger ?? '').trim();
        if (!name) return;
        const rawGroup = (row.group_name ?? row.group ?? row.parent ?? 'Current Assets').trim();
        const rawNature = (row.nature ?? '').trim().toLowerCase();
        parsed.ledgers.push({
          rowRef: `${sheet.name}!R${idx + 2}`,
          name,
          groupName: normalizeTallyGroupAlias(rawGroup),
          nature: isLedgerNature(rawNature) ? rawNature : null,
          defaultTaxCode: row.default_tax_code?.trim() || null,
        });
      });
    } else if (key === 'parties' || key === 'vendorsandclients') {
      maps.forEach((row, idx) => {
        parsed.parties.push({
          rowRef: `${sheet.name}!R${idx + 2}`,
          cells: row,
        });
      });
    } else if (key === 'projects' || key === 'sites') {
      maps.forEach((row, idx) => {
        parsed.projects.push({
          rowRef: `${sheet.name}!R${idx + 2}`,
          cells: row,
        });
      });
    } else if (key === 'openingbalances' || key === 'openingbalance' || key === 'opening') {
      maps.forEach((row, idx) => {
        const ledgerName = (row.ledger_name ?? row.ledger ?? '').trim();
        if (!ledgerName) return;
        parsed.openingBalances.push({
          rowRef: `${sheet.name}!R${idx + 2}`,
          ledgerName,
          projectCode: (row.project_code ?? row.project ?? '').trim(),
          debitText: row.debit ?? '0',
          creditText: row.credit ?? '0',
        });
      });
    } else if (key === 'historicalvouchers' || key === 'vouchers' || key === 'transactions') {
      const grouped = new Map<string, ParsedMigrationRaw['vouchers'][number]>();
      maps.forEach((row, idx) => {
        const voucherRef = (
          row.voucher_ref ??
          row.voucher_number ??
          row.ref ??
          `ROW-${idx + 2}`
        ).trim();
        const typeText = (row.type ?? row.voucher_type ?? 'journal').trim();
        const dateText = (row.date ?? row.voucher_date ?? '').trim();
        const narration = (row.narration ?? `Migrated ${voucherRef}`).trim();
        const ledgerName = (row.ledger_name ?? row.ledger ?? '').trim();
        const debitPaise = parseMoneyCell(row.debit ?? '0');
        const creditPaise = parseMoneyCell(row.credit ?? '0');
        const line = {
          rowRef: `${sheet.name}!R${idx + 2}`,
          ledgerName,
          debitPaise,
          creditPaise,
          projectCode: (row.project_code ?? row.project ?? '').trim(),
          partyCode: (row.party_code ?? row.party ?? '').trim(),
        };
        const existing = grouped.get(voucherRef);
        if (existing) {
          existing.lines.push(line);
        } else {
          grouped.set(voucherRef, {
            rowRef: `${sheet.name}!R${idx + 2}`,
            voucherRef,
            typeText,
            dateText,
            narration,
            lines: [line],
          });
        }
      });
      parsed.vouchers.push(...grouped.values());
    } else if (key === 'sourcetotals' || key === 'trialbalance' || key === 'reconciliation') {
      maps.forEach((row, idx) => {
        const ledgerName = (row.ledger_name ?? row.ledger ?? '').trim();
        if (!ledgerName) return;
        parsed.expectedSourceTotals.push({
          rowRef: `${sheet.name}!R${idx + 2}`,
          ledgerName,
          closingDebitPaise: parseMoneyCell(row.closing_debit ?? row.debit ?? '0'),
          closingCreditPaise: parseMoneyCell(row.closing_credit ?? row.credit ?? '0'),
        });
      });
    }
  }

  return parsed;
}

export function parseAndValidateDataMigration(input: {
  format: MigrationSourceFormat;
  fileName: string;
  bytes: Uint8Array;
  context: MigrationCompanyContext;
  xlsxOptions?: ParseXlsxOptions;
}): MigrationPreviewResult {
  const { format, fileName, bytes, context } = input;
  const issues: MigrationIssue[] = [];

  if (!context.financialYear) {
    issues.push({
      section: 'general',
      rowRef: '-',
      message: 'Company does not have an active financial year configured.',
    });
  } else if (context.financialYear.status === 'closed') {
    issues.push({
      section: 'general',
      rowRef: '-',
      message: `Financial year ${context.financialYear.label} is closed.`,
    });
  }

  let raw: ParsedMigrationRaw = {
    ledgers: [],
    parties: [],
    projects: [],
    openingBalances: [],
    vouchers: [],
    expectedSourceTotals: [],
  };

  try {
    raw =
      format === 'tally_xml'
        ? parseTallyXmlMigration(bytes)
        : parseExcelWorkbookMigration(bytes, input.xlsxOptions);
  } catch (err) {
    issues.push({
      section: 'general',
      rowRef: '-',
      message: err instanceof Error ? err.message : 'Unable to read migration file.',
    });
  }

  const groupByName = new Map(context.ledgerGroups.map((g) => [normKey(g.name), g]));
  const primaryGroupByNature = new Map(
    context.ledgerGroups.filter((g) => g.isPrimary).map((g) => [g.nature, g]),
  );
  const taxByCode = new Map(context.taxCodes.map((tc) => [normKey(tc.code), tc]));
  const activeTdsSet = new Set(
    context.tdsSections.filter((t) => t.active).map((t) => t.section.toUpperCase()),
  );
  const personByEmail = new Map(context.companyPeople.map((p) => [p.email.toLowerCase(), p]));

  const ledgerLookup = new Map<
    string,
    { id: string | null; name: string; groupName: string; nature: LedgerNature }
  >();
  for (const existing of context.existingLedgers) {
    ledgerLookup.set(normKey(existing.name), {
      id: existing.id,
      name: existing.name,
      groupName: existing.groupName,
      nature: existing.nature,
    });
  }

  // 1. Ledgers
  const normalizedLedgers: MigrationNormalizedLedger[] = [];
  const seenLedgerKeys = new Set<string>();
  for (const l of raw.ledgers) {
    const key = normKey(l.name);
    if (seenLedgerKeys.has(key)) continue;
    seenLedgerKeys.add(key);

    const existing = ledgerLookup.get(key);
    if (existing) {
      normalizedLedgers.push({
        name: existing.name,
        groupId: '',
        groupName: existing.groupName,
        nature: existing.nature,
        defaultTaxCodeId: null,
        existingLedgerId: existing.id,
      });
      continue;
    }

    const aliasedGroup = normalizeTallyGroupAlias(l.groupName);
    let matchedGroup = groupByName.get(normKey(aliasedGroup));
    if (!matchedGroup) {
      const inferredNature = l.nature ?? inferNatureFromGroupName(aliasedGroup);
      matchedGroup = primaryGroupByNature.get(inferredNature);
    }
    if (!matchedGroup) {
      issues.push({
        section: 'ledger',
        rowRef: l.rowRef,
        message: `Could not resolve ledger group "${l.groupName}" for ledger "${l.name}".`,
      });
      continue;
    }

    let defaultTaxCodeId: string | null = null;
    if (l.defaultTaxCode) {
      const tc = taxByCode.get(normKey(l.defaultTaxCode));
      if (!tc) {
        issues.push({
          section: 'ledger',
          rowRef: l.rowRef,
          message: `Unknown tax code "${l.defaultTaxCode}" for ledger "${l.name}".`,
        });
      } else {
        defaultTaxCodeId = tc.id;
      }
    }

    const entry: MigrationNormalizedLedger = {
      name: l.name,
      groupId: matchedGroup.id,
      groupName: matchedGroup.name,
      nature: matchedGroup.nature,
      defaultTaxCodeId,
      existingLedgerId: null,
    };
    normalizedLedgers.push(entry);
    ledgerLookup.set(key, {
      id: null,
      name: entry.name,
      groupName: entry.groupName,
      nature: entry.nature,
    });
  }

  // 2. Parties
  const existingPartyByCode = new Map(
    context.existingParties.map((p) => [p.code.toUpperCase(), p]),
  );
  const normalizedParties: MigrationNormalizedParty[] = [];
  const partyCodeLookup = new Map<string, string | null>(
    context.existingParties.map((p) => [p.code.toUpperCase(), p.id]),
  );
  const seenPartyCodes = new Set<string>();
  for (const p of raw.parties) {
    const code = (p.cells.code ?? '').trim().toUpperCase();
    const name = (p.cells.name ?? '').trim();
    if (!code || !name) {
      issues.push({
        section: 'party',
        rowRef: p.rowRef,
        message: 'Party row requires both code and name.',
      });
      continue;
    }
    if (seenPartyCodes.has(code)) continue;
    seenPartyCodes.add(code);

    const existing = existingPartyByCode.get(code);
    const rawType = (p.cells.type ?? 'supplier').trim().toLowerCase();
    const partyType: PartyType = isPartyType(rawType) ? rawType : 'supplier';
    if (!isPartyType(rawType)) {
      issues.push({
        section: 'party',
        rowRef: p.rowRef,
        message: `Invalid party type "${rawType}". Use one of: ${PARTY_TYPES.join(', ')}.`,
      });
      continue;
    }

    const creditLimitPaise = parseMoneyCell(p.cells.credit_limit ?? '0') ?? 0;
    const paymentTermsDays = Number.parseInt(p.cells.payment_terms_days ?? '30', 10);
    const tcCode = (p.cells.default_tax_code ?? '').trim();
    const tc = tcCode ? taxByCode.get(normKey(tcCode)) : undefined;
    const tdsRaw = normalizeTdsSectionCode(p.cells.default_tds_section ?? '');
    const defaultTdsSection =
      tdsRaw && isTdsSection(tdsRaw) && activeTdsSet.has(tdsRaw) ? tdsRaw : null;

    const normalized = normalizePartyInput({
      code,
      name,
      type: partyType,
      contactName: p.cells.contact_name ?? '',
      phone: p.cells.phone ?? '',
      email: p.cells.email ?? '',
      address: p.cells.address ?? '',
      stateCode: p.cells.state_code ?? '',
      pincode: p.cells.pincode ?? '',
      pan: p.cells.pan ?? '',
      gstin: p.cells.gstin ?? '',
      paymentTermsDays: Number.isFinite(paymentTermsDays) ? paymentTermsDays : 30,
      creditLimitPaise,
      gradeId: null,
      defaultTaxCodeId: tc?.id ?? null,
      defaultTdsSection,
    });
    const fieldErrors = validateParty(normalized);
    if (!existing && Object.keys(fieldErrors).length > 0) {
      const firstErr = Object.values(fieldErrors)[0]!;
      issues.push({
        section: 'party',
        rowRef: p.rowRef,
        message: `Party ${code}: ${firstErr}`,
      });
      continue;
    }

    normalizedParties.push({
      input: normalized,
      active: (p.cells.active ?? 'true').trim().toLowerCase() !== 'false',
      existingPartyId: existing?.id ?? null,
    });
    if (!partyCodeLookup.has(code)) partyCodeLookup.set(code, existing?.id ?? null);
  }

  // 3. Projects
  const existingProjectByCode = new Map(
    context.existingProjects.map((p) => [p.code.toUpperCase(), p]),
  );
  const projectCodeLookup = new Map<string, string | null>(
    context.existingProjects.map((p) => [p.code.toUpperCase(), p.id]),
  );
  const normalizedProjects: MigrationNormalizedProject[] = [];
  const seenProjectCodes = new Set<string>();
  for (const prj of raw.projects) {
    const code = (prj.cells.code ?? '').trim().toUpperCase();
    const name = (prj.cells.name ?? '').trim();
    if (!code || !name) {
      issues.push({
        section: 'project',
        rowRef: prj.rowRef,
        message: 'Project row requires both code and name.',
      });
      continue;
    }
    if (seenProjectCodes.has(code)) continue;
    seenProjectCodes.add(code);

    const existing = existingProjectByCode.get(code);
    if (!existing && context.canCreateProjects === false) {
      issues.push({
        section: 'project',
        rowRef: prj.rowRef,
        message: `Project ${code} cannot be created because your role lacks project creation permission.`,
      });
      continue;
    }
    const rawStatus = (prj.cells.status ?? 'active').trim().toLowerCase();
    const status: ProjectStatus = isProjectStatus(rawStatus) ? rawStatus : 'active';
    if (!isProjectStatus(rawStatus)) {
      issues.push({
        section: 'project',
        rowRef: prj.rowRef,
        message: `Project ${code} has invalid status "${rawStatus}". Use ${PROJECT_STATUSES.map((s) => s.value).join(', ')}.`,
      });
      continue;
    }

    const clientCode = (prj.cells.client_code ?? '').trim().toUpperCase() || null;
    const managerEmail = (prj.cells.manager_email ?? '').trim().toLowerCase();
    const manager = managerEmail ? personByEmail.get(managerEmail) : undefined;
    const contractValuePaise = parseMoneyCell(prj.cells.contract_value ?? '0') ?? 0;

    const budgets = normalizeProjectBudgets(
      Object.fromEntries(
        PROJECT_COST_CATEGORIES.map(({ value }) => [
          value,
          parseMoneyCell(prj.cells[`budget_${value}`] ?? '0') ?? 0,
        ]),
      ),
    );
    const normalized = normalizeProjectInput({
      code,
      name,
      status,
      clientId: clientCode ? (partyCodeLookup.get(clientCode) ?? null) : null,
      location: prj.cells.location ?? '',
      managerUserId: manager?.userId ?? null,
      contractValuePaise,
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      billingMarkupFixedPaise: 0,
      startDate: prj.cells.start_date?.trim() || null,
      endDate: prj.cells.end_date?.trim() || null,
      notes: prj.cells.notes ?? '',
      budgets,
    });
    if (!existing) {
      const projectErrs = validateProject(normalized);
      if (Object.keys(projectErrs).length > 0) {
        issues.push({
          section: 'project',
          rowRef: prj.rowRef,
          message: `Project ${code}: ${Object.values(projectErrs)[0]}`,
        });
        continue;
      }
    }

    normalizedProjects.push({
      code: normalized.code,
      name: normalized.name,
      status: normalized.status,
      clientId: normalized.clientId,
      clientCode,
      location: normalized.location,
      managerUserId: normalized.managerUserId,
      contractValuePaise: normalized.contractValuePaise,
      startDate: normalized.startDate,
      endDate: normalized.endDate,
      notes: normalized.notes,
      budgets,
      existingProjectId: existing?.id ?? null,
    });
    if (!projectCodeLookup.has(code)) projectCodeLookup.set(code, existing?.id ?? null);
  }

  // 4. Opening balances
  const openingRows: MigrationOpeningRow[] = [];
  let openingDebitTotal = 0;
  let openingCreditTotal = 0;
  raw.openingBalances.forEach((ob, idx) => {
    const ledger = ledgerLookup.get(normKey(ob.ledgerName));
    if (!ledger) {
      issues.push({
        section: 'opening_balance',
        rowRef: ob.rowRef,
        message: `Opening balance references unknown ledger "${ob.ledgerName}".`,
      });
      return;
    }
    const debitPaise = ob.explicitDebitPaise ?? parseMoneyCell(ob.debitText);
    const creditPaise = ob.explicitCreditPaise ?? parseMoneyCell(ob.creditText);
    if (debitPaise === null || creditPaise === null) {
      issues.push({
        section: 'opening_balance',
        rowRef: ob.rowRef,
        message: `Invalid debit or credit amount for opening balance on "${ob.ledgerName}".`,
      });
      return;
    }
    if (debitPaise > 0 && creditPaise > 0) {
      issues.push({
        section: 'opening_balance',
        rowRef: ob.rowRef,
        message: `Opening balance for "${ob.ledgerName}" cannot carry both debit and credit on one row.`,
      });
      return;
    }
    if (debitPaise === 0 && creditPaise === 0) return;

    const projectCode = ob.projectCode.trim().toUpperCase() || null;
    if (projectCode && !projectCodeLookup.has(projectCode)) {
      issues.push({
        section: 'opening_balance',
        rowRef: ob.rowRef,
        message: `Opening balance references unknown project "${projectCode}".`,
      });
      return;
    }

    openingDebitTotal += debitPaise;
    openingCreditTotal += creditPaise;
    openingRows.push({
      rowNo: idx + 1,
      ledgerName: ledger.name,
      ledgerId: ledger.id,
      projectCode,
      projectId: projectCode ? (projectCodeLookup.get(projectCode) ?? null) : null,
      debitPaise,
      creditPaise,
    });
  });

  if (openingRows.length > 0 && openingDebitTotal !== openingCreditTotal) {
    issues.push({
      section: 'opening_balance',
      rowRef: 'Summary',
      message: `Opening balances are out of balance: debit ${formatPaise(openingDebitTotal)} vs credit ${formatPaise(openingCreditTotal)}.`,
    });
  }

  // 5. Historical vouchers
  const normalizedVouchers: MigrationVoucherSpec[] = [];
  for (const v of raw.vouchers) {
    const voucherType = mapVoucherType(v.typeText);
    if (!voucherType) {
      issues.push({
        section: 'voucher',
        rowRef: v.rowRef,
        message: `Unsupported voucher type "${v.typeText}". Expected one of ${VOUCHER_TYPES.join(', ')}.`,
      });
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dateText)) {
      issues.push({
        section: 'voucher',
        rowRef: v.rowRef,
        message: `Voucher ${v.voucherRef} has invalid date "${v.dateText}". Use YYYY-MM-DD (or YYYYMMDD in Tally XML).`,
      });
      continue;
    }
    if (context.financialYear) {
      const matchingPeriod = context.openPeriods.find(
        (p) => p.startDate <= v.dateText && v.dateText <= p.endDate,
      );
      if (!matchingPeriod || matchingPeriod.status !== 'open') {
        issues.push({
          section: 'voucher',
          rowRef: v.rowRef,
          message: `Voucher ${v.voucherRef} dated ${v.dateText} is outside open periods in ${context.financialYear.label}.`,
        });
        continue;
      }
    }

    const lines: MigrationVoucherLineSpec[] = [];
    let vDebit = 0;
    let vCredit = 0;
    let lineErr = false;
    for (const line of v.lines) {
      const ledger = ledgerLookup.get(normKey(line.ledgerName));
      if (!ledger) {
        issues.push({
          section: 'voucher',
          rowRef: line.rowRef,
          message: `Voucher ${v.voucherRef} references unknown ledger "${line.ledgerName}".`,
        });
        lineErr = true;
        continue;
      }
      if (line.debitPaise === null || line.creditPaise === null) {
        issues.push({
          section: 'voucher',
          rowRef: line.rowRef,
          message: `Voucher ${v.voucherRef} line on "${line.ledgerName}" has an invalid amount.`,
        });
        lineErr = true;
        continue;
      }
      if (line.debitPaise === 0 && line.creditPaise === 0) continue;
      if (line.debitPaise > 0 && line.creditPaise > 0) {
        issues.push({
          section: 'voucher',
          rowRef: line.rowRef,
          message: `Voucher ${v.voucherRef} line on "${line.ledgerName}" cannot have both debit and credit.`,
        });
        lineErr = true;
        continue;
      }
      const projectCode = line.projectCode.trim().toUpperCase() || null;
      if (projectCode && !projectCodeLookup.has(projectCode)) {
        issues.push({
          section: 'voucher',
          rowRef: line.rowRef,
          message: `Voucher ${v.voucherRef} references unknown project "${projectCode}".`,
        });
        lineErr = true;
        continue;
      }
      const partyCode = line.partyCode.trim().toUpperCase() || null;
      if (partyCode && !partyCodeLookup.has(partyCode)) {
        issues.push({
          section: 'voucher',
          rowRef: line.rowRef,
          message: `Voucher ${v.voucherRef} references unknown party "${partyCode}".`,
        });
        lineErr = true;
        continue;
      }
      vDebit += line.debitPaise;
      vCredit += line.creditPaise;
      lines.push({
        ledgerName: ledger.name,
        ledgerId: ledger.id,
        debitPaise: line.debitPaise,
        creditPaise: line.creditPaise,
        projectCode,
        projectId: projectCode ? (projectCodeLookup.get(projectCode) ?? null) : null,
        partyCode,
        partyId: partyCode ? (partyCodeLookup.get(partyCode) ?? null) : null,
      });
    }
    if (lineErr) continue;
    if (lines.length < 2) {
      issues.push({
        section: 'voucher',
        rowRef: v.rowRef,
        message: `Voucher ${v.voucherRef} must have at least 2 non-zero lines.`,
      });
      continue;
    }
    if (vDebit !== vCredit) {
      issues.push({
        section: 'voucher',
        rowRef: v.rowRef,
        message: `Voucher ${v.voucherRef} is unbalanced: debit ${formatPaise(vDebit)} vs credit ${formatPaise(vCredit)}.`,
      });
      continue;
    }
    normalizedVouchers.push({
      voucherRef: v.voucherRef,
      type: voucherType,
      voucherDate: v.dateText,
      narration: v.narration,
      lines,
    });
  }

  // 6. Compute source ledger totals & summary
  const ledgerTotalMap = new Map<string, MigrationSourceLedgerTotal>();
  const ensureLedgerTotal = (ledgerName: string) => {
    const key = normKey(ledgerName);
    let bucket = ledgerTotalMap.get(key);
    if (!bucket) {
      const meta = ledgerLookup.get(key);
      bucket = {
        ledgerName: meta?.name ?? ledgerName,
        groupName: meta?.groupName ?? 'Unmapped',
        nature: meta?.nature ?? 'asset',
        openingDebitPaise: 0,
        openingCreditPaise: 0,
        openingPaise: 0,
        periodDebitPaise: 0,
        periodCreditPaise: 0,
        closingDebitPaise: 0,
        closingCreditPaise: 0,
        closingPaise: 0,
      };
      ledgerTotalMap.set(key, bucket);
    }
    return bucket;
  };

  for (const ob of openingRows) {
    const row = ensureLedgerTotal(ob.ledgerName);
    row.openingDebitPaise += ob.debitPaise;
    row.openingCreditPaise += ob.creditPaise;
  }
  for (const v of normalizedVouchers) {
    for (const line of v.lines) {
      const row = ensureLedgerTotal(line.ledgerName);
      row.periodDebitPaise += line.debitPaise;
      row.periodCreditPaise += line.creditPaise;
    }
  }

  const ledgerTotals: MigrationSourceLedgerTotal[] = [];
  let sumPeriodDebit = 0;
  let sumPeriodCredit = 0;
  let sumClosingDebit = 0;
  let sumClosingCredit = 0;

  for (const row of ledgerTotalMap.values()) {
    row.openingPaise = row.openingDebitPaise - row.openingCreditPaise;
    row.closingPaise = row.openingPaise + row.periodDebitPaise - row.periodCreditPaise;
    if (row.closingPaise >= 0) {
      row.closingDebitPaise = row.closingPaise;
      row.closingCreditPaise = 0;
    } else {
      row.closingDebitPaise = 0;
      row.closingCreditPaise = -row.closingPaise;
    }
    sumPeriodDebit += row.periodDebitPaise;
    sumPeriodCredit += row.periodCreditPaise;
    sumClosingDebit += row.closingDebitPaise;
    sumClosingCredit += row.closingCreditPaise;
    ledgerTotals.push(row);
  }
  ledgerTotals.sort((a, b) => a.ledgerName.localeCompare(b.ledgerName));

  // Verify against explicit SourceTotals sheet / TB_LEDGER tags if supplied in source export.
  for (const exp of raw.expectedSourceTotals) {
    if (exp.closingDebitPaise === null || exp.closingCreditPaise === null) {
      issues.push({
        section: 'source_totals',
        rowRef: exp.rowRef,
        message: `Source totals row for "${exp.ledgerName}" has an invalid amount.`,
      });
      continue;
    }
    const expectedSigned = exp.closingDebitPaise - exp.closingCreditPaise;
    const computed = ledgerTotalMap.get(normKey(exp.ledgerName))?.closingPaise ?? 0;
    if (expectedSigned !== computed) {
      issues.push({
        section: 'source_totals',
        rowRef: exp.rowRef,
        message: `Source export totals for "${exp.ledgerName}" expected ${formatPaise(Math.abs(expectedSigned))} (${expectedSigned >= 0 ? 'Dr' : 'Cr'}) but transactions sum to ${formatPaise(Math.abs(computed))} (${computed >= 0 ? 'Dr' : 'Cr'}).`,
      });
    }
  }

  const previewRows: MigrationPreviewRow[] = [];
  normalizedLedgers.forEach((l, i) => {
    previewRows.push({
      id: `l-${i}`,
      section: 'Ledger',
      reference: l.groupName,
      detail: l.name,
      debitPaise: 0,
      creditPaise: 0,
      status: l.existingLedgerId ? 'Link existing' : 'Create',
    });
  });
  normalizedParties.forEach((p, i) => {
    previewRows.push({
      id: `p-${i}`,
      section: 'Party',
      reference: p.input.code,
      detail: `${p.input.name} (${p.input.type})`,
      debitPaise: 0,
      creditPaise: 0,
      status: p.existingPartyId ? 'Link existing' : 'Create',
    });
  });
  normalizedProjects.forEach((pr, i) => {
    previewRows.push({
      id: `pr-${i}`,
      section: 'Project',
      reference: pr.code,
      detail: pr.name,
      debitPaise: 0,
      creditPaise: 0,
      status: pr.existingProjectId ? 'Link existing' : 'Create',
    });
  });
  openingRows.forEach((ob, i) => {
    previewRows.push({
      id: `ob-${i}`,
      section: 'Opening balance',
      reference: `FY ${context.financialYear?.label ?? ''}`.trim(),
      detail: ob.ledgerName,
      debitPaise: ob.debitPaise,
      creditPaise: ob.creditPaise,
      status: 'Post',
    });
  });
  normalizedVouchers.forEach((v, i) => {
    const total = v.lines.reduce((sum, line) => sum + line.debitPaise, 0);
    previewRows.push({
      id: `v-${i}`,
      section: `Voucher (${v.type})`,
      reference: `${v.voucherRef} · ${v.voucherDate}`,
      detail: v.narration,
      debitPaise: total,
      creditPaise: total,
      status: 'Post',
    });
  });

  if (
    normalizedLedgers.length === 0 &&
    normalizedParties.length === 0 &&
    normalizedProjects.length === 0 &&
    openingRows.length === 0 &&
    normalizedVouchers.length === 0 &&
    issues.length === 0
  ) {
    issues.push({
      section: 'general',
      rowRef: '-',
      message:
        'Migration file did not contain any Ledgers, Parties, Projects, Opening Balances, or Vouchers.',
    });
  }

  return {
    format,
    fileName,
    financialYearId: context.financialYear?.id ?? '',
    financialYearLabel: context.financialYear?.label ?? '',
    valid: issues.length === 0,
    issues,
    summary: {
      totalLedgers: normalizedLedgers.length,
      newLedgersCount: normalizedLedgers.filter((l) => !l.existingLedgerId).length,
      existingLedgersMatched: normalizedLedgers.filter((l) => Boolean(l.existingLedgerId)).length,
      newPartiesCount: normalizedParties.filter((p) => !p.existingPartyId).length,
      existingPartiesMatched: normalizedParties.filter((p) => Boolean(p.existingPartyId)).length,
      newProjectsCount: normalizedProjects.filter((p) => !p.existingProjectId).length,
      existingProjectsMatched: normalizedProjects.filter((p) => Boolean(p.existingProjectId))
        .length,
      openingRowsCount: openingRows.length,
      vouchersCount: normalizedVouchers.length,
      openingDebitPaise: openingDebitTotal,
      openingCreditPaise: openingCreditTotal,
      periodDebitPaise: sumPeriodDebit,
      periodCreditPaise: sumPeriodCredit,
      closingDebitPaise: sumClosingDebit,
      closingCreditPaise: sumClosingCredit,
      ledgerTotals,
    },
    ledgers: normalizedLedgers,
    parties: normalizedParties,
    projects: normalizedProjects,
    openingBalances: openingRows,
    vouchers: normalizedVouchers,
    previewRows,
  };
}

export function buildMigrationReconciliation(params: {
  batchId: string;
  companyId: string;
  financialYearId: string;
  financialYearLabel: string;
  sourceFormat: MigrationSourceFormat;
  sourceFileName: string;
  committedAt: string;
  sourceSummary: MigrationSourceSummary;
  trialBalance: TrialBalance;
}): MigrationReconciliationReport {
  const {
    batchId,
    companyId,
    financialYearId,
    financialYearLabel,
    sourceFormat,
    sourceFileName,
    committedAt,
    sourceSummary,
    trialBalance,
  } = params;

  const sourceByKey = new Map(
    sourceSummary.ledgerTotals.map((row) => [normKey(row.ledgerName), row]),
  );
  const targetByKey = new Map(trialBalance.rows.map((row) => [normKey(row.ledgerName), row]));
  const allKeys = new Set([...sourceByKey.keys(), ...targetByKey.keys()]);

  const rows: MigrationReconciliationRow[] = [];
  let sourceOpeningDebit = 0;
  let sourceOpeningCredit = 0;
  let targetOpeningDebit = 0;
  let targetOpeningCredit = 0;
  let sourcePeriodDebit = 0;
  let sourcePeriodCredit = 0;
  let targetPeriodDebit = 0;
  let targetPeriodCredit = 0;
  let sourceClosingDebit = 0;
  let sourceClosingCredit = 0;
  let targetClosingDebit = 0;
  let targetClosingCredit = 0;
  let totalVariancePaise = 0;
  let mismatchedCount = 0;

  for (const key of allKeys) {
    const src = sourceByKey.get(key);
    const tgt = targetByKey.get(key);
    const sourceOpeningPaise = src?.openingPaise ?? 0;
    const targetOpeningPaise = tgt?.openingPaise ?? 0;
    const sourceDebitPaise = src?.periodDebitPaise ?? 0;
    const targetDebitPaise = tgt?.debitPaise ?? 0;
    const sourceCreditPaise = src?.periodCreditPaise ?? 0;
    const targetCreditPaise = tgt?.creditPaise ?? 0;
    const sourceClosingPaise = src?.closingPaise ?? 0;
    const targetClosingPaise = tgt?.closingPaise ?? 0;
    const variancePaise = targetClosingPaise - sourceClosingPaise;
    const matched =
      variancePaise === 0 &&
      sourceOpeningPaise === targetOpeningPaise &&
      sourceDebitPaise === targetDebitPaise &&
      sourceCreditPaise === targetCreditPaise;

    if (!matched) mismatchedCount += 1;
    totalVariancePaise += Math.abs(variancePaise);

    if (sourceOpeningPaise >= 0) sourceOpeningDebit += sourceOpeningPaise;
    else sourceOpeningCredit += -sourceOpeningPaise;
    if (targetOpeningPaise >= 0) targetOpeningDebit += targetOpeningPaise;
    else targetOpeningCredit += -targetOpeningPaise;

    sourcePeriodDebit += sourceDebitPaise;
    sourcePeriodCredit += sourceCreditPaise;
    targetPeriodDebit += targetDebitPaise;
    targetPeriodCredit += targetCreditPaise;

    if (sourceClosingPaise >= 0) sourceClosingDebit += sourceClosingPaise;
    else sourceClosingCredit += -sourceClosingPaise;
    if (targetClosingPaise >= 0) targetClosingDebit += targetClosingPaise;
    else targetClosingCredit += -targetClosingPaise;

    rows.push({
      id: tgt?.ledgerId ?? `src-${key}`,
      ledgerId: tgt?.ledgerId ?? null,
      ledgerName: tgt?.ledgerName ?? src!.ledgerName,
      groupName: tgt?.groupName ?? src!.groupName,
      nature: tgt?.nature ?? src!.nature,
      sourceOpeningPaise,
      targetOpeningPaise,
      sourceDebitPaise,
      targetDebitPaise,
      sourceCreditPaise,
      targetCreditPaise,
      sourceClosingPaise,
      targetClosingPaise,
      variancePaise,
      matched,
    });
  }

  rows.sort((a, b) => a.ledgerName.localeCompare(b.ledgerName));

  const reconciled =
    mismatchedCount === 0 &&
    totalVariancePaise === 0 &&
    sourcePeriodDebit === targetPeriodDebit &&
    sourcePeriodCredit === targetPeriodCredit &&
    sourceClosingDebit === targetClosingDebit &&
    sourceClosingCredit === targetClosingCredit &&
    targetClosingDebit === targetClosingCredit;

  return {
    batchId,
    companyId,
    financialYearId,
    financialYearLabel,
    sourceFormat,
    sourceFileName,
    committedAt,
    reconciled,
    mismatchedCount,
    totalVariancePaise,
    sourceOpeningDebitPaise: sourceOpeningDebit,
    targetOpeningDebitPaise: targetOpeningDebit,
    sourceOpeningCreditPaise: sourceOpeningCredit,
    targetOpeningCreditPaise: targetOpeningCredit,
    sourcePeriodDebitPaise: sourcePeriodDebit,
    targetPeriodDebitPaise: targetPeriodDebit,
    sourcePeriodCreditPaise: sourcePeriodCredit,
    targetPeriodCreditPaise: targetPeriodCredit,
    sourceClosingDebitPaise: sourceClosingDebit,
    targetClosingDebitPaise: targetClosingDebit,
    sourceClosingCreditPaise: sourceClosingCredit,
    targetClosingCreditPaise: targetClosingCredit,
    rows,
  };
}

export function buildMigrationTemplate(
  format: MigrationSourceFormat,
  options: { companyCode?: string; voucherDate?: string; includeProjects?: boolean } = {},
): ExportFilePayload {
  const companyCode = (options.companyCode ?? 'COMPANY')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .toLowerCase();
  const voucherDate = options.voucherDate ?? '2025-04-15';
  const tallyDate = voucherDate.replaceAll('-', '');
  const includeProjects = options.includeProjects ?? true;
  const projectXml = includeProjects
    ? `        <TALLYMESSAGE>
          <COSTCENTRE NAME="Highway Package IV">
            <NAME>Highway Package IV</NAME>
            <CODE>MIG-HWY4</CODE>
            <STATUS>active</STATUS>
            <CONTRACTVALUE>25000000</CONTRACTVALUE>
            <STARTDATE>${tallyDate}</STARTDATE>
            <LOCATION>Pune Ring Road</LOCATION>
          </COSTCENTRE>
        </TALLYMESSAGE>\n`
    : '';

  if (format === 'tally_xml') {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters and Vouchers</REPORTNAME>
      </REQUESTDESC>
      <REQUESTDATA>
${projectXml}        <TALLYMESSAGE>
          <LEDGER NAME="Legacy ICICI Bank A/c">
            <NAME>Legacy ICICI Bank A/c</NAME>
            <PARENT>Bank Accounts</PARENT>
            <OPENINGBALANCE>-1200000.00</OPENINGBALANCE>
          </LEDGER>
        </TALLYMESSAGE>
        <TALLYMESSAGE>
          <LEDGER NAME="Legacy Capital Account">
            <NAME>Legacy Capital Account</NAME>
            <PARENT>Capital Account</PARENT>
            <OPENINGBALANCE>1500000.00</OPENINGBALANCE>
          </LEDGER>
        </TALLYMESSAGE>
        <TALLYMESSAGE>
          <LEDGER NAME="National Aggregates Supplier">
            <NAME>National Aggregates Supplier</NAME>
            <PARENT>Sundry Creditors</PARENT>
            <PARTYCODE>MIG-SUP01</PARTYCODE>
            <PARTYGSTIN>${`27AAACN1234A1Z${gstinCheckCharacter('27AAACN1234A1Z')}`}</PARTYGSTIN>
            <STATECODE>27</STATECODE>
            <OPENINGBALANCE>100000.00</OPENINGBALANCE>
          </LEDGER>
        </TALLYMESSAGE>
        <TALLYMESSAGE>
          <LEDGER NAME="State PWD Receivable">
            <NAME>State PWD Receivable</NAME>
            <PARENT>Sundry Debtors</PARENT>
            <PARTYCODE>MIG-CUS01</PARTYCODE>
            <STATECODE>27</STATECODE>
            <OPENINGBALANCE>-400000.00</OPENINGBALANCE>
          </LEDGER>
        </TALLYMESSAGE>
        <TALLYMESSAGE>
          <LEDGER NAME="Site Diesel and Aggregate Cost">
            <NAME>Site Diesel and Aggregate Cost</NAME>
            <PARENT>Direct Expenses</PARENT>
            <OPENINGBALANCE>0</OPENINGBALANCE>
          </LEDGER>
        </TALLYMESSAGE>
        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="Journal">
            <DATE>${tallyDate}</DATE>
            <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>
            <VOUCHERNUMBER>TLY-JV-001</VOUCHERNUMBER>
            <NARRATION>Opening month aggregate supply recorded from Tally</NARRATION>
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>Site Diesel and Aggregate Cost</LEDGERNAME>
              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
              <AMOUNT>-180000.00</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>National Aggregates Supplier</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>180000.00</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
          </VOUCHER>
        </TALLYMESSAGE>
        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="Receipt">
            <DATE>${tallyDate}</DATE>
            <VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>
            <VOUCHERNUMBER>TLY-RC-001</VOUCHERNUMBER>
            <NARRATION>Client RA bill collection from State PWD</NARRATION>
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>Legacy ICICI Bank A/c</LEDGERNAME>
              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
              <AMOUNT>-250000.00</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>State PWD Receivable</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>250000.00</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
    return {
      filename: `${companyCode}-tally-migration-sample.xml`,
      contentType: 'application/xml; charset=utf-8',
      bytes: encodeUtf8(xml),
    };
  }

  const sheets: { name: string; rows: SpreadsheetCell[][] }[] = [
    {
      name: 'Ledgers',
      rows: [
        ['name', 'group_name', 'nature'],
        ['Legacy Axis Bank', 'Bank Accounts', 'asset'],
        ['Legacy Owners Capital', 'Share Capital', 'equity'],
        ['Deccan Steel Creditors', 'Sundry Creditors', 'liability'],
        ['Metro Civil Debtors', 'Sundry Debtors', 'asset'],
        ['Site Earthworks Cost', 'Direct Expenses', 'expense'],
      ],
    },
    {
      name: 'Parties',
      rows: [
        ['code', 'name', 'type', 'state_code', 'payment_terms_days'],
        ['MIG-SUP-01', 'Deccan Steel Suppliers', 'supplier', '27', '30'],
        ['MIG-CUS-01', 'Metro Rail Authority', 'customer', '27', '45'],
      ],
    },
    ...(includeProjects
      ? [
          {
            name: 'Projects',
            rows: [
              ['code', 'name', 'status', 'contract_value', 'start_date', 'location'],
              ['MIG-PRJ-01', 'Metro Viaduct Phase 2', 'active', '50000000', voucherDate, 'Pune'],
            ],
          },
        ]
      : []),
    {
      name: 'OpeningBalances',
      rows: [
        ['ledger_name', 'project_code', 'debit', 'credit'],
        ['Legacy Axis Bank', '', '950000', '0'],
        ['Metro Civil Debtors', '', '350000', '0'],
        ['Deccan Steel Creditors', '', '0', '200000'],
        ['Legacy Owners Capital', '', '0', '1100000'],
      ],
    },
    {
      name: 'HistoricalVouchers',
      rows: [
        ['voucher_ref', 'date', 'type', 'narration', 'ledger_name', 'debit', 'credit'],
        [
          'XLS-JV-01',
          voucherDate,
          'journal',
          'Earthworks subcontract bill from legacy workbook',
          'Site Earthworks Cost',
          '125000',
          '0',
        ],
        [
          'XLS-JV-01',
          voucherDate,
          'journal',
          'Earthworks subcontract bill from legacy workbook',
          'Deccan Steel Creditors',
          '0',
          '125000',
        ],
        [
          'XLS-RC-01',
          voucherDate,
          'receipt',
          'Mobilisation receipt from legacy workbook',
          'Legacy Axis Bank',
          '150000',
          '0',
        ],
        [
          'XLS-RC-01',
          voucherDate,
          'receipt',
          'Mobilisation receipt from legacy workbook',
          'Metro Civil Debtors',
          '0',
          '150000',
        ],
      ],
    },
    {
      name: 'SourceTotals',
      rows: [
        ['ledger_name', 'closing_debit', 'closing_credit'],
        ['Legacy Axis Bank', '1100000', '0'],
        ['Metro Civil Debtors', '200000', '0'],
        ['Site Earthworks Cost', '125000', '0'],
        ['Deccan Steel Creditors', '0', '325000'],
        ['Legacy Owners Capital', '0', '1100000'],
      ],
    },
  ];

  return {
    filename: `${companyCode}-migration-workbook-sample.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: buildXlsx(sheets),
  };
}

export function exportMigrationReconciliation(
  report: MigrationReconciliationReport,
  format: 'csv' | 'xlsx',
): ExportFilePayload {
  const baseName = `${report.sourceFileName.replace(/\.[^.]+$/, '')}-reconciliation`;
  const headers = [
    'Ledger',
    'Group',
    'Source Opening (Dr - Cr)',
    'Trial Balance Opening',
    'Source Period Debit',
    'Trial Balance Debit',
    'Source Period Credit',
    'Trial Balance Credit',
    'Source Closing (Dr - Cr)',
    'Trial Balance Closing',
    'Variance (INR)',
    'Status',
  ];
  const rupees = (paise: number) => (paise / 100).toFixed(2);
  const bodyRows: SpreadsheetCell[][] = report.rows.map((r) => [
    r.ledgerName,
    r.groupName,
    rupees(r.sourceOpeningPaise),
    rupees(r.targetOpeningPaise),
    rupees(r.sourceDebitPaise),
    rupees(r.targetDebitPaise),
    rupees(r.sourceCreditPaise),
    rupees(r.targetCreditPaise),
    rupees(r.sourceClosingPaise),
    rupees(r.targetClosingPaise),
    rupees(r.variancePaise),
    r.matched ? 'Matched' : 'Mismatch',
  ]);
  bodyRows.push([
    'GRAND TOTAL (Closing Dr / Cr)',
    report.reconciled ? 'RECONCILED' : 'MISMATCH',
    rupees(report.sourceOpeningDebitPaise - report.sourceOpeningCreditPaise),
    rupees(report.targetOpeningDebitPaise - report.targetOpeningCreditPaise),
    rupees(report.sourcePeriodDebitPaise),
    rupees(report.targetPeriodDebitPaise),
    rupees(report.sourcePeriodCreditPaise),
    rupees(report.targetPeriodCreditPaise),
    `Dr ${rupees(report.sourceClosingDebitPaise)} / Cr ${rupees(report.sourceClosingCreditPaise)}`,
    `Dr ${rupees(report.targetClosingDebitPaise)} / Cr ${rupees(report.targetClosingCreditPaise)}`,
    rupees(report.totalVariancePaise),
    report.reconciled ? 'Matched' : 'Mismatch',
  ]);

  if (format === 'csv') {
    return {
      filename: `${baseName}.csv`,
      contentType: 'text/csv; charset=utf-8',
      bytes: encodeUtf8(serializeCsv([headers, ...bodyRows], { bom: true })),
    };
  }
  return {
    filename: `${baseName}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: buildXlsx([{ name: 'Reconciliation', rows: [headers, ...bodyRows] }]),
  };
}
