import {
  isAdvanceInProjectScope,
  type AdvanceStatus,
  type EmployeeAdvanceSummary,
} from './advance';
import {
  isClaimInProjectScope,
  type ClaimMethod,
  type ClaimStatus,
  type ExpenseClaimSummary,
} from './claim';
import {
  isExpenseInProjectScope,
  type OfficeExpenseStatus,
  type OfficeExpenseSummary,
} from './expense';
import type { AccountingPeriod, FinancialYear, IsoDate } from './financial-year';
import type { PettyCashFund } from './petty-cash';
import {
  isReimbursementInProjectScope,
  type EmployeeReimbursement,
  type PayableClaim,
} from './reimbursement';

export const EXPENSE_REPORT_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'posted',
  'settled',
  'outstanding',
  'rejected',
] as const;

export type ExpenseReportStatus = (typeof EXPENSE_REPORT_STATUSES)[number];

export const EXPENSE_REPORT_STATUS_LABELS: Record<ExpenseReportStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  approved: 'Approved',
  posted: 'Posted',
  settled: 'Settled',
  outstanding: 'Outstanding',
  rejected: 'Rejected',
};

export function isExpenseReportStatus(value: unknown): value is ExpenseReportStatus {
  return (
    typeof value === 'string' && (EXPENSE_REPORT_STATUSES as readonly string[]).includes(value)
  );
}

export interface ExpenseReportFilters {
  periodId: string | null;
  fromDate: IsoDate | null;
  toDate: IsoDate | null;
  employeeId: string | null;
  categoryId: string | null;
  projectId: string | null;
  siteId: string | null;
  status: ExpenseReportStatus | null;
}

export interface OfficeExpenseCategoryBreakdown {
  categoryId: string;
  categoryName: string;
  expenseCount: number;
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface OfficeExpenseReportRow {
  id: string;
  expenseNumber: string;
  expenseDate: IsoDate;
  categoryId: string;
  categoryName: string;
  partyId: string | null;
  partyName: string | null;
  vendorName: string;
  payeeLabel: string;
  description: string;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  status: OfficeExpenseStatus;
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
  voucherNumber: string | null;
}

export interface TadaClaimReportRow {
  id: string;
  claimNumber: string;
  fromDate: IsoDate;
  toDate: IsoDate;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  method: ClaimMethod;
  purpose: string;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  status: ClaimStatus;
  totalPaise: number;
  advanceAppliedPaise: number;
}

export interface AdvanceReportRow {
  id: string;
  advanceNumber: string;
  advanceDate: IsoDate;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  purpose: string;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  status: AdvanceStatus;
  amountPaise: number;
  settledPaise: number;
  outstandingPaise: number;
}

export type ReimbursementRowStatus = 'payable' | 'settled';

export const REIMBURSEMENT_ROW_STATUS_LABELS: Record<ReimbursementRowStatus, string> = {
  payable: 'Payable',
  settled: 'Settled',
};

export interface ReimbursementReportRow {
  /** Unique row key (`reimbursement:<id>` or `claim:<claimId>`). */
  id: string;
  kind: 'reimbursement' | 'payable_claim';
  reimbursementId: string | null;
  claimId: string | null;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  date: IsoDate;
  /** Primary document reference (`RMB-00001` for paid reimbursements, `CLM-00001` for payable claims). */
  reference: string;
  paymentReference: string;
  details: string;
  claimNumbers: string[];
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  status: ReimbursementRowStatus;
  amountPaise: number;
}

export interface PettyCashReportRow {
  id: string;
  fundId: string;
  fundName: string;
  custodianId: string;
  custodianCode: string;
  custodianName: string;
  entryNumber: string;
  entryDate: IsoDate;
  categoryId: string | null;
  categoryName: string;
  payeeName: string;
  description: string;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  status: 'posted';
  amountPaise: number;
}

export interface ExpenseReportTotals {
  officeExpenseTotalPaise: number;
  officeExpenseCount: number;
  tadaClaimTotalPaise: number;
  tadaClaimCount: number;
  advanceIssuedPaise: number;
  advanceSettledPaise: number;
  advanceOutstandingPaise: number;
  advanceCount: number;
  reimbursementPaidPaise: number;
  reimbursementPayablePaise: number;
  reimbursementCount: number;
  pettyCashExpensePaise: number;
  pettyCashReplenishmentPaise: number;
  pettyCashAdjustmentPaise: number;
  pettyCashVoucherCount: number;
}

export interface ExpenseReport {
  filters: ExpenseReportFilters;
  periodLabel: string | null;
  totals: ExpenseReportTotals;
  officeExpenses: {
    totalPaise: number;
    byCategory: OfficeExpenseCategoryBreakdown[];
    rows: OfficeExpenseReportRow[];
  };
  tadaClaims: {
    totalPaise: number;
    rows: TadaClaimReportRow[];
  };
  advances: {
    issuedPaise: number;
    settledPaise: number;
    outstandingPaise: number;
    rows: AdvanceReportRow[];
  };
  reimbursements: {
    paidPaise: number;
    payablePaise: number;
    rows: ReimbursementReportRow[];
  };
  pettyCash: {
    expensePaise: number;
    replenishmentPaise: number;
    adjustmentPaise: number;
    rows: PettyCashReportRow[];
  };
}

export interface ExpenseReportInputs {
  officeExpenses: readonly OfficeExpenseSummary[];
  tadaClaims: readonly ExpenseClaimSummary[];
  advances: readonly EmployeeAdvanceSummary[];
  reimbursements: readonly EmployeeReimbursement[];
  payableClaims: readonly PayableClaim[];
  pettyCashFunds: readonly PettyCashFund[];
  projectLabels?: ReadonlyMap<string, string>;
  siteLabels?: ReadonlyMap<string, string>;
  periodLabel?: string | null;
}

export type ResolvedExpenseReportDateRange =
  | {
      kind: 'ok';
      periodId: string | null;
      periodLabel: string | null;
      fromDate: IsoDate | null;
      toDate: IsoDate | null;
    }
  | { kind: 'period-not-found' }
  | { kind: 'invalid-range'; message: string };

/**
 * Resolves an optional accounting period ID and/or custom `fromDate` / `toDate` bounds
 * into canonical inclusive ISO dates.
 */
export function resolveExpenseReportDateRange(
  query: {
    periodId?: string | null;
    fromDate?: IsoDate | null;
    toDate?: IsoDate | null;
  },
  financialYears: readonly Pick<FinancialYear, 'periods'>[],
): ResolvedExpenseReportDateRange {
  let matchedPeriod: AccountingPeriod | null = null;
  const periodId = query.periodId?.trim() || null;

  if (periodId) {
    for (const year of financialYears) {
      const found = year.periods.find((period) => period.id === periodId);
      if (found) {
        matchedPeriod = found;
        break;
      }
    }
    if (!matchedPeriod) {
      return { kind: 'period-not-found' };
    }
  }

  const fromDate = query.fromDate?.trim() || matchedPeriod?.startDate || null;
  const toDate = query.toDate?.trim() || matchedPeriod?.endDate || null;

  if (fromDate && toDate && toDate < fromDate) {
    return {
      kind: 'invalid-range',
      message: 'To date cannot be earlier than from date.',
    };
  }

  return {
    kind: 'ok',
    periodId,
    periodLabel: matchedPeriod?.label ?? null,
    fromDate,
    toDate,
  };
}

function inDateRange(date: IsoDate, fromDate: IsoDate | null, toDate: IsoDate | null): boolean {
  if (fromDate && date < fromDate) return false;
  if (toDate && date > toDate) return false;
  return true;
}

function matchesOfficeExpenseStatus(
  expenseStatus: OfficeExpenseStatus,
  filterStatus: ExpenseReportStatus | null,
): boolean {
  if (filterStatus === null) return expenseStatus !== 'rejected';
  switch (filterStatus) {
    case 'draft':
      return expenseStatus === 'draft';
    case 'submitted':
      return expenseStatus === 'submitted';
    case 'approved':
      return expenseStatus === 'approved';
    case 'posted':
      return expenseStatus === 'posted';
    case 'rejected':
      return expenseStatus === 'rejected';
    case 'settled':
    case 'outstanding':
      return false;
  }
}

function matchesTadaClaimStatus(
  claimStatus: ClaimStatus,
  filterStatus: ExpenseReportStatus | null,
): boolean {
  if (filterStatus === null) return claimStatus !== 'rejected';
  switch (filterStatus) {
    case 'draft':
      return claimStatus === 'draft';
    case 'submitted':
      return claimStatus === 'submitted' || claimStatus === 'returned';
    case 'approved':
      return claimStatus === 'approved';
    case 'posted':
      return claimStatus === 'posted';
    case 'settled':
      return claimStatus === 'settled';
    case 'rejected':
      return claimStatus === 'rejected';
    case 'outstanding':
      return false;
  }
}

function matchesAdvanceStatus(
  advanceStatus: AdvanceStatus,
  filterStatus: ExpenseReportStatus | null,
): boolean {
  if (filterStatus === null) return true;
  switch (filterStatus) {
    case 'settled':
      return advanceStatus === 'settled';
    case 'outstanding':
      return advanceStatus === 'open' || advanceStatus === 'part_settled';
    case 'draft':
    case 'submitted':
    case 'approved':
    case 'posted':
    case 'rejected':
      return false;
  }
}

function matchesReimbursementStatus(
  rowStatus: ReimbursementRowStatus,
  filterStatus: ExpenseReportStatus | null,
): boolean {
  if (filterStatus === null) return true;
  switch (filterStatus) {
    case 'settled':
      return rowStatus === 'settled';
    case 'outstanding':
      return rowStatus === 'payable';
    case 'draft':
    case 'submitted':
    case 'approved':
    case 'posted':
    case 'rejected':
      return false;
  }
}

function matchesPettyCashStatus(filterStatus: ExpenseReportStatus | null): boolean {
  return filterStatus === null || filterStatus === 'posted';
}

function resolveLabel(
  id: string | null,
  fallback: string | null | undefined,
  labels?: ReadonlyMap<string, string>,
): string | null {
  if (!id) return null;
  return labels?.get(id) ?? fallback ?? null;
}

/**
 * Restricts all 5 expense report streams strictly to records belonging to `assignedProjectIds`
 * for project-scoped roles (e.g. `project_manager`).
 */
export function scopeExpenseReportInputsToProjects(
  inputs: ExpenseReportInputs,
  assignedProjectIds: ReadonlySet<string>,
): ExpenseReportInputs {
  const officeExpenses = inputs.officeExpenses.filter((expense) =>
    isExpenseInProjectScope(expense, assignedProjectIds),
  );
  const tadaClaims = inputs.tadaClaims.filter((claim) =>
    isClaimInProjectScope(claim, assignedProjectIds),
  );
  const inScopeClaimIds = new Set(tadaClaims.map((claim) => claim.id));
  const advances = inputs.advances.filter((advance) =>
    isAdvanceInProjectScope(advance, assignedProjectIds),
  );
  const reimbursements = inputs.reimbursements.filter((reimbursement) =>
    isReimbursementInProjectScope(reimbursement, inScopeClaimIds),
  );
  const payableClaims = inputs.payableClaims.filter((payable) =>
    inScopeClaimIds.has(payable.claimId),
  );
  const pettyCashFunds: PettyCashFund[] = inputs.pettyCashFunds
    .map((fund) => {
      const entries = fund.entries.filter((entry) => {
        const effectiveProjectId = entry.projectId ?? fund.projectId;
        return effectiveProjectId !== null && assignedProjectIds.has(effectiveProjectId);
      });
      const reconciliations =
        fund.projectId !== null && assignedProjectIds.has(fund.projectId)
          ? fund.reconciliations
          : [];
      return { ...fund, entries, reconciliations };
    })
    .filter((fund) => fund.entries.length > 0 || fund.reconciliations.length > 0);

  return {
    ...inputs,
    officeExpenses,
    tadaClaims,
    advances,
    reimbursements,
    payableClaims,
    pettyCashFunds,
  };
}

/**
 * Pure domain aggregation & multi-dimensional filtering across all five Phase 4 streams:
 * 1. Office expenses (with category breakdown)
 * 2. TA/DA claims
 * 3. Employee advances
 * 4. Employee reimbursements (paid `RMB-...` payments + open payable claims)
 * 5. Petty cash vouchers & fund movements
 *
 * Filter semantics:
 * - Date range (`fromDate`..`toDate` inclusive):
 *   `expenseDate` (office expenses), `fromDate` (TA/DA claims & unpaid payable claims),
 *   `advanceDate` (employee advances), `paymentDate` (paid reimbursements),
 *   `entryDate` / `countDate` (petty cash entries & reconciliations).
 * - Employee (`employeeId`):
 *   `partyId === employeeId` on office expenses, `employeeId` on TA/DA claims, advances, and
 *   reimbursements, and `fund.custodianId === employeeId` on petty cash.
 * - Category (`categoryId`):
 *   `categoryId` on office expenses and petty cash expense vouchers; non-category streams
 *   (TA/DA claims, advances, reimbursements, and petty cash replenishments/adjustments) return 0.
 * - Project (`projectId`) & Site (`siteId`):
 *   Matched directly on office expenses, TA/DA claims, and advances; via `entry ?? fund` on
 *   petty cash; and via linked claims on employee reimbursements.
 * - Status (`status`):
 *   `null` includes all non-rejected records; `{ draft, submitted, approved, posted, settled, outstanding }`
 *   form a mutually-exclusive partition of all non-rejected records across all 5 streams.
 */
export function buildExpenseReport(
  inputs: ExpenseReportInputs,
  rawFilters?: Partial<ExpenseReportFilters>,
): ExpenseReport {
  const filters: ExpenseReportFilters = {
    periodId: rawFilters?.periodId?.trim() || null,
    fromDate: rawFilters?.fromDate?.trim() || null,
    toDate: rawFilters?.toDate?.trim() || null,
    employeeId: rawFilters?.employeeId?.trim() || null,
    categoryId: rawFilters?.categoryId?.trim() || null,
    projectId: rawFilters?.projectId?.trim() || null,
    siteId: rawFilters?.siteId?.trim() || null,
    status: rawFilters?.status ?? null,
  };

  const { projectLabels, siteLabels } = inputs;
  const claimsById = new Map(inputs.tadaClaims.map((claim) => [claim.id, claim]));

  // 1. Office expenses
  const officeExpenseRows: OfficeExpenseReportRow[] = inputs.officeExpenses
    .filter((expense) => {
      if (!inDateRange(expense.expenseDate, filters.fromDate, filters.toDate)) return false;
      if (filters.employeeId && expense.partyId !== filters.employeeId) return false;
      if (filters.categoryId && expense.categoryId !== filters.categoryId) return false;
      if (filters.projectId && expense.projectId !== filters.projectId) return false;
      if (filters.siteId && expense.siteId !== filters.siteId) return false;
      if (!matchesOfficeExpenseStatus(expense.status, filters.status)) return false;
      return true;
    })
    .sort(
      (a, b) =>
        b.expenseDate.localeCompare(a.expenseDate) ||
        b.expenseNumber.localeCompare(a.expenseNumber),
    )
    .map((expense) => ({
      id: expense.id,
      expenseNumber: expense.expenseNumber,
      expenseDate: expense.expenseDate,
      categoryId: expense.categoryId,
      categoryName: expense.categoryName,
      partyId: expense.partyId,
      partyName: expense.partyName,
      vendorName: expense.vendorName,
      payeeLabel:
        expense.payeeLabel?.trim() || expense.partyName?.trim() || expense.vendorName?.trim() || '',
      description: expense.description,
      projectId: expense.projectId,
      projectName: resolveLabel(expense.projectId, expense.projectName, projectLabels),
      siteId: expense.siteId,
      siteName: resolveLabel(expense.siteId, expense.siteName, siteLabels),
      status: expense.status,
      amountPaise: expense.amountPaise,
      taxPaise: expense.taxPaise,
      totalPaise: expense.totalPaise,
      voucherNumber: expense.voucher?.number ?? null,
    }));

  const categoryMap = new Map<string, OfficeExpenseCategoryBreakdown>();
  let officeExpenseTotalPaise = 0;
  for (const row of officeExpenseRows) {
    officeExpenseTotalPaise += row.totalPaise;
    const existing = categoryMap.get(row.categoryId);
    if (existing) {
      existing.expenseCount += 1;
      existing.amountPaise += row.amountPaise;
      existing.taxPaise += row.taxPaise;
      existing.totalPaise += row.totalPaise;
    } else {
      categoryMap.set(row.categoryId, {
        categoryId: row.categoryId,
        categoryName: row.categoryName,
        expenseCount: 1,
        amountPaise: row.amountPaise,
        taxPaise: row.taxPaise,
        totalPaise: row.totalPaise,
      });
    }
  }
  const officeExpensesByCategory = [...categoryMap.values()].sort(
    (a, b) => b.totalPaise - a.totalPaise || a.categoryName.localeCompare(b.categoryName),
  );

  // 2. TA/DA claims (non-category stream -> 0 when category filter is set)
  const tadaClaimRows: TadaClaimReportRow[] = filters.categoryId
    ? []
    : inputs.tadaClaims
        .filter((claim) => {
          if (!inDateRange(claim.fromDate, filters.fromDate, filters.toDate)) return false;
          if (filters.employeeId && claim.employeeId !== filters.employeeId) return false;
          if (filters.projectId && claim.projectId !== filters.projectId) return false;
          if (filters.siteId && claim.siteId !== filters.siteId) return false;
          if (!matchesTadaClaimStatus(claim.status, filters.status)) return false;
          return true;
        })
        .sort(
          (a, b) =>
            b.fromDate.localeCompare(a.fromDate) || b.claimNumber.localeCompare(a.claimNumber),
        )
        .map((claim) => ({
          id: claim.id,
          claimNumber: claim.claimNumber,
          fromDate: claim.fromDate,
          toDate: claim.toDate,
          employeeId: claim.employeeId,
          employeeCode: claim.employeeCode,
          employeeName: claim.employeeName,
          method: claim.method,
          purpose: claim.purpose,
          projectId: claim.projectId,
          projectName: resolveLabel(claim.projectId, claim.projectName, projectLabels),
          siteId: claim.siteId,
          siteName: resolveLabel(claim.siteId, claim.siteName, siteLabels),
          status: claim.status,
          totalPaise: claim.totalPaise,
          advanceAppliedPaise: claim.advanceAppliedPaise ?? 0,
        }));

  let tadaClaimTotalPaise = 0;
  for (const row of tadaClaimRows) {
    tadaClaimTotalPaise += row.totalPaise;
  }

  // 3. Employee advances (non-category stream -> 0 when category filter is set)
  const advanceRows: AdvanceReportRow[] = filters.categoryId
    ? []
    : inputs.advances
        .filter((advance) => {
          if (!inDateRange(advance.advanceDate, filters.fromDate, filters.toDate)) return false;
          if (filters.employeeId && advance.employeeId !== filters.employeeId) return false;
          if (filters.projectId && advance.projectId !== filters.projectId) return false;
          if (filters.siteId && advance.siteId !== filters.siteId) return false;
          if (!matchesAdvanceStatus(advance.status, filters.status)) return false;
          return true;
        })
        .sort(
          (a, b) =>
            b.advanceDate.localeCompare(a.advanceDate) ||
            b.advanceNumber.localeCompare(a.advanceNumber),
        )
        .map((advance) => ({
          id: advance.id,
          advanceNumber: advance.advanceNumber,
          advanceDate: advance.advanceDate,
          employeeId: advance.employeeId,
          employeeCode: advance.employeeCode,
          employeeName: advance.employeeName,
          purpose: advance.purpose,
          projectId: advance.projectId,
          projectName: resolveLabel(advance.projectId, advance.projectName, projectLabels),
          siteId: advance.siteId,
          siteName: resolveLabel(advance.siteId, advance.siteName, siteLabels),
          status: advance.status,
          amountPaise: advance.amountPaise,
          settledPaise: advance.settledPaise,
          outstandingPaise: advance.outstandingPaise,
        }));

  let advanceIssuedPaise = 0;
  let advanceSettledPaise = 0;
  let advanceOutstandingPaise = 0;
  for (const row of advanceRows) {
    advanceIssuedPaise += row.amountPaise;
    advanceSettledPaise += row.settledPaise;
    advanceOutstandingPaise += row.outstandingPaise;
  }

  // 4. Employee reimbursements (paid RMB-... payments + open payable claims)
  const reimbursementRows: ReimbursementReportRow[] = [];
  let reimbursementPaidPaise = 0;
  let reimbursementPayablePaise = 0;

  if (!filters.categoryId) {
    if (matchesReimbursementStatus('settled', filters.status)) {
      for (const reimbursement of inputs.reimbursements) {
        if (!inDateRange(reimbursement.paymentDate, filters.fromDate, filters.toDate)) continue;
        if (filters.employeeId && reimbursement.employeeId !== filters.employeeId) continue;

        const hasDimFilter = Boolean(filters.projectId || filters.siteId);
        const matchingLinks = reimbursement.claims.filter((link) => {
          const linkedClaim = claimsById.get(link.claimId);
          const linkProjectId = linkedClaim?.projectId ?? null;
          const linkSiteId = linkedClaim?.siteId ?? null;
          if (filters.projectId && linkProjectId !== filters.projectId) return false;
          if (filters.siteId && linkSiteId !== filters.siteId) return false;
          return true;
        });

        if (hasDimFilter && matchingLinks.length === 0) continue;

        const amountPaise = hasDimFilter
          ? matchingLinks.reduce((sum, link) => sum + link.amountPaise, 0)
          : reimbursement.amountPaise;
        if (amountPaise <= 0) continue;

        const activeLinks = hasDimFilter ? matchingLinks : reimbursement.claims;
        const distinctProjectIds = [
          ...new Set(
            activeLinks
              .map((link) => claimsById.get(link.claimId)?.projectId ?? null)
              .filter((id): id is string => id !== null),
          ),
        ];
        const distinctSiteIds = [
          ...new Set(
            activeLinks
              .map((link) => claimsById.get(link.claimId)?.siteId ?? null)
              .filter((id): id is string => id !== null),
          ),
        ];

        const singleProjectId = distinctProjectIds.length === 1 ? distinctProjectIds[0]! : null;
        const singleProjectClaim = singleProjectId
          ? activeLinks
              .map((link) => claimsById.get(link.claimId))
              .find((claim) => claim?.projectId === singleProjectId)
          : undefined;
        const projectName =
          distinctProjectIds.length === 0
            ? null
            : distinctProjectIds.length === 1
              ? resolveLabel(singleProjectId, singleProjectClaim?.projectName, projectLabels)
              : distinctProjectIds
                  .map((id) => resolveLabel(id, undefined, projectLabels) ?? id)
                  .join(', ');

        const singleSiteId = distinctSiteIds.length === 1 ? distinctSiteIds[0]! : null;
        const singleSiteClaim = singleSiteId
          ? activeLinks
              .map((link) => claimsById.get(link.claimId))
              .find((claim) => claim?.siteId === singleSiteId)
          : undefined;
        const siteName =
          distinctSiteIds.length === 0
            ? null
            : distinctSiteIds.length === 1
              ? resolveLabel(singleSiteId, singleSiteClaim?.siteName, siteLabels)
              : distinctSiteIds
                  .map((id) => resolveLabel(id, undefined, siteLabels) ?? id)
                  .join(', ');

        const claimNumbers =
          activeLinks.length > 0
            ? activeLinks.map((link) => link.claimNumber)
            : reimbursement.claimNumbers;

        reimbursementPaidPaise += amountPaise;
        reimbursementRows.push({
          id: `reimbursement:${reimbursement.id}`,
          kind: 'reimbursement',
          reimbursementId: reimbursement.id,
          claimId: null,
          employeeId: reimbursement.employeeId,
          employeeCode: reimbursement.employeeCode,
          employeeName: reimbursement.employeeName,
          date: reimbursement.paymentDate,
          reference: reimbursement.reimbursementNumber,
          paymentReference: reimbursement.reference,
          details: reimbursement.reference
            ? `${claimNumbers.join(', ')} · Ref: ${reimbursement.reference}`
            : claimNumbers.join(', '),
          claimNumbers,
          projectId: singleProjectId,
          projectName,
          siteId: singleSiteId,
          siteName,
          status: 'settled',
          amountPaise,
        });
      }
    }

    if (matchesReimbursementStatus('payable', filters.status)) {
      for (const payable of inputs.payableClaims) {
        if (payable.payablePaise <= 0) continue;
        if (!inDateRange(payable.fromDate, filters.fromDate, filters.toDate)) continue;
        if (filters.employeeId && payable.employeeId !== filters.employeeId) continue;

        const fullClaim = claimsById.get(payable.claimId);
        const claimProjectId = payable.projectId ?? fullClaim?.projectId ?? null;
        const claimSiteId = fullClaim?.siteId ?? null;
        if (filters.projectId && claimProjectId !== filters.projectId) continue;
        if (filters.siteId && claimSiteId !== filters.siteId) continue;

        reimbursementPayablePaise += payable.payablePaise;
        reimbursementRows.push({
          id: `claim:${payable.claimId}`,
          kind: 'payable_claim',
          reimbursementId: null,
          claimId: payable.claimId,
          employeeId: payable.employeeId,
          employeeCode: payable.employeeCode,
          employeeName: payable.employeeName,
          date: payable.fromDate,
          reference: payable.claimNumber,
          paymentReference: '',
          details: payable.purpose,
          claimNumbers: [payable.claimNumber],
          projectId: claimProjectId,
          projectName: resolveLabel(
            claimProjectId,
            payable.projectName ?? fullClaim?.projectName,
            projectLabels,
          ),
          siteId: claimSiteId,
          siteName: resolveLabel(claimSiteId, fullClaim?.siteName, siteLabels),
          status: 'payable',
          amountPaise: payable.payablePaise,
        });
      }
    }
  }

  reimbursementRows.sort(
    (a, b) => b.date.localeCompare(a.date) || b.reference.localeCompare(a.reference),
  );

  // 5. Petty cash vouchers & fund movements
  const pettyCashRows: PettyCashReportRow[] = [];
  let pettyCashExpensePaise = 0;
  let pettyCashReplenishmentPaise = 0;
  let pettyCashAdjustmentPaise = 0;

  if (matchesPettyCashStatus(filters.status)) {
    for (const fund of inputs.pettyCashFunds) {
      if (filters.employeeId && fund.custodianId !== filters.employeeId) continue;

      for (const entry of fund.entries) {
        if (!inDateRange(entry.entryDate, filters.fromDate, filters.toDate)) continue;

        const effectiveProjectId = entry.projectId ?? fund.projectId;
        const effectiveSiteId = entry.siteId ?? fund.siteId;
        if (filters.projectId && effectiveProjectId !== filters.projectId) continue;
        if (filters.siteId && effectiveSiteId !== filters.siteId) continue;

        if (entry.entryType === 'expense') {
          if (filters.categoryId && entry.categoryId !== filters.categoryId) continue;
          pettyCashExpensePaise += entry.amountPaise;
          pettyCashRows.push({
            id: entry.id,
            fundId: fund.id,
            fundName: fund.name,
            custodianId: fund.custodianId,
            custodianCode: fund.custodianCode,
            custodianName: fund.custodianName,
            entryNumber: entry.entryNumber,
            entryDate: entry.entryDate,
            categoryId: entry.categoryId,
            categoryName: entry.categoryName ?? 'Uncategorized',
            payeeName: entry.payeeName.trim() || entry.partyName?.trim() || '',
            description: entry.description,
            projectId: effectiveProjectId,
            projectName: resolveLabel(
              effectiveProjectId,
              entry.projectName ?? fund.projectName,
              projectLabels,
            ),
            siteId: effectiveSiteId,
            siteName: resolveLabel(effectiveSiteId, entry.siteName ?? fund.siteName, siteLabels),
            status: 'posted',
            amountPaise: entry.amountPaise,
          });
        } else if (!filters.categoryId) {
          pettyCashReplenishmentPaise += entry.amountPaise;
        }
      }

      if (!filters.categoryId) {
        for (const rec of fund.reconciliations) {
          if (!inDateRange(rec.countDate, filters.fromDate, filters.toDate)) continue;
          if (filters.projectId && fund.projectId !== filters.projectId) continue;
          if (filters.siteId && fund.siteId !== filters.siteId) continue;
          pettyCashAdjustmentPaise += rec.differencePaise;
        }
      }
    }
  }

  pettyCashRows.sort(
    (a, b) => b.entryDate.localeCompare(a.entryDate) || b.entryNumber.localeCompare(a.entryNumber),
  );

  const totals: ExpenseReportTotals = {
    officeExpenseTotalPaise,
    officeExpenseCount: officeExpenseRows.length,
    tadaClaimTotalPaise,
    tadaClaimCount: tadaClaimRows.length,
    advanceIssuedPaise,
    advanceSettledPaise,
    advanceOutstandingPaise,
    advanceCount: advanceRows.length,
    reimbursementPaidPaise,
    reimbursementPayablePaise,
    reimbursementCount: reimbursementRows.length,
    pettyCashExpensePaise,
    pettyCashReplenishmentPaise,
    pettyCashAdjustmentPaise,
    pettyCashVoucherCount: pettyCashRows.length,
  };

  return {
    filters,
    periodLabel: inputs.periodLabel ?? null,
    totals,
    officeExpenses: {
      totalPaise: officeExpenseTotalPaise,
      byCategory: officeExpensesByCategory,
      rows: officeExpenseRows,
    },
    tadaClaims: {
      totalPaise: tadaClaimTotalPaise,
      rows: tadaClaimRows,
    },
    advances: {
      issuedPaise: advanceIssuedPaise,
      settledPaise: advanceSettledPaise,
      outstandingPaise: advanceOutstandingPaise,
      rows: advanceRows,
    },
    reimbursements: {
      paidPaise: reimbursementPaidPaise,
      payablePaise: reimbursementPayablePaise,
      rows: reimbursementRows,
    },
    pettyCash: {
      expensePaise: pettyCashExpensePaise,
      replenishmentPaise: pettyCashReplenishmentPaise,
      adjustmentPaise: pettyCashAdjustmentPaise,
      rows: pettyCashRows,
    },
  };
}
