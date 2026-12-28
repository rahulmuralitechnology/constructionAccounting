import type { CompanyStatus } from './company';
import {
  financialYearDates,
  financialYearStartFor,
  type FinancialYear,
  type IsoDate,
} from './financial-year';
import type { LedgerNature } from './ledger';

export type CashFlowBucket =
  'cash' | 'pnl' | 'investing' | 'financing' | 'operating_working_capital';

export type CashFlowSectionKey = 'operating' | 'investing' | 'financing';

export type CashFlowLineKind = 'net_profit' | 'working_capital' | 'investing' | 'financing';

export interface CashFlowCompanyInfo {
  id: string;
  code: string;
  legalName: string;
  status: CompanyStatus;
}

export interface CashFlowLedgerClassificationInput {
  id: string;
  name: string;
  nature: LedgerNature;
  groupName: string;
  groupPathNames?: readonly string[];
  groupLineCode?: string | null;
  isBankAccount?: boolean;
  isPettyCashFund?: boolean;
}

export interface CashFlowLedgerInput extends CashFlowLedgerClassificationInput {
  groupId: string;
  /** Whether a linked bank account or petty cash fund is active (defaults to true). */
  isActiveCashAccount?: boolean;
  /** Signed balance (debit minus credit) as of the start of `fromDate` (opening + prior posted vouchers). */
  openingPaise: number;
  /** Signed balance (debit minus credit) as at `toDate` (opening + posted vouchers up to `toDate`). */
  closingPaise: number;
  /** Posted debits strictly inside `[fromDate, toDate]`, excluding FY hard-close journals. */
  periodDebitPaise: number;
  /** Posted credits strictly inside `[fromDate, toDate]`, excluding FY hard-close journals. */
  periodCreditPaise: number;
}

export interface CashFlowLine {
  id: string;
  ledgerId: string | null;
  label: string;
  ledgerName: string;
  groupName: string;
  section: CashFlowSectionKey;
  kind: CashFlowLineKind;
  groupLineCode: string | null;
  /** Cash impact in paise: positive is cash inflow, negative is cash outflow. */
  amountPaise: number;
}

export interface CashFlowSection {
  key: CashFlowSectionKey;
  title: string;
  lines: CashFlowLine[];
  totalPaise: number;
}

export interface CashFlowCashAccountRow {
  ledgerId: string;
  ledgerName: string;
  groupName: string;
  openingPaise: number;
  periodMovementPaise: number;
  closingPaise: number;
}

export interface CompanyCashFlowReport {
  company: CashFlowCompanyInfo;
  fromDate: IsoDate;
  toDate: IsoDate;
  incomePaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  operatingCashFlowPaise: number;
  investingCashFlowPaise: number;
  financingCashFlowPaise: number;
  netCashMovementPaise: number;
  openingCashAndBankPaise: number;
  closingCashAndBankPaise: number;
  cashBalanceChangePaise: number;
  discrepancyPaise: number;
  reconciled: boolean;
  cashAccounts: CashFlowCashAccountRow[];
  warnings: string[];
}

export interface BuildCompanyCashFlowInput {
  company: CashFlowCompanyInfo;
  fromDate: IsoDate;
  toDate: IsoDate;
  ledgers: readonly CashFlowLedgerInput[];
  warnings?: readonly string[];
}

export interface ConsolidatedCashFlowAmounts {
  companyAmounts: Record<string, number>;
  totalPaise: number;
}

export interface ConsolidatedCashFlowLine {
  id: string;
  label: string;
  ledgerName: string;
  groupName: string;
  section: CashFlowSectionKey;
  kind: CashFlowLineKind;
  companyAmounts: Record<string, number>;
  totalPaise: number;
}

export interface ConsolidatedCashFlowSection {
  key: CashFlowSectionKey;
  title: string;
  lines: ConsolidatedCashFlowLine[];
  totals: ConsolidatedCashFlowAmounts;
}

export interface ConsolidatedCashFlowCompanySummary {
  companyId: string;
  companyCode: string;
  legalName: string;
  status: CompanyStatus;
  operatingCashFlowPaise: number;
  investingCashFlowPaise: number;
  financingCashFlowPaise: number;
  netCashMovementPaise: number;
  openingCashAndBankPaise: number;
  closingCashAndBankPaise: number;
  cashBalanceChangePaise: number;
  reconciled: boolean;
}

export interface ConsolidatedCashFlowReport {
  fromDate: IsoDate;
  toDate: IsoDate;
  companiesList: CashFlowCompanyInfo[];
  selectedCompanyIds: string[];
  companies: ConsolidatedCashFlowCompanySummary[];
  operating: ConsolidatedCashFlowSection;
  investing: ConsolidatedCashFlowSection;
  financing: ConsolidatedCashFlowSection;
  operatingTotals: ConsolidatedCashFlowAmounts;
  investingTotals: ConsolidatedCashFlowAmounts;
  financingTotals: ConsolidatedCashFlowAmounts;
  netCashMovementTotals: ConsolidatedCashFlowAmounts;
  openingCashTotals: ConsolidatedCashFlowAmounts;
  closingCashTotals: ConsolidatedCashFlowAmounts;
  cashBalanceChangeTotals: ConsolidatedCashFlowAmounts;
  discrepancyPaise: number;
  reconciled: boolean;
  warnings: string[];
}

export interface BuildConsolidatedCashFlowInput {
  companies: readonly CashFlowCompanyInfo[];
  selectedCompanyIds?: readonly string[];
  companyCashFlows: readonly CompanyCashFlowReport[];
  fromDate: IsoDate;
  toDate: IsoDate;
}

const CASH_GROUP_PATTERN = /^(bank accounts?|cash-in-hand|cash in hand|petty cash)$/i;
const INVESTING_GROUP_PATTERN =
  /^(fixed assets?|capital work-in-progress|capital wip|investments?)$/i;
const WORKING_CAPITAL_ASSET_GROUP_PATTERN =
  /^(sundry debtors|trade receivables?|retention receivable|deposits and advances|advances|gst input credit|tds receivable|stock-in-hand|unbilled work|prepayments?)$/i;
const CASH_NAME_PATTERN = /\b(bank|cash|petty cash)\b/i;
const INVESTING_NAME_PATTERN =
  /\b(fixed asset|plant|machinery|equipment|vehicle|land|building|furniture|computer|investment)s?\b/i;
const FINANCING_LIABILITY_PATTERN =
  /\b(loan|borrowing|term loan|overdraft|debenture|credit facility)s?\b/i;
const FINANCING_GROUP_PATTERN = /loan|borrowing|debenture|credit facility/i;

const nz = (value: number): number => (value === 0 ? 0 : value);

function compareByCompanyName(a: CashFlowCompanyInfo, b: CashFlowCompanyInfo): number {
  return (
    a.legalName.localeCompare(b.legalName, 'en-IN', { sensitivity: 'base' }) ||
    a.code.localeCompare(b.code, 'en-IN', { sensitivity: 'base' })
  );
}

/** Resolves `[fromDate, toDate]` defaults from company financial years and validates `fromDate <= toDate`. */
export function resolveCashFlowDateRange(
  years: readonly Pick<FinancialYear, 'startDate' | 'endDate'>[],
  options: { from?: IsoDate; to?: IsoDate },
  today: IsoDate,
): { kind: 'ok'; fromDate: IsoDate; toDate: IsoDate } | { kind: 'invalid-range'; message: string } {
  const activeFy =
    years.find((year) => year.startDate <= today && today <= year.endDate) ?? years[0] ?? null;
  const fallbackFy = financialYearDates(financialYearStartFor(today, 4), 4);
  const findFyFor = (date: IsoDate) =>
    years.find((year) => year.startDate <= date && date <= year.endDate) ?? null;

  let fromDate: IsoDate;
  let toDate: IsoDate;

  if (!options.from && !options.to) {
    fromDate = activeFy?.startDate ?? fallbackFy.startDate;
    toDate = activeFy?.endDate ?? fallbackFy.endDate;
  } else if (options.from && !options.to) {
    fromDate = options.from;
    const fy = findFyFor(fromDate) ?? activeFy;
    toDate = fy && fy.endDate >= fromDate ? fy.endDate : today >= fromDate ? today : fromDate;
  } else if (!options.from && options.to) {
    toDate = options.to;
    const fy = findFyFor(toDate) ?? activeFy;
    fromDate =
      fy && fy.startDate <= toDate
        ? fy.startDate
        : fallbackFy.startDate <= toDate
          ? fallbackFy.startDate
          : toDate;
  } else {
    fromDate = options.from!;
    toDate = options.to!;
  }

  if (fromDate > toDate) {
    return { kind: 'invalid-range', message: 'From date must be on or before To date.' };
  }
  return { kind: 'ok', fromDate, toDate };
}

/** Builds ancestor-to-leaf group name lists for ledger classification. */
export function computeGroupPathNames(
  groups: readonly { id: string; name: string; parentId: string | null }[],
): Map<string, string[]> {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const result = new Map<string, string[]>();
  for (const group of groups) {
    const names: string[] = [];
    for (
      let cursor: typeof group | undefined = group;
      cursor;
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
    ) {
      names.unshift(cursor.name);
      if (names.length > 50) break;
    }
    result.set(group.id, names);
  }
  return result;
}

/**
 * Partitions each ledger into one of 5 mutually exclusive cash-flow buckets so double-entry
 * movements in `[fromDate, toDate]` satisfy: Operating + Investing + Financing === Change in Cash.
 */
export function classifyCashFlowBucket(ledger: CashFlowLedgerClassificationInput): CashFlowBucket {
  if (ledger.isBankAccount || ledger.isPettyCashFund || ledger.groupLineCode === 'GRP-AST-CASH') {
    return 'cash';
  }
  if (ledger.nature === 'income' || ledger.nature === 'expense') {
    return 'pnl';
  }
  if (ledger.nature === 'equity') {
    return 'financing';
  }

  const groupNames = [...(ledger.groupPathNames ?? []), ledger.groupName]
    .map((name) => name.trim())
    .filter(Boolean);

  if (ledger.nature === 'asset') {
    if (ledger.groupLineCode === 'GRP-AST-FIXED') {
      return 'investing';
    }
    if (ledger.groupLineCode) {
      return 'operating_working_capital';
    }
    if (groupNames.some((name) => CASH_GROUP_PATTERN.test(name))) {
      return 'cash';
    }
    if (groupNames.some((name) => INVESTING_GROUP_PATTERN.test(name))) {
      return 'investing';
    }
    if (groupNames.some((name) => WORKING_CAPITAL_ASSET_GROUP_PATTERN.test(name))) {
      return 'operating_working_capital';
    }
    if (CASH_NAME_PATTERN.test(ledger.name)) {
      return 'cash';
    }
    if (INVESTING_NAME_PATTERN.test(ledger.name)) {
      return 'investing';
    }
    return 'operating_working_capital';
  }

  // Liability ledgers
  if (ledger.groupLineCode === 'GRP-LIB-LOAN') {
    return 'financing';
  }
  if (ledger.groupLineCode) {
    return 'operating_working_capital';
  }
  if (groupNames.some((name) => FINANCING_GROUP_PATTERN.test(name))) {
    return 'financing';
  }
  if (FINANCING_LIABILITY_PATTERN.test(ledger.name)) {
    return 'financing';
  }
  return 'operating_working_capital';
}

function formatLineLabel(
  kind: CashFlowLineKind,
  ledger: CashFlowLedgerInput,
  amountPaise: number,
): string {
  if (kind === 'working_capital') {
    return `Change in ${ledger.name}`;
  }
  if (kind === 'investing') {
    return amountPaise < 0
      ? `Purchase / addition — ${ledger.name}`
      : `Disposal / reduction — ${ledger.name}`;
  }
  if (ledger.nature === 'equity') {
    return amountPaise >= 0
      ? `Capital / equity introduced — ${ledger.name}`
      : `Drawings / equity reduction — ${ledger.name}`;
  }
  return amountPaise >= 0
    ? `Borrowings raised — ${ledger.name}`
    : `Borrowings repaid — ${ledger.name}`;
}

function sortLines(lines: CashFlowLine[]): CashFlowLine[] {
  return [...lines].sort(
    (a, b) =>
      a.groupName.localeCompare(b.groupName, 'en-IN', { sensitivity: 'base' }) ||
      a.ledgerName.localeCompare(b.ledgerName, 'en-IN', { sensitivity: 'base' }) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Builds an indirect-method Cash Flow Statement for a single company over `[fromDate, toDate]`.
 */
export function buildCompanyCashFlow(input: BuildCompanyCashFlowInput): CompanyCashFlowReport {
  let incomePaise = 0;
  let expensesPaise = 0;
  let openingCashAndBankPaise = 0;
  let closingCashAndBankPaise = 0;

  const workingCapitalLines: CashFlowLine[] = [];
  const investingLines: CashFlowLine[] = [];
  const financingLines: CashFlowLine[] = [];
  const cashAccounts: CashFlowCashAccountRow[] = [];

  for (const ledger of input.ledgers) {
    const bucket = classifyCashFlowBucket(ledger);

    if (bucket === 'cash') {
      const openingPaise = nz(ledger.openingPaise);
      const closingPaise = nz(ledger.closingPaise);
      const periodMovementPaise = nz(ledger.periodDebitPaise - ledger.periodCreditPaise);

      openingCashAndBankPaise = nz(openingCashAndBankPaise + openingPaise);
      closingCashAndBankPaise = nz(closingCashAndBankPaise + closingPaise);

      const hasActivity = openingPaise !== 0 || closingPaise !== 0 || periodMovementPaise !== 0;
      if (hasActivity || ledger.isActiveCashAccount !== false) {
        cashAccounts.push({
          ledgerId: ledger.id,
          ledgerName: ledger.name,
          groupName: ledger.groupName,
          openingPaise,
          periodMovementPaise,
          closingPaise,
        });
      }
      continue;
    }

    if (bucket === 'pnl') {
      if (ledger.nature === 'income') {
        incomePaise = nz(incomePaise + (ledger.periodCreditPaise - ledger.periodDebitPaise));
      } else {
        expensesPaise = nz(expensesPaise + (ledger.periodDebitPaise - ledger.periodCreditPaise));
      }
      continue;
    }

    const amountPaise = nz(ledger.periodCreditPaise - ledger.periodDebitPaise);
    if (amountPaise === 0) continue;

    if (bucket === 'operating_working_capital') {
      workingCapitalLines.push({
        id: ledger.id,
        ledgerId: ledger.id,
        label: formatLineLabel('working_capital', ledger, amountPaise),
        ledgerName: ledger.name,
        groupName: ledger.groupName,
        section: 'operating',
        kind: 'working_capital',
        groupLineCode: ledger.groupLineCode ?? null,
        amountPaise,
      });
    } else if (bucket === 'investing') {
      investingLines.push({
        id: ledger.id,
        ledgerId: ledger.id,
        label: formatLineLabel('investing', ledger, amountPaise),
        ledgerName: ledger.name,
        groupName: ledger.groupName,
        section: 'investing',
        kind: 'investing',
        groupLineCode: ledger.groupLineCode ?? null,
        amountPaise,
      });
    } else {
      financingLines.push({
        id: ledger.id,
        ledgerId: ledger.id,
        label: formatLineLabel('financing', ledger, amountPaise),
        ledgerName: ledger.name,
        groupName: ledger.groupName,
        section: 'financing',
        kind: 'financing',
        groupLineCode: ledger.groupLineCode ?? null,
        amountPaise,
      });
    }
  }

  const netProfitPaise = nz(incomePaise - expensesPaise);
  const netProfitLine: CashFlowLine = {
    id: 'net-profit',
    ledgerId: null,
    label: 'Net profit before tax & adjustments',
    ledgerName: 'Net profit / (loss)',
    groupName: 'Profit & loss',
    section: 'operating',
    kind: 'net_profit',
    groupLineCode: null,
    amountPaise: netProfitPaise,
  };

  const sortedWorkingCapital = sortLines(workingCapitalLines);
  const sortedInvesting = sortLines(investingLines);
  const sortedFinancing = sortLines(financingLines);

  const operatingCashFlowPaise = nz(
    netProfitPaise + sortedWorkingCapital.reduce((sum, line) => sum + line.amountPaise, 0),
  );
  const investingCashFlowPaise = nz(
    sortedInvesting.reduce((sum, line) => sum + line.amountPaise, 0),
  );
  const financingCashFlowPaise = nz(
    sortedFinancing.reduce((sum, line) => sum + line.amountPaise, 0),
  );
  const netCashMovementPaise = nz(
    operatingCashFlowPaise + investingCashFlowPaise + financingCashFlowPaise,
  );
  const cashBalanceChangePaise = nz(closingCashAndBankPaise - openingCashAndBankPaise);
  const discrepancyPaise = nz(cashBalanceChangePaise - netCashMovementPaise);

  cashAccounts.sort(
    (a, b) =>
      a.groupName.localeCompare(b.groupName, 'en-IN', { sensitivity: 'base' }) ||
      a.ledgerName.localeCompare(b.ledgerName, 'en-IN', { sensitivity: 'base' }),
  );

  return {
    company: input.company,
    fromDate: input.fromDate,
    toDate: input.toDate,
    incomePaise,
    expensesPaise,
    netProfitPaise,
    operating: {
      key: 'operating',
      title: 'Operating activities',
      lines: [netProfitLine, ...sortedWorkingCapital],
      totalPaise: operatingCashFlowPaise,
    },
    investing: {
      key: 'investing',
      title: 'Investing activities',
      lines: sortedInvesting,
      totalPaise: investingCashFlowPaise,
    },
    financing: {
      key: 'financing',
      title: 'Financing activities',
      lines: sortedFinancing,
      totalPaise: financingCashFlowPaise,
    },
    operatingCashFlowPaise,
    investingCashFlowPaise,
    financingCashFlowPaise,
    netCashMovementPaise,
    openingCashAndBankPaise,
    closingCashAndBankPaise,
    cashBalanceChangePaise,
    discrepancyPaise,
    reconciled: discrepancyPaise === 0,
    cashAccounts,
    warnings: [...(input.warnings ?? [])],
  };
}

function emptyAmounts(companyIds: readonly string[]): Record<string, number> {
  return Object.fromEntries(companyIds.map((id) => [id, 0]));
}

function sumAmountsForFlows(
  flows: readonly CompanyCashFlowReport[],
  companyIds: readonly string[],
  pick: (flow: CompanyCashFlowReport) => number,
): ConsolidatedCashFlowAmounts {
  const companyAmounts = emptyAmounts(companyIds);
  let totalPaise = 0;
  for (const flow of flows) {
    const val = nz(pick(flow));
    companyAmounts[flow.company.id] = val;
    totalPaise = nz(totalPaise + val);
  }
  return { companyAmounts, totalPaise };
}

function buildConsolidatedSection(
  key: CashFlowSectionKey,
  title: string,
  flows: readonly CompanyCashFlowReport[],
  companyIds: readonly string[],
  totals: ConsolidatedCashFlowAmounts,
): ConsolidatedCashFlowSection {
  interface MutableRow {
    id: string;
    labels: Set<string>;
    ledgerName: string;
    groupName: string;
    section: CashFlowSectionKey;
    kind: CashFlowLineKind;
    companyAmounts: Record<string, number>;
    totalPaise: number;
  }

  const rowsByKey = new Map<string, MutableRow>();

  if (key === 'operating' && flows.length > 0) {
    const profitRow: MutableRow = {
      id: 'operating:net_profit',
      labels: new Set(['Net profit before tax & adjustments']),
      ledgerName: 'Net profit / (loss)',
      groupName: 'Profit & loss',
      section: 'operating',
      kind: 'net_profit',
      companyAmounts: emptyAmounts(companyIds),
      totalPaise: 0,
    };
    for (const flow of flows) {
      profitRow.companyAmounts[flow.company.id] = flow.netProfitPaise;
      profitRow.totalPaise = nz(profitRow.totalPaise + flow.netProfitPaise);
    }
    rowsByKey.set(profitRow.id, profitRow);
  }

  for (const flow of flows) {
    const section = flow[key];
    for (const line of section.lines) {
      if (line.kind === 'net_profit') continue;
      const mergeKey = `${key}:${line.kind}:${line.ledgerName.trim().toLowerCase()}`;
      let row = rowsByKey.get(mergeKey);
      if (!row) {
        row = {
          id: mergeKey,
          labels: new Set<string>(),
          ledgerName: line.ledgerName,
          groupName: line.groupName,
          section: key,
          kind: line.kind,
          companyAmounts: emptyAmounts(companyIds),
          totalPaise: 0,
        };
        rowsByKey.set(mergeKey, row);
      }
      row.labels.add(line.label);
      const prev = row.companyAmounts[flow.company.id] ?? 0;
      row.companyAmounts[flow.company.id] = nz(prev + line.amountPaise);
      row.totalPaise = nz(row.totalPaise + line.amountPaise);
    }
  }

  const lines: ConsolidatedCashFlowLine[] = [...rowsByKey.values()]
    .map((row) => {
      let label: string;
      if (row.labels.size === 1) {
        label = [...row.labels][0]!;
      } else if (row.kind === 'working_capital') {
        label = `Change in ${row.ledgerName}`;
      } else if (row.kind === 'investing') {
        label = `Net investing — ${row.ledgerName}`;
      } else {
        label = `Net financing — ${row.ledgerName}`;
      }
      return {
        id: row.id,
        label,
        ledgerName: row.ledgerName,
        groupName: row.groupName,
        section: row.section,
        kind: row.kind,
        companyAmounts: row.companyAmounts,
        totalPaise: row.totalPaise,
      };
    })
    .filter(
      (line) =>
        line.kind === 'net_profit' ||
        line.totalPaise !== 0 ||
        Object.values(line.companyAmounts).some((v) => v !== 0),
    )
    .sort((a, b) => {
      if (a.kind === 'net_profit' && b.kind !== 'net_profit') return -1;
      if (b.kind === 'net_profit' && a.kind !== 'net_profit') return 1;
      return (
        a.groupName.localeCompare(b.groupName, 'en-IN', { sensitivity: 'base' }) ||
        a.ledgerName.localeCompare(b.ledgerName, 'en-IN', { sensitivity: 'base' })
      );
    });

  return { key, title, lines, totals };
}

/**
 * Aggregates per-company indirect-method cash flows into a multi-company consolidated view.
 */
export function buildConsolidatedCashFlow(
  input: BuildConsolidatedCashFlowInput,
): ConsolidatedCashFlowReport {
  const companiesList = [...input.companies].sort(compareByCompanyName);
  const selectedIdsSource =
    input.selectedCompanyIds !== undefined
      ? [...input.selectedCompanyIds]
      : input.companyCashFlows.map((flow) => flow.company.id);
  const selectedSet = new Set(selectedIdsSource);

  const flowsById = new Map(input.companyCashFlows.map((flow) => [flow.company.id, flow]));
  const orderedFlows = companiesList
    .filter((company) => selectedSet.has(company.id))
    .map((company) => flowsById.get(company.id))
    .filter((flow): flow is CompanyCashFlowReport => flow !== undefined);

  // Also include any flow whose company wasn't in `input.companies` (defensive for unit tests).
  for (const flow of input.companyCashFlows) {
    if (
      selectedSet.has(flow.company.id) &&
      !orderedFlows.some((existing) => existing.company.id === flow.company.id)
    ) {
      orderedFlows.push(flow);
    }
  }

  const orderedIds = orderedFlows.map((flow) => flow.company.id);

  const operatingTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.operatingCashFlowPaise,
  );
  const investingTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.investingCashFlowPaise,
  );
  const financingTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.financingCashFlowPaise,
  );
  const netCashMovementTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.netCashMovementPaise,
  );
  const openingCashTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.openingCashAndBankPaise,
  );
  const closingCashTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.closingCashAndBankPaise,
  );
  const cashBalanceChangeTotals = sumAmountsForFlows(
    orderedFlows,
    orderedIds,
    (f) => f.cashBalanceChangePaise,
  );

  const discrepancyPaise = nz(
    cashBalanceChangeTotals.totalPaise - netCashMovementTotals.totalPaise,
  );
  const reconciled = orderedFlows.every((flow) => flow.reconciled) && discrepancyPaise === 0;
  const warnings = [...new Set(orderedFlows.flatMap((flow) => flow.warnings))];

  return {
    fromDate: input.fromDate,
    toDate: input.toDate,
    companiesList,
    selectedCompanyIds: orderedIds,
    companies: orderedFlows.map((flow) => ({
      companyId: flow.company.id,
      companyCode: flow.company.code,
      legalName: flow.company.legalName,
      status: flow.company.status,
      operatingCashFlowPaise: flow.operatingCashFlowPaise,
      investingCashFlowPaise: flow.investingCashFlowPaise,
      financingCashFlowPaise: flow.financingCashFlowPaise,
      netCashMovementPaise: flow.netCashMovementPaise,
      openingCashAndBankPaise: flow.openingCashAndBankPaise,
      closingCashAndBankPaise: flow.closingCashAndBankPaise,
      cashBalanceChangePaise: flow.cashBalanceChangePaise,
      reconciled: flow.reconciled,
    })),
    operating: buildConsolidatedSection(
      'operating',
      'Operating activities',
      orderedFlows,
      orderedIds,
      operatingTotals,
    ),
    investing: buildConsolidatedSection(
      'investing',
      'Investing activities',
      orderedFlows,
      orderedIds,
      investingTotals,
    ),
    financing: buildConsolidatedSection(
      'financing',
      'Financing activities',
      orderedFlows,
      orderedIds,
      financingTotals,
    ),
    operatingTotals,
    investingTotals,
    financingTotals,
    netCashMovementTotals,
    openingCashTotals,
    closingCashTotals,
    cashBalanceChangeTotals,
    discrepancyPaise,
    reconciled,
    warnings,
  };
}
