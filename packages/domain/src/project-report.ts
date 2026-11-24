import { allocateProportionally } from './ageing';
import { isWorkEntryEligibleForBilling } from './agreed-rate';
import {
  billNetPayable,
  NO_DEDUCTIONS,
  type BillDeductions,
  type BillStatus,
} from './bill';
import type { BillableCostItem } from './billable';
import { buildBudgetVsActual, type BudgetVsActualReport } from './budget-vs-actual';
import { billOutstanding } from './debit-note';
import type { DimensionValue } from './dimension';
import { equipmentHireBillIds } from './equipment';
import { resolveExpenseReportDateRange } from './expense-report';
import type { IsoDate } from './financial-year';
import {
  INVOICE_BILLING_MODES,
  invoiceOutstanding,
  invoiceRetentionHeld,
  type InvoiceBillingMode,
  type InvoiceStatus,
} from './invoice';
import { isLabourParty } from './labour';
import type { Ledger } from './ledger';
import { stockBillIds } from './material';
import { isMilestoneEligibleForBilling } from './milestone';
import type { Party, PartyType } from './party';
import {
  normalizeProjectBudgets,
  type ProjectCategoryBudgets,
  type ProjectCostCategory,
  type ProjectDetail,
  type ProjectStatus,
} from './project';
import {
  buildProjectCostSummary,
  resolveProjectCostCategory,
  UNASSIGNED_PROJECT_SITE_FILTER,
  type ProjectCostBillInput,
  type ProjectCostInputs,
  type ProjectCostReport,
} from './project-cost';
import {
  buildProjectProfitability,
  type ProjectOverheadAllocation,
  type ProjectProfitability,
} from './project-profitability';
import {
  computeApprovedVariationsPaise,
  isVariationEligibleForBilling,
  summarizeProjectVariations,
  type ProjectVariationSummary,
} from './variation';

export const INVOICE_BILLING_MODE_LABELS: Record<InvoiceBillingMode, string> = {
  standard: 'Standard',
  exact_cost: 'Exact cost',
  cost_plus: 'Cost-plus',
  agreed_rate: 'Agreed rate',
  milestone: 'Milestone',
  variation: 'Variation',
};

export const resolveProjectReportDateRange = resolveExpenseReportDateRange;

export interface ProjectReportFilters {
  projectId: string | null;
  siteId: string | null;
  periodId: string | null;
  fromDate: IsoDate | null;
  toDate: IsoDate | null;
}

export interface ProjectReportProjectInfo {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  clientId: string | null;
  clientName: string | null;
  managerName: string | null;
  location: string;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  contractValuePaise: number;
  approvedVariationsPaise: number;
  effectiveContractValuePaise: number;
  totalBudgetPaise: number;
  sites: {
    id: string;
    code: string;
    name: string;
    active: boolean;
    status: ProjectStatus;
  }[];
}

export interface ProjectReportSummaryKpis {
  effectiveContractValuePaise: number;
  baseContractValuePaise: number;
  approvedVariationsPaise: number;
  billedRevenuePaise: number;
  unbilledContractPaise: number;
  directCostsPaise: number;
  allocatedOverheadsPaise: number;
  totalCostsPaise: number;
  grossMarginPaise: number;
  netMarginPaise: number;
  marginPercent: number | null;
  contractorNetPayablePaise: number;
  contractorOutstandingPaise: number;
  contractorRetentionBalancePaise: number;
  unbilledBacklogPaise: number;
  totalCommittedPaise: number;
}

export interface ProjectReportCommittedLineRow {
  id: string;
  billId: string;
  billNumber: string;
  invoiceDate: IsoDate;
  status: BillStatus;
  partyId: string;
  partyName: string;
  category: ProjectCostCategory;
  siteId: string | null;
  siteLabel: string | null;
  ledgerName: string;
  description: string;
  amountPaise: number;
}

export interface ProjectReportBudgetVariance extends BudgetVsActualReport {
  committedBillCount: number;
  committedLineCount: number;
  committedLines: ProjectReportCommittedLineRow[];
}

export interface ProjectReportInvoiceInput {
  id: string;
  invoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  partyId: string;
  partyName: string;
  projectId: string | null;
  siteId: string | null;
  siteName?: string | null;
  status: InvoiceStatus;
  billingMode?: InvoiceBillingMode;
  markupPaise?: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  retentionPaise: number;
  retentionReleasedPaise: number;
  receivedPaise: number;
  creditNotePaise: number;
  nettedPaise: number;
  creditNotes?: readonly {
    id: string;
    creditNoteNumber: string;
    noteDate: IsoDate;
    reason: string;
    amountPaise: number;
    taxPaise: number;
    totalPaise: number;
  }[];
}

export interface ProjectReportInvoiceRow {
  id: string;
  invoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  partyId: string;
  partyName: string;
  siteId: string | null;
  siteName: string | null;
  status: InvoiceStatus;
  billingMode: InvoiceBillingMode;
  markupPaise: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  retentionPaise: number;
  retentionReleasedPaise: number;
  retentionHeldPaise: number;
  creditNotePaise: number;
  receivedPaise: number;
  nettedPaise: number;
  outstandingPaise: number;
}

export interface ProjectReportBillingModeRow {
  billingMode: InvoiceBillingMode;
  label: string;
  invoiceCount: number;
  subtotalPaise: number;
  markupPaise: number;
  taxPaise: number;
  totalPaise: number;
  retentionHeldPaise: number;
}

export interface ProjectReportCreditNoteRow {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  creditNoteNumber: string;
  noteDate: IsoDate;
  reason: string;
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface ProjectReportUnbilledBacklog {
  billableCostsCount: number;
  billableCostsPaise: number;
  agreedRateCount: number;
  agreedRatePaise: number;
  milestonesCount: number;
  milestonesPaise: number;
  variationsCount: number;
  variationsPaise: number;
  totalCount: number;
  totalPaise: number;
}

export interface ProjectReportBilling {
  postedCount: number;
  unpostedCount: number;
  creditNoteCount: number;
  grossBilledSubtotalPaise: number;
  postedMarkupPaise: number;
  postedTaxPaise: number;
  postedTotalPaise: number;
  postedRetentionPaise: number;
  postedRetentionReleasedPaise: number;
  postedRetentionHeldPaise: number;
  postedReceivedPaise: number;
  postedNettedPaise: number;
  postedOutstandingPaise: number;
  creditNoteSubtotalPaise: number;
  creditNoteTaxPaise: number;
  creditNoteTotalPaise: number;
  netBilledRevenuePaise: number;
  unpostedSubtotalPaise: number;
  unpostedTaxPaise: number;
  unpostedTotalPaise: number;
  byBillingMode: ProjectReportBillingModeRow[];
  postedInvoices: ProjectReportInvoiceRow[];
  unpostedInvoices: ProjectReportInvoiceRow[];
  invoices: ProjectReportInvoiceRow[];
  creditNotes: ProjectReportCreditNoteRow[];
  unbilledBacklog: ProjectReportUnbilledBacklog;
}

export interface ProjectReportContractorTotals {
  billCount: number;
  subtotalPaise: number;
  taxPaise: number;
  grossTotalPaise: number;
  advanceRecoveryPaise: number;
  retentionHeldPaise: number;
  recoveryPaise: number;
  otherDeductionPaise: number;
  totalDeductionsPaise: number;
  tdsPaise: number;
  netPayablePaise: number;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise: number;
  outstandingPaise: number;
  retentionReleasedPaise: number;
  retentionBalancePaise: number;
}

export interface ProjectReportContractorSummaryRow extends ProjectReportContractorTotals {
  partyId: string;
  partyName: string;
  partyType: 'labour_contractor' | 'subcontractor';
}

export interface ProjectReportContractorBillRow {
  id: string;
  billId: string;
  partyId: string;
  partyName: string;
  partyType: 'labour_contractor' | 'subcontractor';
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  siteLabels: string[];
  allocated: boolean;
  subtotalPaise: number;
  taxPaise: number;
  grossTotalPaise: number;
  advanceRecoveryPaise: number;
  retentionHeldPaise: number;
  recoveryPaise: number;
  otherDeductionPaise: number;
  totalDeductionsPaise: number;
  tdsPaise: number;
  netPayablePaise: number;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise: number;
  outstandingPaise: number;
  retentionReleasedPaise: number;
  retentionBalancePaise: number;
}

export interface ProjectReportContractorCosts {
  totals: ProjectReportContractorTotals;
  byContractor: ProjectReportContractorSummaryRow[];
  bills: ProjectReportContractorBillRow[];
}

export interface ProjectReportProfitability extends ProjectProfitability {
  variations: ProjectVariationSummary;
  overheads: ProjectOverheadAllocation[];
}

export interface ProjectReportPack {
  filters: ProjectReportFilters;
  periodLabel: string | null;
  project: ProjectReportProjectInfo | null;
  summary: ProjectReportSummaryKpis;
  costs: ProjectCostReport;
  budgetVariance: ProjectReportBudgetVariance;
  billing: ProjectReportBilling;
  contractorCosts: ProjectReportContractorCosts;
  profitability: ProjectReportProfitability;
}

export interface ProjectReportBillLineInput {
  lineNo: number;
  description: string;
  ledgerId: string;
  ledgerName: string;
  amountPaise: number;
  taxPaise: number;
  projectId: string | null;
  siteId: string | null;
  costCategory?: ProjectCostCategory | null;
}

export interface ProjectReportBillInput {
  id: string;
  partyId: string;
  partyName: string;
  partyType?: PartyType;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  status: BillStatus;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  tdsPaise: number;
  deductions?: BillDeductions | null;
  paidPaise: number;
  debitNotePaise: number;
  nettedPaise?: number;
  retentionReleasedPaise?: number;
  lines: readonly ProjectReportBillLineInput[];
  debitNotes?: ProjectCostBillInput['debitNotes'];
  voucher?: { id: string; number: string | null } | null;
}

export interface ProjectReportInputs {
  project: ProjectDetail;
  sites?: readonly Pick<DimensionValue, 'id' | 'code' | 'name' | 'projectId' | 'active'>[];
  ledgers?: readonly Pick<Ledger, 'id' | 'name' | 'nature' | 'costCategory'>[];
  parties?: readonly Pick<Party, 'id' | 'code' | 'name' | 'type'>[];
  /**
   * Optional pre-computed cost summary (for example from `loadProjectCostsInTx` on the server).
   * When omitted, `buildProjectReportPack` computes it via `buildProjectCostSummary`.
   */
  costSummary?: ProjectCostReport;
  bills?: readonly ProjectReportBillInput[];
  officeExpenses?: ProjectCostInputs['officeExpenses'];
  expenseClaims?: ProjectCostInputs['expenseClaims'];
  pettyCashFunds?: ProjectCostInputs['pettyCashFunds'];
  vouchers?: ProjectCostInputs['vouchers'];
  additionalLinkedVoucherIds?: ProjectCostInputs['additionalLinkedVoucherIds'];
  invoices?: readonly ProjectReportInvoiceInput[];
  readyBillableCosts?: readonly BillableCostItem[];
  periodLabel?: string | null;
}

interface SiteLookup {
  id: string;
  code: string;
  name: string;
  projectId: string | null;
}

function buildSiteLookup(
  project: ProjectDetail,
  sites: readonly Pick<DimensionValue, 'id' | 'code' | 'name' | 'projectId'>[] = [],
): Map<string, SiteLookup> {
  const map = new Map<string, SiteLookup>();
  for (const site of sites) {
    map.set(site.id, {
      id: site.id,
      code: site.code,
      name: site.name,
      projectId: site.projectId ?? null,
    });
  }
  for (const site of project.sites) {
    map.set(site.id, {
      id: site.id,
      code: site.code,
      name: site.name,
      projectId: project.id,
    });
  }
  return map;
}

function formatSiteLabel(site: Pick<SiteLookup, 'code' | 'name'> | null): string | null {
  if (!site) return null;
  return site.code ? `${site.code} · ${site.name}` : site.name;
}

function resolveLineProjectAndSite(
  rawProjectId: string | null | undefined,
  rawSiteId: string | null | undefined,
  siteById: ReadonlyMap<string, SiteLookup>,
): { projectId: string | null; siteId: string | null; site: SiteLookup | null } {
  const siteId = rawSiteId?.trim() || null;
  const site = siteId ? (siteById.get(siteId) ?? null) : null;
  const projectId = rawProjectId?.trim() || site?.projectId || null;
  return { projectId, siteId, site };
}

function inDateRange(date: IsoDate, fromDate: IsoDate | null, toDate: IsoDate | null): boolean {
  if (fromDate && date < fromDate) return false;
  if (toDate && date > toDate) return false;
  return true;
}

function matchesSiteFilter(siteId: string | null, filterSiteId: string | null): boolean {
  if (!filterSiteId) return true;
  if (filterSiteId === UNASSIGNED_PROJECT_SITE_FILTER) return siteId === null;
  return siteId === filterSiteId;
}

const emptyContractorTotals = (): ProjectReportContractorTotals => ({
  billCount: 0,
  subtotalPaise: 0,
  taxPaise: 0,
  grossTotalPaise: 0,
  advanceRecoveryPaise: 0,
  retentionHeldPaise: 0,
  recoveryPaise: 0,
  otherDeductionPaise: 0,
  totalDeductionsPaise: 0,
  tdsPaise: 0,
  netPayablePaise: 0,
  paidPaise: 0,
  debitNotePaise: 0,
  nettedPaise: 0,
  outstandingPaise: 0,
  retentionReleasedPaise: 0,
  retentionBalancePaise: 0,
});

function addContractorTotals(
  target: ProjectReportContractorTotals,
  row: Omit<ProjectReportContractorTotals, 'billCount'>,
) {
  target.billCount += 1;
  target.subtotalPaise += row.subtotalPaise;
  target.taxPaise += row.taxPaise;
  target.grossTotalPaise += row.grossTotalPaise;
  target.advanceRecoveryPaise += row.advanceRecoveryPaise;
  target.retentionHeldPaise += row.retentionHeldPaise;
  target.recoveryPaise += row.recoveryPaise;
  target.otherDeductionPaise += row.otherDeductionPaise;
  target.totalDeductionsPaise += row.totalDeductionsPaise;
  target.tdsPaise += row.tdsPaise;
  target.netPayablePaise += row.netPayablePaise;
  target.paidPaise += row.paidPaise;
  target.debitNotePaise += row.debitNotePaise;
  target.nettedPaise += row.nettedPaise;
  target.outstandingPaise += row.outstandingPaise;
  target.retentionReleasedPaise += row.retentionReleasedPaise;
  target.retentionBalancePaise += row.retentionBalancePaise;
}

/**
 * Returns an empty report pack when the company or project-scoped user has no visible projects.
 */
export function buildEmptyProjectReportPack(
  rawFilters?: Partial<ProjectReportFilters>,
  periodLabel: string | null = null,
): ProjectReportPack {
  const filters: ProjectReportFilters = {
    projectId: rawFilters?.projectId?.trim() || null,
    siteId: rawFilters?.siteId?.trim() || null,
    periodId: rawFilters?.periodId?.trim() || null,
    fromDate: rawFilters?.fromDate?.trim() || null,
    toDate: rawFilters?.toDate?.trim() || null,
  };
  const emptyCostReport = buildProjectCostSummary(
    { project: { id: '', code: '', name: '' } },
    { siteId: filters.siteId, fromDate: filters.fromDate, toDate: filters.toDate },
  );
  const emptyBudget = buildBudgetVsActual({ budgets: {}, entries: [] });
  const emptyProfitability = buildProjectProfitability({
    contractValuePaise: 0,
    approvedVariationsPaise: 0,
    postedInvoices: [],
    postedCreditNotes: [],
    directCostPaise: 0,
    overheads: [],
  });
  return {
    filters,
    periodLabel,
    project: null,
    summary: {
      effectiveContractValuePaise: 0,
      baseContractValuePaise: 0,
      approvedVariationsPaise: 0,
      billedRevenuePaise: 0,
      unbilledContractPaise: 0,
      directCostsPaise: 0,
      allocatedOverheadsPaise: 0,
      totalCostsPaise: 0,
      grossMarginPaise: 0,
      netMarginPaise: 0,
      marginPercent: null,
      contractorNetPayablePaise: 0,
      contractorOutstandingPaise: 0,
      contractorRetentionBalancePaise: 0,
      unbilledBacklogPaise: 0,
      totalCommittedPaise: 0,
    },
    costs: emptyCostReport,
    budgetVariance: {
      ...emptyBudget,
      committedBillCount: 0,
      committedLineCount: 0,
      committedLines: [],
    },
    billing: {
      postedCount: 0,
      unpostedCount: 0,
      creditNoteCount: 0,
      grossBilledSubtotalPaise: 0,
      postedMarkupPaise: 0,
      postedTaxPaise: 0,
      postedTotalPaise: 0,
      postedRetentionPaise: 0,
      postedRetentionReleasedPaise: 0,
      postedRetentionHeldPaise: 0,
      postedReceivedPaise: 0,
      postedNettedPaise: 0,
      postedOutstandingPaise: 0,
      creditNoteSubtotalPaise: 0,
      creditNoteTaxPaise: 0,
      creditNoteTotalPaise: 0,
      netBilledRevenuePaise: 0,
      unpostedSubtotalPaise: 0,
      unpostedTaxPaise: 0,
      unpostedTotalPaise: 0,
      byBillingMode: [],
      postedInvoices: [],
      unpostedInvoices: [],
      invoices: [],
      creditNotes: [],
      unbilledBacklog: {
        billableCostsCount: 0,
        billableCostsPaise: 0,
        agreedRateCount: 0,
        agreedRatePaise: 0,
        milestonesCount: 0,
        milestonesPaise: 0,
        variationsCount: 0,
        variationsPaise: 0,
        totalCount: 0,
        totalPaise: 0,
      },
    },
    contractorCosts: {
      totals: emptyContractorTotals(),
      byContractor: [],
      bills: [],
    },
    profitability: {
      ...emptyProfitability,
      variations: summarizeProjectVariations(0, []),
      overheads: [],
    },
  };
}

/**
 * Builds the canonical 5-part Project Report Pack (Req 12.9) for a project, filterable by
 * `siteId`, `fromDate`, and `toDate`:
 * 1. Project & site costs (via `buildProjectCostSummary` — never GL ledgers)
 * 2. Budget variance (via `buildBudgetVsActual` + committed amounts from unposted bill lines)
 * 3. Client billing (posted vs unposted invoices, billing modes, credit notes, unbilled backlog)
 * 4. Contractor costs (posted `labour_contractor` / `subcontractor` bills, deductions, retention)
 * 5. Profitability (via `buildProjectProfitability` with approved variations & allocated overheads)
 */
export function buildProjectReportPack(
  inputs: ProjectReportInputs,
  rawFilters?: Partial<Omit<ProjectReportFilters, 'projectId'>>,
): ProjectReportPack {
  const { project } = inputs;
  const filters: ProjectReportFilters = {
    projectId: project.id,
    siteId: rawFilters?.siteId?.trim() || null,
    periodId: rawFilters?.periodId?.trim() || null,
    fromDate: rawFilters?.fromDate?.trim() || null,
    toDate: rawFilters?.toDate?.trim() || null,
  };

  const siteById = buildSiteLookup(project, inputs.sites);
  const ledgerById = new Map((inputs.ledgers ?? []).map((ledger) => [ledger.id, ledger]));
  const partyById = new Map((inputs.parties ?? []).map((party) => [party.id, party]));

  // 1. Project & site costs
  const costs: ProjectCostReport =
    inputs.costSummary ??
    buildProjectCostSummary(
      {
        project,
        sites: inputs.sites,
        ledgers: inputs.ledgers,
        parties: inputs.parties,
        bills: (inputs.bills ?? []).map((bill) => ({
          id: bill.id,
          partyId: bill.partyId,
          partyName: bill.partyName,
          supplierInvoiceNumber: bill.supplierInvoiceNumber,
          invoiceDate: bill.invoiceDate,
          status: bill.status,
          lines: bill.lines.map((line) => ({
            lineNo: line.lineNo,
            description: line.description,
            ledgerId: line.ledgerId,
            ledgerName: line.ledgerName,
            amountPaise: line.amountPaise,
            projectId: line.projectId,
            siteId: line.siteId,
            costCategory: line.costCategory ?? null,
          })),
          debitNotes: bill.debitNotes ?? [],
          voucher: bill.voucher ?? null,
        })),
        officeExpenses: inputs.officeExpenses,
        expenseClaims: inputs.expenseClaims,
        pettyCashFunds: inputs.pettyCashFunds,
        vouchers: inputs.vouchers,
        additionalLinkedVoucherIds: inputs.additionalLinkedVoucherIds,
        materialMovements: project.materialMovements ?? [],
        equipmentHires: project.equipmentHires ?? [],
      },
      {
        siteId: filters.siteId,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
      },
    );

  // 2. Budget variance (actuals from cost summary + committed from unposted draft/submitted/approved bills)
  const grnBillIds = stockBillIds(project.materialMovements ?? []);
  const hireBillIds = equipmentHireBillIds(project.equipmentHires ?? []);

  const committedByCategory: ProjectCategoryBudgets = normalizeProjectBudgets();
  const committedBillIds = new Set<string>();
  const committedLines: ProjectReportCommittedLineRow[] = [];

  for (const bill of inputs.bills ?? []) {
    if (bill.status !== 'draft' && bill.status !== 'submitted' && bill.status !== 'approved') {
      continue;
    }
    if (grnBillIds.has(bill.id) || hireBillIds.has(bill.id)) continue;
    if (!inDateRange(bill.invoiceDate, filters.fromDate, filters.toDate)) continue;

    const party = partyById.get(bill.partyId);
    const partyDisplay = party ? `${party.code} · ${party.name}` : bill.partyName;

    for (const line of bill.lines) {
      if (line.amountPaise <= 0) continue;
      const ledger = ledgerById.get(line.ledgerId);
      if (ledger && ledger.nature !== 'expense') continue;

      const resolvedDim = resolveLineProjectAndSite(line.projectId, line.siteId, siteById);
      if (resolvedDim.projectId !== project.id) continue;
      if (!matchesSiteFilter(resolvedDim.siteId, filters.siteId)) continue;

      const resolvedCat = resolveProjectCostCategory({
        sourceType: 'bill',
        explicitCategory: line.costCategory ?? null,
        ledgerCostCategory: ledger?.costCategory ?? null,
        partyType: bill.partyType ?? party?.type ?? null,
        ledgerName: line.ledgerName || ledger?.name || null,
        description: line.description,
      });

      committedByCategory[resolvedCat.category] += line.amountPaise;
      committedBillIds.add(bill.id);
      committedLines.push({
        id: `${bill.id}:${line.lineNo}`,
        billId: bill.id,
        billNumber: bill.supplierInvoiceNumber,
        invoiceDate: bill.invoiceDate,
        status: bill.status,
        partyId: bill.partyId,
        partyName: partyDisplay,
        category: resolvedCat.category,
        siteId: resolvedDim.siteId,
        siteLabel: formatSiteLabel(resolvedDim.site),
        ledgerName: line.ledgerName || ledger?.name || '',
        description: line.description,
        amountPaise: line.amountPaise,
      });
    }
  }

  committedLines.sort(
    (a, b) =>
      b.invoiceDate.localeCompare(a.invoiceDate) ||
      b.billNumber.localeCompare(a.billNumber) ||
      a.id.localeCompare(b.id),
  );

  const budgetReport = buildBudgetVsActual({
    budgets: project.budgets,
    entries: costs.entries,
    committed: committedByCategory,
  });

  const budgetVariance: ProjectReportBudgetVariance = {
    ...budgetReport,
    committedBillCount: committedBillIds.size,
    committedLineCount: committedLines.length,
    committedLines,
  };

  // 3. Client billing & unbilled backlog
  const postedInvoices: ProjectReportInvoiceRow[] = [];
  const unpostedInvoices: ProjectReportInvoiceRow[] = [];
  const creditNotes: ProjectReportCreditNoteRow[] = [];

  for (const inv of inputs.invoices ?? []) {
    if (inv.projectId !== project.id) continue;
    if (!matchesSiteFilter(inv.siteId ?? null, filters.siteId)) continue;

    if (inv.status === 'posted') {
      for (const note of inv.creditNotes ?? []) {
        if (!inDateRange(note.noteDate, filters.fromDate, filters.toDate)) continue;
        creditNotes.push({
          id: note.id,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          creditNoteNumber: note.creditNoteNumber,
          noteDate: note.noteDate,
          reason: note.reason,
          amountPaise: note.amountPaise,
          taxPaise: note.taxPaise,
          totalPaise: note.totalPaise,
        });
      }
    }

    if (!inDateRange(inv.invoiceDate, filters.fromDate, filters.toDate)) continue;
    if (inv.status === 'rejected') continue;

    const site = inv.siteId ? (siteById.get(inv.siteId) ?? null) : null;
    const row: ProjectReportInvoiceRow = {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      partyId: inv.partyId,
      partyName: inv.partyName,
      siteId: inv.siteId ?? null,
      siteName: inv.siteName ?? formatSiteLabel(site),
      status: inv.status,
      billingMode: inv.billingMode ?? 'standard',
      markupPaise: inv.markupPaise ?? 0,
      subtotalPaise: inv.subtotalPaise,
      taxPaise: inv.taxPaise,
      totalPaise: inv.totalPaise,
      retentionPaise: inv.retentionPaise,
      retentionReleasedPaise: inv.retentionReleasedPaise,
      retentionHeldPaise: invoiceRetentionHeld(inv),
      creditNotePaise: inv.creditNotePaise,
      receivedPaise: inv.receivedPaise,
      nettedPaise: inv.nettedPaise,
      outstandingPaise: invoiceOutstanding(inv),
    };
    if (inv.status === 'posted') {
      postedInvoices.push(row);
    } else {
      unpostedInvoices.push(row);
    }
  }

  const sortInvoices = (a: ProjectReportInvoiceRow, b: ProjectReportInvoiceRow) =>
    b.invoiceDate.localeCompare(a.invoiceDate) || b.invoiceNumber.localeCompare(a.invoiceNumber);

  postedInvoices.sort(sortInvoices);
  unpostedInvoices.sort(sortInvoices);
  const allActiveInvoices = [...postedInvoices, ...unpostedInvoices].sort(sortInvoices);
  creditNotes.sort(
    (a, b) =>
      b.noteDate.localeCompare(a.noteDate) || b.creditNoteNumber.localeCompare(a.creditNoteNumber),
  );

  const modeMap = new Map<InvoiceBillingMode, ProjectReportBillingModeRow>();
  for (const inv of postedInvoices) {
    const existing = modeMap.get(inv.billingMode) ?? {
      billingMode: inv.billingMode,
      label: INVOICE_BILLING_MODE_LABELS[inv.billingMode],
      invoiceCount: 0,
      subtotalPaise: 0,
      markupPaise: 0,
      taxPaise: 0,
      totalPaise: 0,
      retentionHeldPaise: 0,
    };
    existing.invoiceCount += 1;
    existing.subtotalPaise += inv.subtotalPaise;
    existing.markupPaise += inv.markupPaise;
    existing.taxPaise += inv.taxPaise;
    existing.totalPaise += inv.totalPaise;
    existing.retentionHeldPaise += inv.retentionHeldPaise;
    modeMap.set(inv.billingMode, existing);
  }
  const byBillingMode = INVOICE_BILLING_MODES.map((mode) => modeMap.get(mode)).filter(
    (row): row is ProjectReportBillingModeRow => Boolean(row),
  );

  const grossBilledSubtotalPaise = postedInvoices.reduce((s, r) => s + r.subtotalPaise, 0);
  const postedMarkupPaise = postedInvoices.reduce((s, r) => s + r.markupPaise, 0);
  const postedTaxPaise = postedInvoices.reduce((s, r) => s + r.taxPaise, 0);
  const postedTotalPaise = postedInvoices.reduce((s, r) => s + r.totalPaise, 0);
  const postedRetentionPaise = postedInvoices.reduce((s, r) => s + r.retentionPaise, 0);
  const postedRetentionReleasedPaise = postedInvoices.reduce(
    (s, r) => s + r.retentionReleasedPaise,
    0,
  );
  const postedRetentionHeldPaise = postedInvoices.reduce((s, r) => s + r.retentionHeldPaise, 0);
  const postedReceivedPaise = postedInvoices.reduce((s, r) => s + r.receivedPaise, 0);
  const postedNettedPaise = postedInvoices.reduce((s, r) => s + r.nettedPaise, 0);
  const postedOutstandingPaise = postedInvoices.reduce((s, r) => s + r.outstandingPaise, 0);

  const creditNoteSubtotalPaise = creditNotes.reduce((s, r) => s + r.amountPaise, 0);
  const creditNoteTaxPaise = creditNotes.reduce((s, r) => s + r.taxPaise, 0);
  const creditNoteTotalPaise = creditNotes.reduce((s, r) => s + r.totalPaise, 0);
  const netBilledRevenuePaise = grossBilledSubtotalPaise - creditNoteSubtotalPaise;

  const unpostedSubtotalPaise = unpostedInvoices.reduce((s, r) => s + r.subtotalPaise, 0);
  const unpostedTaxPaise = unpostedInvoices.reduce((s, r) => s + r.taxPaise, 0);
  const unpostedTotalPaise = unpostedInvoices.reduce((s, r) => s + r.totalPaise, 0);

  // Unbilled backlog: approved unbilled billable costs, agreed-rate work entries, milestones, variations
  const readyCosts = (inputs.readyBillableCosts ?? []).filter(
    (item) =>
      item.projectId === project.id &&
      item.readyToBill &&
      matchesSiteFilter(item.siteId, filters.siteId) &&
      inDateRange(item.costDate, filters.fromDate, filters.toDate),
  );
  const readyWorkEntries = (project.workEntries ?? []).filter(
    (entry) =>
      entry.projectId === project.id &&
      isWorkEntryEligibleForBilling(entry) &&
      matchesSiteFilter(entry.siteId, filters.siteId) &&
      inDateRange(entry.workDate, filters.fromDate, filters.toDate),
  );
  const projectLevelBacklogAllowed =
    !filters.siteId || filters.siteId === UNASSIGNED_PROJECT_SITE_FILTER;
  const readyMilestones = projectLevelBacklogAllowed
    ? (project.milestones ?? []).filter((m) => {
        if (m.projectId !== project.id || !isMilestoneEligibleForBilling(m)) return false;
        if (!filters.fromDate && !filters.toDate) return true;
        const effectiveDate = m.dueDate ?? m.approvedAt?.slice(0, 10) ?? null;
        return effectiveDate ? inDateRange(effectiveDate, filters.fromDate, filters.toDate) : true;
      })
    : [];
  const readyVariations = projectLevelBacklogAllowed
    ? (project.variations ?? []).filter(
        (v) =>
          v.projectId === project.id &&
          isVariationEligibleForBilling(v) &&
          inDateRange(v.variationDate, filters.fromDate, filters.toDate),
      )
    : [];

  const billableCostsPaise = readyCosts.reduce((s, item) => s + item.amountPaise, 0);
  const agreedRatePaise = readyWorkEntries.reduce((s, entry) => s + entry.amountPaise, 0);
  const milestonesPaise = readyMilestones.reduce((s, m) => s + m.amountPaise, 0);
  const variationsPaise = readyVariations.reduce((s, v) => s + v.amountPaise, 0);

  const unbilledBacklog: ProjectReportUnbilledBacklog = {
    billableCostsCount: readyCosts.length,
    billableCostsPaise,
    agreedRateCount: readyWorkEntries.length,
    agreedRatePaise,
    milestonesCount: readyMilestones.length,
    milestonesPaise,
    variationsCount: readyVariations.length,
    variationsPaise,
    totalCount:
      readyCosts.length +
      readyWorkEntries.length +
      readyMilestones.length +
      readyVariations.length,
    totalPaise: billableCostsPaise + agreedRatePaise + milestonesPaise + variationsPaise,
  };

  const billing: ProjectReportBilling = {
    postedCount: postedInvoices.length,
    unpostedCount: unpostedInvoices.length,
    creditNoteCount: creditNotes.length,
    grossBilledSubtotalPaise,
    postedMarkupPaise,
    postedTaxPaise,
    postedTotalPaise,
    postedRetentionPaise,
    postedRetentionReleasedPaise,
    postedRetentionHeldPaise,
    postedReceivedPaise,
    postedNettedPaise,
    postedOutstandingPaise,
    creditNoteSubtotalPaise,
    creditNoteTaxPaise,
    creditNoteTotalPaise,
    netBilledRevenuePaise,
    unpostedSubtotalPaise,
    unpostedTaxPaise,
    unpostedTotalPaise,
    byBillingMode,
    postedInvoices,
    unpostedInvoices,
    invoices: allActiveInvoices,
    creditNotes,
    unbilledBacklog,
  };

  // 4. Contractor costs (posted labour_contractor and subcontractor bills)
  const contractorBills: ProjectReportContractorBillRow[] = [];
  const contractorByParty = new Map<string, ProjectReportContractorSummaryRow>();
  const contractorTotals = emptyContractorTotals();

  for (const bill of inputs.bills ?? []) {
    if (bill.status !== 'posted') continue;
    if (!inDateRange(bill.invoiceDate, filters.fromDate, filters.toDate)) continue;

    const party = partyById.get(bill.partyId);
    const partyType = bill.partyType ?? party?.type;
    if (!partyType || !isLabourParty({ type: partyType })) continue;
    const contractorType = partyType as 'labour_contractor' | 'subcontractor';

    const matchingLines: { line: ProjectReportBillLineInput; siteLabel: string | null }[] = [];
    const otherLines: ProjectReportBillLineInput[] = [];

    for (const line of bill.lines) {
      const resolvedDim = resolveLineProjectAndSite(line.projectId, line.siteId, siteById);
      if (
        resolvedDim.projectId === project.id &&
        matchesSiteFilter(resolvedDim.siteId, filters.siteId)
      ) {
        matchingLines.push({
          line,
          siteLabel: formatSiteLabel(resolvedDim.site),
        });
      } else {
        otherLines.push(line);
      }
    }

    if (matchingLines.length === 0) continue;

    const deductions = bill.deductions ?? NO_DEDUCTIONS;
    const allocated = otherLines.length > 0;

    let subtotalPaise: number;
    let taxPaise: number;
    let grossTotalPaise: number;
    let advanceRecoveryPaise: number;
    let retentionHeldPaise: number;
    let recoveryPaise: number;
    let otherDeductionPaise: number;
    let tdsPaise: number;
    let paidPaise: number;
    let debitNotePaise: number;
    let nettedPaise: number;
    let retentionReleasedPaise: number;

    if (!allocated) {
      subtotalPaise = bill.subtotalPaise;
      taxPaise = bill.taxPaise;
      grossTotalPaise = bill.totalPaise;
      advanceRecoveryPaise = deductions.advanceRecoveryPaise;
      retentionHeldPaise = deductions.retentionPaise;
      recoveryPaise = deductions.recoveryPaise;
      otherDeductionPaise = deductions.otherDeductionPaise;
      tdsPaise = bill.tdsPaise;
      paidPaise = bill.paidPaise;
      debitNotePaise = bill.debitNotePaise;
      nettedPaise = bill.nettedPaise ?? 0;
      retentionReleasedPaise = bill.retentionReleasedPaise ?? 0;
    } else {
      subtotalPaise = matchingLines.reduce((s, item) => s + item.line.amountPaise, 0);
      taxPaise = matchingLines.reduce((s, item) => s + item.line.taxPaise, 0);
      grossTotalPaise = subtotalPaise + taxPaise;
      const otherSubtotal = otherLines.reduce((s, line) => s + line.amountPaise, 0);
      const otherGross = otherLines.reduce((s, line) => s + line.amountPaise + line.taxPaise, 0);

      const allocPreTax = (amount: number) =>
        subtotalPaise + otherSubtotal > 0
          ? allocateProportionally(amount, [subtotalPaise, otherSubtotal])[0]!
          : 0;
      const allocGross = (amount: number) =>
        grossTotalPaise + otherGross > 0
          ? allocateProportionally(amount, [grossTotalPaise, otherGross])[0]!
          : 0;

      advanceRecoveryPaise = allocGross(deductions.advanceRecoveryPaise);
      retentionHeldPaise = allocGross(deductions.retentionPaise);
      recoveryPaise = allocGross(deductions.recoveryPaise);
      otherDeductionPaise = allocGross(deductions.otherDeductionPaise);
      tdsPaise = allocPreTax(bill.tdsPaise);
      paidPaise = allocGross(bill.paidPaise);
      debitNotePaise = allocGross(bill.debitNotePaise);
      nettedPaise = allocGross(bill.nettedPaise ?? 0);
      retentionReleasedPaise = Math.min(
        retentionHeldPaise,
        allocGross(bill.retentionReleasedPaise ?? 0),
      );
    }

    const totalDeductionsPaise =
      advanceRecoveryPaise + retentionHeldPaise + recoveryPaise + otherDeductionPaise;
    const netPayablePaise = billNetPayable({
      totalPaise: grossTotalPaise,
      tdsPaise,
      deductionsPaise: totalDeductionsPaise,
    });
    const retentionBalancePaise = Math.max(0, retentionHeldPaise - retentionReleasedPaise);
    const outstandingPaise = billOutstanding({
      totalPaise: grossTotalPaise,
      tdsPaise,
      deductionsPaise: totalDeductionsPaise,
      retentionReleasedPaise,
      debitNotePaise,
      paidPaise,
      nettedPaise,
    });

    const partyDisplay = party ? `${party.code} · ${party.name}` : bill.partyName;
    const siteLabels = [
      ...new Set(matchingLines.map((item) => item.siteLabel).filter((l): l is string => Boolean(l))),
    ].sort();

    const row: ProjectReportContractorBillRow = {
      id: bill.id,
      billId: bill.id,
      partyId: bill.partyId,
      partyName: partyDisplay,
      partyType: contractorType,
      supplierInvoiceNumber: bill.supplierInvoiceNumber,
      invoiceDate: bill.invoiceDate,
      dueDate: bill.dueDate,
      siteLabels,
      allocated,
      subtotalPaise,
      taxPaise,
      grossTotalPaise,
      advanceRecoveryPaise,
      retentionHeldPaise,
      recoveryPaise,
      otherDeductionPaise,
      totalDeductionsPaise,
      tdsPaise,
      netPayablePaise,
      paidPaise,
      debitNotePaise,
      nettedPaise,
      outstandingPaise,
      retentionReleasedPaise,
      retentionBalancePaise,
    };

    contractorBills.push(row);
    addContractorTotals(contractorTotals, row);

    let partySummary = contractorByParty.get(bill.partyId);
    if (!partySummary) {
      partySummary = {
        partyId: bill.partyId,
        partyName: partyDisplay,
        partyType: contractorType,
        ...emptyContractorTotals(),
      };
      contractorByParty.set(bill.partyId, partySummary);
    }
    addContractorTotals(partySummary, row);
  }

  contractorBills.sort(
    (a, b) =>
      b.invoiceDate.localeCompare(a.invoiceDate) ||
      b.supplierInvoiceNumber.localeCompare(a.supplierInvoiceNumber),
  );

  const byContractor = [...contractorByParty.values()].sort(
    (a, b) => b.grossTotalPaise - a.grossTotalPaise || a.partyName.localeCompare(b.partyName),
  );

  const contractorCosts: ProjectReportContractorCosts = {
    totals: contractorTotals,
    byContractor,
    bills: contractorBills,
  };

  // 5. Profitability
  const variationsSummary = summarizeProjectVariations(
    project.contractValuePaise,
    project.variations ?? [],
  );
  const approvedVariationsPaise = computeApprovedVariationsPaise(project.variations ?? []);
  const filteredOverheads = [...(project.overheads ?? [])]
    .filter((ovh) => inDateRange(ovh.allocationDate, filters.fromDate, filters.toDate))
    .sort(
      (a, b) =>
        b.allocationDate.localeCompare(a.allocationDate) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id.localeCompare(a.id),
    );

  const coreProfitability = buildProjectProfitability({
    contractValuePaise: project.contractValuePaise,
    approvedVariationsPaise,
    postedInvoices: postedInvoices.map((inv) => ({
      id: inv.id,
      status: 'posted' as const,
      subtotalPaise: inv.subtotalPaise,
    })),
    // Credit notes are already strictly matched to this project's posted invoices (and site filter);
    // omitting `invoiceId` keeps a period's credit note even when its parent invoice was posted earlier.
    postedCreditNotes: creditNotes.map((cn) => ({
      id: cn.id,
      amountPaise: cn.amountPaise,
    })),
    directCostPaise: costs.totalCostPaise,
    overheads: filteredOverheads,
  });

  const profitability: ProjectReportProfitability = {
    ...coreProfitability,
    variations: variationsSummary,
    overheads: filteredOverheads,
  };

  const projectInfo: ProjectReportProjectInfo = {
    id: project.id,
    code: project.code,
    name: project.name,
    status: project.status,
    clientId: project.clientId,
    clientName: project.clientName,
    managerName: project.managerName,
    location: project.location,
    startDate: project.startDate,
    endDate: project.endDate,
    contractValuePaise: project.contractValuePaise,
    approvedVariationsPaise,
    effectiveContractValuePaise: coreProfitability.effectiveContractValuePaise,
    totalBudgetPaise: project.totalBudgetPaise,
    sites: [...project.sites]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        active: s.active,
        status: s.status,
      })),
  };

  const summary: ProjectReportSummaryKpis = {
    effectiveContractValuePaise: coreProfitability.effectiveContractValuePaise,
    baseContractValuePaise: coreProfitability.contractValuePaise,
    approvedVariationsPaise: coreProfitability.approvedVariationsPaise,
    billedRevenuePaise: coreProfitability.billedRevenuePaise,
    unbilledContractPaise: coreProfitability.unbilledContractPaise,
    directCostsPaise: coreProfitability.directCostsPaise,
    allocatedOverheadsPaise: coreProfitability.allocatedOverheadsPaise,
    totalCostsPaise: coreProfitability.totalCostsPaise,
    grossMarginPaise: coreProfitability.grossMarginPaise,
    netMarginPaise: coreProfitability.marginPaise,
    marginPercent: coreProfitability.marginPercent,
    contractorNetPayablePaise: contractorTotals.netPayablePaise,
    contractorOutstandingPaise: contractorTotals.outstandingPaise,
    contractorRetentionBalancePaise: contractorTotals.retentionBalancePaise,
    unbilledBacklogPaise: unbilledBacklog.totalPaise,
    totalCommittedPaise: budgetVariance.total.committedPaise,
  };

  return {
    filters,
    periodLabel: inputs.periodLabel ?? null,
    project: projectInfo,
    summary,
    costs,
    budgetVariance,
    billing,
    contractorCosts,
    profitability,
  };
}
