import type { IsoDate } from './financial-year';
import type {
  ConsolidationCheckResponse,
  GroupCompanySummary,
  GroupReportLine,
  GroupReportStatement,
  PersistedLedgerMapping,
} from './group-mapping';
import type { IntercompanyType } from './intercompany';
import type { LedgerNature } from './ledger';

export interface ConsolidatedCompanyLedgerInput {
  companyId: string;
  ledgerId: string;
  ledgerName: string;
  groupName?: string;
  nature: LedgerNature;
  /** P&L movement debits in [fromDate..toDate] from posted vouchers (paise). */
  pnlDebitPaise: number;
  /** P&L movement credits in [fromDate..toDate] from posted vouchers (paise). */
  pnlCreditPaise: number;
  /** Cumulative Balance Sheet balance as at asAtDate: debit minus credit (paise). */
  bsBalancePaise: number;
}

export interface ConsolidatedIntercompanyPairInput {
  id: string;
  documentNumber: string;
  txnDate: IsoDate;
  txnType: IntercompanyType;
  sourceCompanyId: string;
  targetCompanyId: string;
  allocatedAmountPaise: number;
  sourceVoucherId: string | null;
  sourceVoucherNumber: string | null;
  sourceVoucherStatus: string | null;
  sourceVoucherReversed: boolean;
  /** Effective net debit - credit on sourceIntercompanyLedgerId up to asAtDate (paise). */
  sourcePostedAmountPaise: number;
  targetVoucherId: string | null;
  targetVoucherNumber: string | null;
  targetVoucherStatus: string | null;
  targetVoucherReversed: boolean;
  /** Effective net credit - debit on targetIntercompanyLedgerId up to asAtDate (paise). */
  targetPostedAmountPaise: number;
}

export interface ConsolidatedReportLineRow {
  id: string;
  lineId: string;
  code: string;
  name: string;
  statement: GroupReportStatement;
  nature: LedgerNature;
  isIntercompany: boolean;
  sortOrder: number;
  isSynthetic?: boolean;
  companyAmounts: Record<string, number>;
  combinedPaise: number;
  eliminationPaise: number;
  groupTotalPaise: number;
}

export interface ConsolidatedReportTotals {
  companyAmounts: Record<string, number>;
  combinedPaise: number;
  eliminationPaise: number;
  groupTotalPaise: number;
}

export interface ConsolidatedPnlStatement {
  incomeRows: ConsolidatedReportLineRow[];
  totalIncome: ConsolidatedReportTotals;
  expenseRows: ConsolidatedReportLineRow[];
  totalExpenses: ConsolidatedReportTotals;
  netProfit: ConsolidatedReportTotals;
}

export interface ConsolidatedBalanceSheetStatement {
  assetRows: ConsolidatedReportLineRow[];
  totalAssets: ConsolidatedReportTotals;
  liabilityRows: ConsolidatedReportLineRow[];
  totalLiabilities: ConsolidatedReportTotals;
  equityRows: ConsolidatedReportLineRow[];
  totalEquity: ConsolidatedReportTotals;
  liabilitiesAndEquity: ConsolidatedReportTotals;
  balanced: boolean;
}

export interface IntercompanyContributorLedger {
  companyId: string;
  companyCode: string;
  companyName: string;
  ledgerId: string;
  ledgerName: string;
  groupLineId: string;
  groupLineCode: string;
  groupLineName: string;
  nature: LedgerNature;
  amountPaise: number;
}

export interface IntercompanyReciprocalCheck {
  kind: 'pnl' | 'balance_sheet';
  title: string;
  leftLabel: string;
  rightLabel: string;
  leftTotalPaise: number;
  rightTotalPaise: number;
  eliminatedPaise: number;
  /** Signed difference: leftTotalPaise - rightTotalPaise. */
  mismatchPaise: number;
  discrepancyPaise: number;
  status: 'matched' | 'mismatch';
  leftContributors: IntercompanyContributorLedger[];
  rightContributors: IntercompanyContributorLedger[];
}

export interface IntercompanyTransactionMismatchRow {
  id: string;
  documentNumber: string;
  txnDate: IsoDate;
  txnType: IntercompanyType;
  sourceCompanyId: string;
  sourceCompanyCode: string;
  sourceCompanyName: string;
  targetCompanyId: string;
  targetCompanyCode: string;
  targetCompanyName: string;
  allocatedAmountPaise: number;
  sourceVoucherNumber: string | null;
  targetVoucherNumber: string | null;
  sourcePostedAmountPaise: number;
  targetPostedAmountPaise: number;
  sourceReversed: boolean;
  targetReversed: boolean;
  mismatchPaise: number;
  discrepancyPaise: number;
  status: 'matched' | 'mismatch';
  reason: string;
}

export interface IntercompanyMismatchReport {
  pnlCheck: IntercompanyReciprocalCheck;
  balanceSheetCheck: IntercompanyReciprocalCheck;
  transactionChecks: IntercompanyTransactionMismatchRow[];
  hasMismatch: boolean;
  mismatchCount: number;
}

export interface ConsolidatedReportHeader {
  companies: GroupCompanySummary[];
  fromDate: IsoDate;
  toDate: IsoDate;
  asAtDate: IsoDate;
}

export interface ConsolidatedReport {
  header: ConsolidatedReportHeader;
  pnl: ConsolidatedPnlStatement;
  balanceSheet: ConsolidatedBalanceSheetStatement;
  mismatches: IntercompanyMismatchReport;
}

export interface ConsolidatedReportResponse extends ConsolidationCheckResponse {
  ready: true;
  header: ConsolidatedReportHeader;
  pnl: ConsolidatedPnlStatement;
  balanceSheet: ConsolidatedBalanceSheetStatement;
  mismatches: IntercompanyMismatchReport;
}

export interface BuildConsolidatedReportInput {
  companies: readonly GroupCompanySummary[];
  groupLines: readonly GroupReportLine[];
  companyLedgers: readonly ConsolidatedCompanyLedgerInput[];
  mappings: readonly PersistedLedgerMapping[];
  intercompanyTransactions: readonly ConsolidatedIntercompanyPairInput[];
  /** Optional per-company current FY net profit/loss (income - expense up to asAtDate). */
  currentYearNetProfitByCompany?: ReadonlyMap<string, number> | Record<string, number>;
  fromDate: IsoDate;
  toDate: IsoDate;
  asAtDate: IsoDate;
}

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

function readCompanyProfit(
  source: ReadonlyMap<string, number> | Record<string, number> | undefined,
  companyId: string,
): number | undefined {
  if (!source) return undefined;
  if (source instanceof Map) return source.get(companyId);
  return Object.prototype.hasOwnProperty.call(source, companyId)
    ? (source as Record<string, number>)[companyId]
    : undefined;
}

function createZeroAmounts(companyIds: readonly string[]): Record<string, number> {
  return Object.fromEntries(companyIds.map((id) => [id, 0]));
}

function sumCompanyAmounts(
  companyIds: readonly string[],
  amounts: Readonly<Record<string, number>>,
): number {
  let total = 0;
  for (const id of companyIds) {
    total += amounts[id] ?? 0;
  }
  return normalizeZero(total);
}

function sumRowsTotals(
  rows: readonly ConsolidatedReportLineRow[],
  companyIds: readonly string[],
): ConsolidatedReportTotals {
  const companyAmounts = createZeroAmounts(companyIds);
  let combinedPaise = 0;
  let eliminationPaise = 0;
  let groupTotalPaise = 0;

  for (const row of rows) {
    for (const id of companyIds) {
      companyAmounts[id] = normalizeZero((companyAmounts[id] ?? 0) + (row.companyAmounts[id] ?? 0));
    }
    combinedPaise += row.combinedPaise;
    eliminationPaise += row.eliminationPaise;
    groupTotalPaise += row.groupTotalPaise;
  }

  return {
    companyAmounts,
    combinedPaise: normalizeZero(combinedPaise),
    eliminationPaise: normalizeZero(eliminationPaise),
    groupTotalPaise: normalizeZero(groupTotalPaise),
  };
}

function subtractTotals(
  left: ConsolidatedReportTotals,
  right: ConsolidatedReportTotals,
  companyIds: readonly string[],
): ConsolidatedReportTotals {
  const companyAmounts = createZeroAmounts(companyIds);
  for (const id of companyIds) {
    companyAmounts[id] = normalizeZero(
      (left.companyAmounts[id] ?? 0) - (right.companyAmounts[id] ?? 0),
    );
  }
  return {
    companyAmounts,
    combinedPaise: normalizeZero(left.combinedPaise - right.combinedPaise),
    eliminationPaise: normalizeZero(left.eliminationPaise - right.eliminationPaise),
    groupTotalPaise: normalizeZero(left.groupTotalPaise - right.groupTotalPaise),
  };
}

function addTotals(
  left: ConsolidatedReportTotals,
  right: ConsolidatedReportTotals,
  companyIds: readonly string[],
): ConsolidatedReportTotals {
  const companyAmounts = createZeroAmounts(companyIds);
  for (const id of companyIds) {
    companyAmounts[id] = normalizeZero(
      (left.companyAmounts[id] ?? 0) + (right.companyAmounts[id] ?? 0),
    );
  }
  return {
    companyAmounts,
    combinedPaise: normalizeZero(left.combinedPaise + right.combinedPaise),
    eliminationPaise: normalizeZero(left.eliminationPaise + right.eliminationPaise),
    groupTotalPaise: normalizeZero(left.groupTotalPaise + right.groupTotalPaise),
  };
}

/**
 * Distributes an exact integer paise elimination target across positive inter-company line totals
 * using largest-remainder integer apportionment so the sum equals `targetPaise` with zero drift.
 */
function distributeElimination(
  items: readonly { lineId: string; rawTotalPaise: number }[],
  targetPaise: number,
): Map<string, number> {
  const result = new Map<string, number>();
  const positives = items.filter((item) => item.rawTotalPaise > 0);
  const pool = positives.reduce((sum, item) => sum + item.rawTotalPaise, 0);
  const effectiveTarget = Math.min(Math.max(0, targetPaise), pool);
  if (effectiveTarget === 0 || positives.length === 0 || pool === 0) {
    return result;
  }

  const shares = positives.map((item, index) => {
    const numerator = item.rawTotalPaise * effectiveTarget;
    const base = Math.floor(numerator / pool);
    const remainder = numerator % pool;
    return {
      index,
      lineId: item.lineId,
      cap: item.rawTotalPaise,
      allocated: base,
      remainder,
    };
  });

  let remaining = effectiveTarget - shares.reduce((sum, share) => sum + share.allocated, 0);
  const byRemainder = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const share of byRemainder) {
    if (remaining <= 0) break;
    if (share.allocated < share.cap) {
      share.allocated += 1;
      remaining -= 1;
    }
  }

  for (const share of shares) {
    if (share.allocated > 0) {
      result.set(share.lineId, share.allocated);
    }
  }
  return result;
}

function compareLine(a: GroupReportLine, b: GroupReportLine): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  const nameDiff = a.name.localeCompare(b.name, 'en-IN', { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  return a.code.localeCompare(b.code, 'en-IN', { sensitivity: 'base' });
}

function compareContributor(
  a: IntercompanyContributorLedger,
  b: IntercompanyContributorLedger,
): number {
  const companyDiff = a.companyName.localeCompare(b.companyName, 'en-IN', { sensitivity: 'base' });
  if (companyDiff !== 0) return companyDiff;
  const lineDiff = a.groupLineName.localeCompare(b.groupLineName, 'en-IN', { sensitivity: 'base' });
  if (lineDiff !== 0) return lineDiff;
  return a.ledgerName.localeCompare(b.ledgerName, 'en-IN', { sensitivity: 'base' });
}

function hasRowActivity(
  companyIds: readonly string[],
  companyAmounts: Readonly<Record<string, number>>,
  eliminationPaise: number,
): boolean {
  if (eliminationPaise !== 0) return true;
  return companyIds.some((id) => (companyAmounts[id] ?? 0) !== 0);
}

/**
 * Builds consolidated P&L, Balance Sheet, inter-company eliminations, and mismatch diagnostics
 * across the selected companies.
 */
export function buildConsolidatedReport(input: BuildConsolidatedReportInput): ConsolidatedReport {
  const {
    companies,
    groupLines,
    companyLedgers,
    mappings,
    intercompanyTransactions,
    currentYearNetProfitByCompany,
    fromDate,
    toDate,
    asAtDate,
  } = input;

  const selectedCompanies = [...companies];
  const companyIds = selectedCompanies.map((company) => company.id);
  const companySet = new Set(companyIds);
  const companyById = new Map(selectedCompanies.map((company) => [company.id, company]));
  const activeLines = groupLines.filter((line) => line.active).sort(compareLine);
  const lineById = new Map(activeLines.map((line) => [line.id, line]));
  const mappingByKey = new Map(
    mappings.map((mapping) => [`${mapping.companyId}:${mapping.ledgerId}`, mapping.groupLineId]),
  );

  const pnlAccum = new Map<string, Record<string, number>>();
  const bsAccum = new Map<string, Record<string, number>>();
  for (const line of activeLines) {
    if (line.statement === 'pnl') {
      pnlAccum.set(line.id, createZeroAmounts(companyIds));
    } else {
      bsAccum.set(line.id, createZeroAmounts(companyIds));
    }
  }

  const totalProfitByCompany = new Map<string, number>(companyIds.map((id) => [id, 0]));
  const pnlIcContributors: IntercompanyContributorLedger[] = [];
  const bsIcContributors: IntercompanyContributorLedger[] = [];

  for (const ledger of companyLedgers) {
    if (!companySet.has(ledger.companyId)) continue;
    const company = companyById.get(ledger.companyId)!;

    if (ledger.nature === 'income' || ledger.nature === 'expense') {
      totalProfitByCompany.set(
        ledger.companyId,
        (totalProfitByCompany.get(ledger.companyId) ?? 0) - ledger.bsBalancePaise,
      );
    }

    const mappedLineId = mappingByKey.get(`${ledger.companyId}:${ledger.ledgerId}`);
    const line = mappedLineId ? lineById.get(mappedLineId) : undefined;
    if (!line || line.nature !== ledger.nature) continue;

    if (line.statement === 'pnl') {
      const amount = normalizeZero(
        ledger.nature === 'income'
          ? ledger.pnlCreditPaise - ledger.pnlDebitPaise
          : ledger.pnlDebitPaise - ledger.pnlCreditPaise,
      );
      const bucket = pnlAccum.get(line.id)!;
      bucket[ledger.companyId] = normalizeZero((bucket[ledger.companyId] ?? 0) + amount);

      if (line.isIntercompany) {
        pnlIcContributors.push({
          companyId: company.id,
          companyCode: company.code,
          companyName: company.legalName,
          ledgerId: ledger.ledgerId,
          ledgerName: ledger.ledgerName,
          groupLineId: line.id,
          groupLineCode: line.code,
          groupLineName: line.name,
          nature: ledger.nature,
          amountPaise: amount,
        });
      }
    } else {
      const amount = normalizeZero(
        ledger.nature === 'asset' ? ledger.bsBalancePaise : -ledger.bsBalancePaise,
      );
      const bucket = bsAccum.get(line.id)!;
      bucket[ledger.companyId] = normalizeZero((bucket[ledger.companyId] ?? 0) + amount);

      if (line.isIntercompany) {
        bsIcContributors.push({
          companyId: company.id,
          companyCode: company.code,
          companyName: company.legalName,
          ledgerId: ledger.ledgerId,
          ledgerName: ledger.ledgerName,
          groupLineId: line.id,
          groupLineCode: line.code,
          groupLineName: line.name,
          nature: ledger.nature,
          amountPaise: amount,
        });
      }
    }
  }

  // --- P&L statement and eliminations ---
  const pnlLines = activeLines.filter((line) => line.statement === 'pnl');
  const pnlRawByLine = new Map<
    string,
    { line: GroupReportLine; companyAmounts: Record<string, number>; combinedPaise: number }
  >();
  let icIncomeTotal = 0;
  let icExpenseTotal = 0;
  const icIncomeItems: { lineId: string; rawTotalPaise: number }[] = [];
  const icExpenseItems: { lineId: string; rawTotalPaise: number }[] = [];

  for (const line of pnlLines) {
    const companyAmounts = pnlAccum.get(line.id) ?? createZeroAmounts(companyIds);
    const combinedPaise = sumCompanyAmounts(companyIds, companyAmounts);
    pnlRawByLine.set(line.id, { line, companyAmounts, combinedPaise });
    if (line.isIntercompany && line.nature === 'income') {
      icIncomeTotal += combinedPaise;
      icIncomeItems.push({ lineId: line.id, rawTotalPaise: combinedPaise });
    } else if (line.isIntercompany && line.nature === 'expense') {
      icExpenseTotal += combinedPaise;
      icExpenseItems.push({ lineId: line.id, rawTotalPaise: combinedPaise });
    }
  }

  icIncomeTotal = normalizeZero(icIncomeTotal);
  icExpenseTotal = normalizeZero(icExpenseTotal);
  const matchedPnlPaise = Math.min(Math.max(0, icIncomeTotal), Math.max(0, icExpenseTotal));
  const incomeElims = distributeElimination(icIncomeItems, matchedPnlPaise);
  const expenseElims = distributeElimination(icExpenseItems, matchedPnlPaise);

  const incomeRows: ConsolidatedReportLineRow[] = [];
  const expenseRows: ConsolidatedReportLineRow[] = [];

  for (const line of pnlLines) {
    const raw = pnlRawByLine.get(line.id)!;
    const elimRaw =
      line.nature === 'income' ? (incomeElims.get(line.id) ?? 0) : (expenseElims.get(line.id) ?? 0);
    const eliminationPaise = normalizeZero(-elimRaw);
    if (!hasRowActivity(companyIds, raw.companyAmounts, eliminationPaise)) continue;
    const row: ConsolidatedReportLineRow = {
      id: line.id,
      lineId: line.id,
      code: line.code,
      name: line.name,
      statement: 'pnl',
      nature: line.nature,
      isIntercompany: line.isIntercompany,
      sortOrder: line.sortOrder,
      companyAmounts: raw.companyAmounts,
      combinedPaise: raw.combinedPaise,
      eliminationPaise,
      groupTotalPaise: normalizeZero(raw.combinedPaise + eliminationPaise),
    };
    if (line.nature === 'income') {
      incomeRows.push(row);
    } else {
      expenseRows.push(row);
    }
  }

  const totalIncome = sumRowsTotals(incomeRows, companyIds);
  const totalExpenses = sumRowsTotals(expenseRows, companyIds);
  const netProfit = subtractTotals(totalIncome, totalExpenses, companyIds);

  // --- Balance Sheet statement and eliminations ---
  const bsLines = activeLines.filter((line) => line.statement === 'balance_sheet');
  const bsRawByLine = new Map<
    string,
    { line: GroupReportLine; companyAmounts: Record<string, number>; combinedPaise: number }
  >();
  let icAssetTotal = 0;
  let icLiabilityTotal = 0;
  const icAssetItems: { lineId: string; rawTotalPaise: number }[] = [];
  const icLiabilityItems: { lineId: string; rawTotalPaise: number }[] = [];

  for (const line of bsLines) {
    const companyAmounts = bsAccum.get(line.id) ?? createZeroAmounts(companyIds);
    const combinedPaise = sumCompanyAmounts(companyIds, companyAmounts);
    bsRawByLine.set(line.id, { line, companyAmounts, combinedPaise });
    if (line.isIntercompany && line.nature === 'asset') {
      icAssetTotal += combinedPaise;
      icAssetItems.push({ lineId: line.id, rawTotalPaise: combinedPaise });
    } else if (line.isIntercompany && line.nature === 'liability') {
      icLiabilityTotal += combinedPaise;
      icLiabilityItems.push({ lineId: line.id, rawTotalPaise: combinedPaise });
    }
  }

  icAssetTotal = normalizeZero(icAssetTotal);
  icLiabilityTotal = normalizeZero(icLiabilityTotal);
  const matchedBsPaise = Math.min(Math.max(0, icAssetTotal), Math.max(0, icLiabilityTotal));
  const assetElims = distributeElimination(icAssetItems, matchedBsPaise);
  const liabilityElims = distributeElimination(icLiabilityItems, matchedBsPaise);

  const assetRows: ConsolidatedReportLineRow[] = [];
  const liabilityRows: ConsolidatedReportLineRow[] = [];
  const equityRows: ConsolidatedReportLineRow[] = [];

  for (const line of bsLines) {
    const raw = bsRawByLine.get(line.id)!;
    const elimRaw =
      line.nature === 'asset'
        ? (assetElims.get(line.id) ?? 0)
        : line.nature === 'liability'
          ? (liabilityElims.get(line.id) ?? 0)
          : 0;
    const eliminationPaise = normalizeZero(-elimRaw);
    if (!hasRowActivity(companyIds, raw.companyAmounts, eliminationPaise)) continue;
    const row: ConsolidatedReportLineRow = {
      id: line.id,
      lineId: line.id,
      code: line.code,
      name: line.name,
      statement: 'balance_sheet',
      nature: line.nature,
      isIntercompany: line.isIntercompany,
      sortOrder: line.sortOrder,
      companyAmounts: raw.companyAmounts,
      combinedPaise: raw.combinedPaise,
      eliminationPaise,
      groupTotalPaise: normalizeZero(raw.combinedPaise + eliminationPaise),
    };
    if (line.nature === 'asset') {
      assetRows.push(row);
    } else if (line.nature === 'liability') {
      liabilityRows.push(row);
    } else {
      equityRows.push(row);
    }
  }

  const broughtForwardAmounts = createZeroAmounts(companyIds);
  const currentProfitAmounts = createZeroAmounts(companyIds);
  for (const companyId of companyIds) {
    const totalProfit = normalizeZero(totalProfitByCompany.get(companyId) ?? 0);
    const currentProfit = normalizeZero(
      readCompanyProfit(currentYearNetProfitByCompany, companyId) ?? totalProfit,
    );
    currentProfitAmounts[companyId] = currentProfit;
    broughtForwardAmounts[companyId] = normalizeZero(totalProfit - currentProfit);
  }

  if (hasRowActivity(companyIds, broughtForwardAmounts, 0)) {
    const combined = sumCompanyAmounts(companyIds, broughtForwardAmounts);
    equityRows.push({
      id: 'SYN-EQ-BF',
      lineId: 'SYN-EQ-BF',
      code: 'BROUGHT-FWD',
      name: 'Profit brought forward',
      statement: 'balance_sheet',
      nature: 'equity',
      isIntercompany: false,
      sortOrder: 380,
      isSynthetic: true,
      companyAmounts: broughtForwardAmounts,
      combinedPaise: combined,
      eliminationPaise: 0,
      groupTotalPaise: combined,
    });
  }

  if (
    hasRowActivity(companyIds, currentProfitAmounts, 0) ||
    assetRows.length > 0 ||
    liabilityRows.length > 0 ||
    equityRows.length > 0
  ) {
    const combined = sumCompanyAmounts(companyIds, currentProfitAmounts);
    equityRows.push({
      id: 'SYN-EQ-CURR',
      lineId: 'SYN-EQ-CURR',
      code: 'CURRENT-PROFIT',
      name: 'Current year profit / (loss)',
      statement: 'balance_sheet',
      nature: 'equity',
      isIntercompany: false,
      sortOrder: 390,
      isSynthetic: true,
      companyAmounts: currentProfitAmounts,
      combinedPaise: combined,
      eliminationPaise: 0,
      groupTotalPaise: combined,
    });
  }

  const totalAssets = sumRowsTotals(assetRows, companyIds);
  const totalLiabilities = sumRowsTotals(liabilityRows, companyIds);
  const totalEquity = sumRowsTotals(equityRows, companyIds);
  const liabilitiesAndEquity = addTotals(totalLiabilities, totalEquity, companyIds);

  // --- Inter-company Mismatch Report ---
  const pnlMismatchPaise = normalizeZero(icIncomeTotal - icExpenseTotal);
  const pnlCheck: IntercompanyReciprocalCheck = {
    kind: 'pnl',
    title: 'P&L reciprocal check (Income vs Expense)',
    leftLabel: 'Inter-company income',
    rightLabel: 'Inter-company expenses',
    leftTotalPaise: icIncomeTotal,
    rightTotalPaise: icExpenseTotal,
    eliminatedPaise: matchedPnlPaise,
    mismatchPaise: pnlMismatchPaise,
    discrepancyPaise: Math.abs(pnlMismatchPaise),
    status: pnlMismatchPaise === 0 ? 'matched' : 'mismatch',
    leftContributors: pnlIcContributors
      .filter((item) => item.nature === 'income')
      .sort(compareContributor),
    rightContributors: pnlIcContributors
      .filter((item) => item.nature === 'expense')
      .sort(compareContributor),
  };

  const bsMismatchPaise = normalizeZero(icAssetTotal - icLiabilityTotal);
  const balanceSheetCheck: IntercompanyReciprocalCheck = {
    kind: 'balance_sheet',
    title: 'Balance sheet reciprocal check (Due From vs Due To)',
    leftLabel: 'Inter-company receivables (Due from)',
    rightLabel: 'Inter-company payables (Due to)',
    leftTotalPaise: icAssetTotal,
    rightTotalPaise: icLiabilityTotal,
    eliminatedPaise: matchedBsPaise,
    mismatchPaise: bsMismatchPaise,
    discrepancyPaise: Math.abs(bsMismatchPaise),
    status: bsMismatchPaise === 0 ? 'matched' : 'mismatch',
    leftContributors: bsIcContributors
      .filter((item) => item.nature === 'asset')
      .sort(compareContributor),
    rightContributors: bsIcContributors
      .filter((item) => item.nature === 'liability')
      .sort(compareContributor),
  };

  const transactionChecks: IntercompanyTransactionMismatchRow[] = intercompanyTransactions
    .filter(
      (txn) =>
        companySet.has(txn.sourceCompanyId) &&
        companySet.has(txn.targetCompanyId) &&
        txn.txnDate <= asAtDate,
    )
    .map((txn) => {
      const sourceCompany = companyById.get(txn.sourceCompanyId)!;
      const targetCompany = companyById.get(txn.targetCompanyId)!;
      const sourceValid = Boolean(txn.sourceVoucherId && txn.sourceVoucherStatus === 'posted');
      const targetValid = Boolean(txn.targetVoucherId && txn.targetVoucherStatus === 'posted');
      const mismatchPaise = normalizeZero(
        txn.sourcePostedAmountPaise - txn.targetPostedAmountPaise,
      );

      let status: 'matched' | 'mismatch' = 'matched';
      let reason =
        txn.sourceVoucherReversed && txn.targetVoucherReversed ? 'Both sides reversed' : 'Matched';

      if (!sourceValid || !targetValid) {
        status = 'mismatch';
        reason =
          !sourceValid && !targetValid
            ? 'Source and target vouchers are missing or unposted.'
            : !sourceValid
              ? `${sourceCompany.code} voucher is missing or unposted.`
              : `${targetCompany.code} voucher is missing or unposted.`;
      } else if (txn.sourceVoucherReversed !== txn.targetVoucherReversed) {
        status = 'mismatch';
        reason = txn.sourceVoucherReversed
          ? `${sourceCompany.code} voucher was reversed without reversing ${targetCompany.code}.`
          : `${targetCompany.code} voucher was reversed without reversing ${sourceCompany.code}.`;
      } else if (mismatchPaise !== 0) {
        status = 'mismatch';
        reason = `Posted inter-company amounts differ between ${sourceCompany.code} and ${targetCompany.code}.`;
      } else if (
        !txn.sourceVoucherReversed &&
        (txn.sourcePostedAmountPaise !== txn.allocatedAmountPaise ||
          txn.targetPostedAmountPaise !== txn.allocatedAmountPaise)
      ) {
        status = 'mismatch';
        reason = 'Posted voucher amount differs from the inter-company allocation.';
      }

      return {
        id: txn.id,
        documentNumber: txn.documentNumber,
        txnDate: txn.txnDate,
        txnType: txn.txnType,
        sourceCompanyId: sourceCompany.id,
        sourceCompanyCode: sourceCompany.code,
        sourceCompanyName: sourceCompany.legalName,
        targetCompanyId: targetCompany.id,
        targetCompanyCode: targetCompany.code,
        targetCompanyName: targetCompany.legalName,
        allocatedAmountPaise: txn.allocatedAmountPaise,
        sourceVoucherNumber: txn.sourceVoucherNumber,
        targetVoucherNumber: txn.targetVoucherNumber,
        sourcePostedAmountPaise: txn.sourcePostedAmountPaise,
        targetPostedAmountPaise: txn.targetPostedAmountPaise,
        sourceReversed: txn.sourceVoucherReversed,
        targetReversed: txn.targetVoucherReversed,
        mismatchPaise,
        discrepancyPaise: Math.abs(mismatchPaise),
        status,
        reason,
      };
    })
    .sort(
      (a, b) =>
        b.txnDate.localeCompare(a.txnDate) || b.documentNumber.localeCompare(a.documentNumber),
    );

  const mismatchCount =
    (pnlCheck.status === 'mismatch' ? 1 : 0) +
    (balanceSheetCheck.status === 'mismatch' ? 1 : 0) +
    transactionChecks.filter((row) => row.status === 'mismatch').length;

  return {
    header: {
      companies: selectedCompanies,
      fromDate,
      toDate,
      asAtDate,
    },
    pnl: {
      incomeRows,
      totalIncome,
      expenseRows,
      totalExpenses,
      netProfit,
    },
    balanceSheet: {
      assetRows,
      totalAssets,
      liabilityRows,
      totalLiabilities,
      equityRows,
      totalEquity,
      liabilitiesAndEquity,
      balanced: totalAssets.groupTotalPaise === liabilitiesAndEquity.groupTotalPaise,
    },
    mismatches: {
      pnlCheck,
      balanceSheetCheck,
      transactionChecks,
      hasMismatch: mismatchCount > 0,
      mismatchCount,
    },
  };
}
