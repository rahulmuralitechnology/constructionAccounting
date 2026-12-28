import type { Bill, BillLine } from './bill';
import type { ExpenseClaimSummary } from './claim';
import type { DebitNote } from './debit-note';
import type { DimensionValue } from './dimension';
import type { OfficeExpenseSummary } from './expense';
import type { IsoDate } from './financial-year';
import type { Ledger } from './ledger';
import { equipmentHireBillIds, EQUIPMENT_DURATION_UNITS, type EquipmentHire } from './equipment';
import {
  isDirectMaterialReceipt,
  materialMovementPettyCashEntryIds,
  materialMovementVoucherIds,
  stockBillIds,
  type MaterialMovement,
} from './material';
import { partyLabel, type Party, type PartyType } from './party';
import { pettyCashCustodianLabel, type PettyCashFund } from './petty-cash';
import {
  isProjectCostCategory,
  normalizeProjectBudgets,
  PROJECT_COST_CATEGORIES,
  totalProjectBudgetPaise,
  type ProjectCategoryBudgets,
  type ProjectCostCategory,
  type ProjectDetail,
  type ProjectSite,
} from './project';
import type { Voucher } from './voucher';

export const PROJECT_COST_SOURCES = [
  'bill',
  'debit_note',
  'office_expense',
  'expense_claim',
  'petty_cash',
  'voucher',
  'material_issue',
  'equipment_hire',
] as const;

export type ProjectCostSource = (typeof PROJECT_COST_SOURCES)[number];

export const PROJECT_COST_SOURCE_LABELS: Record<ProjectCostSource, string> = {
  bill: 'Supplier bill',
  debit_note: 'Debit note',
  office_expense: 'Office expense',
  expense_claim: 'TA/DA claim',
  petty_cash: 'Petty cash',
  voucher: 'Journal / voucher',
  material_issue: 'Material issue',
  equipment_hire: 'Equipment hire',
};

/** Special `siteId` filter value matching project-wide costs with `siteId === null`. */
export const UNASSIGNED_PROJECT_SITE_FILTER = 'unassigned' as const;

export interface ProjectCostFilters {
  siteId: string | null;
  category: ProjectCostCategory | null;
  fromDate: IsoDate | null;
  toDate: IsoDate | null;
}

export interface ProjectCostEntry {
  id: string;
  sourceType: ProjectCostSource;
  /** Document ID for drill-down (`billId`, `expenseId`, `claimId`, `fundId`, or `voucherId`). */
  sourceId: string;
  date: IsoDate;
  documentNumber: string;
  voucherId: string | null;
  voucherNumber: string | null;
  category: ProjectCostCategory;
  explicitCategory: boolean;
  siteId: string | null;
  siteCode: string | null;
  siteName: string | null;
  siteLabel: string | null;
  partyId: string | null;
  partyName: string | null;
  ledgerId: string | null;
  ledgerName: string | null;
  description: string;
  /** Signed integer paise: positive for incurred costs, negative for debit notes / expense credits. */
  amountPaise: number;
}

export interface ProjectCategoryCostSummary {
  category: ProjectCostCategory;
  label: string;
  budgetPaise: number;
  actualPaise: number;
  transactionCount: number;
  /** Share of `totalCostPaise` in percentage (rounded to 1 decimal), or `null` when total <= 0. */
  sharePercent: number | null;
}

export interface ProjectSiteCostSummary {
  siteId: string | null;
  siteCode: string | null;
  siteName: string;
  siteLabel: string;
  active: boolean;
  byCategory: ProjectCategoryBudgets;
  totalPaise: number;
  transactionCount: number;
}

export interface ProjectCostSummary {
  projectId: string;
  projectCode: string;
  projectName: string;
  filters: ProjectCostFilters;
  totalBudgetPaise: number;
  totalCostPaise: number;
  transactionCount: number;
  byCategory: ProjectCategoryBudgets;
  categories: ProjectCategoryCostSummary[];
  bySite: ProjectSiteCostSummary[];
  entries: ProjectCostEntry[];
}

export type ProjectCostReport = ProjectCostSummary;

export interface ProjectCostBillInput {
  id: string;
  partyId: string;
  partyName: string;
  supplierInvoiceNumber: string;
  invoiceDate: IsoDate;
  status: Bill['status'];
  lines: readonly Pick<
    BillLine,
    | 'lineNo'
    | 'description'
    | 'ledgerId'
    | 'ledgerName'
    | 'amountPaise'
    | 'projectId'
    | 'siteId'
    | 'costCategory'
  >[];
  debitNotes: readonly Pick<
    DebitNote,
    'id' | 'noteDate' | 'reason' | 'returnLedgerId' | 'returnLedgerName' | 'amountPaise' | 'voucher'
  >[];
  voucher: { id: string; number: string | null } | null;
}

export type ProjectCostOfficeExpenseInput = Pick<
  OfficeExpenseSummary,
  | 'id'
  | 'expenseNumber'
  | 'expenseDate'
  | 'categoryId'
  | 'categoryName'
  | 'expenseLedgerId'
  | 'expenseLedgerName'
  | 'partyId'
  | 'partyName'
  | 'vendorName'
  | 'payeeLabel'
  | 'description'
  | 'status'
  | 'amountPaise'
  | 'projectId'
  | 'siteId'
  | 'costCategory'
  | 'voucher'
>;

export type ProjectCostClaimInput = Pick<
  ExpenseClaimSummary,
  | 'id'
  | 'claimNumber'
  | 'employeeId'
  | 'employeeCode'
  | 'employeeName'
  | 'fromDate'
  | 'toDate'
  | 'purpose'
  | 'origin'
  | 'destination'
  | 'projectId'
  | 'siteId'
  | 'totalPaise'
  | 'status'
  | 'voucher'
  | 'settlementVoucher'
> & {
  lines?: readonly { ledgerId: string | null; ledgerName?: string | null }[];
};

export type ProjectCostPettyCashFundInput = Pick<
  PettyCashFund,
  | 'id'
  | 'name'
  | 'custodianId'
  | 'custodianCode'
  | 'custodianName'
  | 'projectId'
  | 'siteId'
  | 'entries'
>;

export type ProjectCostVoucherInput = Pick<
  Voucher,
  | 'id'
  | 'type'
  | 'status'
  | 'number'
  | 'voucherDate'
  | 'narration'
  | 'reversalOf'
  | 'reversedBy'
  | 'lines'
>;

export interface ProjectCostInputs {
  project: Pick<ProjectDetail, 'id' | 'code' | 'name'> & {
    totalBudgetPaise?: number;
    budgets?: Partial<ProjectCategoryBudgets>;
    sites?: readonly Pick<ProjectSite, 'id' | 'code' | 'name' | 'active'>[];
  };
  sites?: readonly Pick<DimensionValue, 'id' | 'code' | 'name' | 'projectId' | 'active'>[];
  ledgers?: readonly Pick<Ledger, 'id' | 'name' | 'nature' | 'costCategory'>[];
  parties?: readonly Pick<Party, 'id' | 'code' | 'name' | 'type'>[];
  bills?: readonly ProjectCostBillInput[];
  officeExpenses?: readonly ProjectCostOfficeExpenseInput[];
  expenseClaims?: readonly ProjectCostClaimInput[];
  pettyCashFunds?: readonly ProjectCostPettyCashFundInput[];
  vouchers?: readonly ProjectCostVoucherInput[];
  additionalLinkedVoucherIds?: Iterable<string>;
  /**
   * Site material movements (F5.06). Issues to this project become `material` cost at their
   * issue value; bills linked to a GRN fund site stock and are excluded from project cost.
   */
  materialMovements?: readonly MaterialMovement[];
  /**
   * Equipment hires (F5.07). Each hire is `equipment` cost at its amount; bills linked to a hire
   * are its payable and are excluded from project cost.
   */
  equipmentHires?: readonly EquipmentHire[];
}

export interface ResolveCostCategoryInput {
  sourceType: ProjectCostSource;
  explicitCategory?: ProjectCostCategory | null;
  ledgerCostCategory?: ProjectCostCategory | null;
  partyType?: PartyType | null;
  expenseCategoryName?: string | null;
  ledgerName?: string | null;
  description?: string | null;
}

const BILL_EQUIPMENT_RE = /\b(equip(?:ment)?|hire|machinery|plant|rental|crane|excavator|jcb)\b/i;
const BILL_SUBCONTRACT_RE = /\bsub[- ]?contract(?:or|ing|ed)?\b/i;
const BILL_LABOUR_RE = /\b(labour|labor|wages?|muster)\b/i;
const BILL_MATERIAL_RE =
  /\b(materials?|cement|steel|sand|aggregates?|bricks?|purchases?|tmt|rmc|concrete)\b/i;
const BILL_TRAVEL_RE = /\b(travel|fuel|conveyance|diesel)\b/i;

const GENERAL_TRAVEL_RE = /\b(travel|conveyance|fuel|taxi|cab|fare|flight|hotel|lodging|tada)\b/i;
const GENERAL_SUBCONTRACT_RE = /\bsub[- ]?contract(?:or|ing|ed)?\b/i;
const GENERAL_LABOUR_RE = /\b(labour|labor|wages?|muster)\b/i;
const GENERAL_MATERIAL_RE =
  /\b(materials?|cement|steel|sand|aggregates?|bricks?|consumables?|tmt|concrete)\b/i;
const GENERAL_EQUIPMENT_RE =
  /\b(equip(?:ment)?|hire|rental|machinery|plant|crane|excavator|jcb)\b/i;

/**
 * Deterministic cost category classifier for project cost tracking (Req 9.2):
 * 1. Explicit document/line `costCategory` wins when set.
 * 2. Otherwise ledger `costCategory` when set.
 * 3. Otherwise deterministic rules by source, party type, category, ledger, and description.
 */
export function resolveProjectCostCategory(input: ResolveCostCategoryInput): {
  category: ProjectCostCategory;
  explicit: boolean;
} {
  if (input.explicitCategory && isProjectCostCategory(input.explicitCategory)) {
    return { category: input.explicitCategory, explicit: true };
  }
  if (input.ledgerCostCategory && isProjectCostCategory(input.ledgerCostCategory)) {
    return { category: input.ledgerCostCategory, explicit: false };
  }
  if (input.sourceType === 'expense_claim') {
    return { category: 'travel', explicit: false };
  }

  if (input.sourceType === 'bill' || input.sourceType === 'debit_note') {
    if (input.partyType === 'labour_contractor') {
      return { category: 'labour', explicit: false };
    }
    if (input.partyType === 'subcontractor') {
      return { category: 'subcontractor', explicit: false };
    }
    const text = `${input.ledgerName ?? ''} ${input.description ?? ''}`;
    if (BILL_EQUIPMENT_RE.test(text)) return { category: 'equipment', explicit: false };
    if (BILL_SUBCONTRACT_RE.test(text)) return { category: 'subcontractor', explicit: false };
    if (BILL_LABOUR_RE.test(text)) return { category: 'labour', explicit: false };
    if (BILL_MATERIAL_RE.test(text)) return { category: 'material', explicit: false };
    if (BILL_TRAVEL_RE.test(text)) return { category: 'travel', explicit: false };
    if (input.partyType === 'supplier') {
      return { category: 'material', explicit: false };
    }
    return { category: 'other', explicit: false };
  }

  const text = `${input.expenseCategoryName ?? ''} ${input.ledgerName ?? ''} ${input.description ?? ''}`;
  if (GENERAL_TRAVEL_RE.test(text)) return { category: 'travel', explicit: false };
  if (GENERAL_SUBCONTRACT_RE.test(text)) return { category: 'subcontractor', explicit: false };
  if (GENERAL_LABOUR_RE.test(text)) return { category: 'labour', explicit: false };
  if (GENERAL_MATERIAL_RE.test(text)) return { category: 'material', explicit: false };
  if (GENERAL_EQUIPMENT_RE.test(text)) return { category: 'equipment', explicit: false };
  return { category: 'other', explicit: false };
}

interface SiteLookupEntry {
  id: string;
  code: string;
  name: string;
  projectId: string | null;
  active: boolean;
}

function buildSiteLookup(inputs: ProjectCostInputs): Map<string, SiteLookupEntry> {
  const map = new Map<string, SiteLookupEntry>();
  for (const site of inputs.sites ?? []) {
    map.set(site.id, {
      id: site.id,
      code: site.code,
      name: site.name,
      projectId: site.projectId ?? null,
      active: site.active,
    });
  }
  for (const site of inputs.project.sites ?? []) {
    map.set(site.id, {
      id: site.id,
      code: site.code,
      name: site.name,
      projectId: inputs.project.id,
      active: site.active,
    });
  }
  return map;
}

function resolveProjectAndSite(
  rawProjectId: string | null | undefined,
  rawSiteId: string | null | undefined,
  siteById: ReadonlyMap<string, SiteLookupEntry>,
): {
  projectId: string | null;
  siteId: string | null;
  site: SiteLookupEntry | null;
} {
  const normalizedSiteId = rawSiteId?.trim() || null;
  const site = normalizedSiteId ? (siteById.get(normalizedSiteId) ?? null) : null;
  const normalizedProjectId = rawProjectId?.trim() || null;
  const effectiveProjectId = normalizedProjectId ?? site?.projectId ?? null;
  return {
    projectId: effectiveProjectId,
    siteId: normalizedSiteId,
    site,
  };
}

function formatSiteLabel(site: Pick<SiteLookupEntry, 'code' | 'name'> | null): string | null {
  if (!site) return null;
  return site.code ? `${site.code} · ${site.name}` : site.name;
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

function allocateProportionally(totalAmount: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) return weights.map(() => 0);

  const shares = weights.map((weight) => Math.trunc((totalAmount * weight) / totalWeight));
  const remainder = totalAmount - shares.reduce((sum, s) => sum + s, 0);
  if (remainder > 0) {
    // Distribute remaining paise by largest fractional remainders (deterministic by index).
    const order = weights
      .map((weight, idx) => ({
        idx,
        rem: (totalAmount * weight) % totalWeight,
      }))
      .sort((a, b) => b.rem - a.rem || a.idx - b.idx);
    for (let i = 0; i < remainder; i += 1) {
      const target = order[i % order.length]!;
      shares[target.idx] = (shares[target.idx] ?? 0) + 1;
    }
  }
  return shares;
}

/**
 * Collects all posted project cost entries for a target project (and its sites) across:
 * 1. Posted supplier/contractor bills (`bill_lines` on expense ledgers, pre-tax `amountPaise`)
 * 2. Posted debit notes reducing bills on that project (negative pre-tax cost adjustment)
 * 3. Posted office expenses (pre-tax `amountPaise`)
 * 4. Posted / settled TA/DA expense claims (`totalPaise`)
 * 5. Posted petty cash expense vouchers (`entryType === 'expense'`, with fund project/site fallback)
 * 6. Standalone posted vouchers on expense ledgers (`debitPaise - creditPaise`), excluding all
 *    document-linked vouchers and reversed/reversal vouchers so zero double-counting occurs.
 */
export function collectProjectCosts(inputs: ProjectCostInputs): ProjectCostEntry[] {
  const targetProjectId = inputs.project.id;
  const siteById = buildSiteLookup(inputs);
  const ledgerById = new Map((inputs.ledgers ?? []).map((ledger) => [ledger.id, ledger]));
  const partyById = new Map((inputs.parties ?? []).map((party) => [party.id, party]));

  const linkedVoucherIds = new Set<string>(inputs.additionalLinkedVoucherIds ?? []);
  for (const bill of inputs.bills ?? []) {
    if (bill.voucher?.id) linkedVoucherIds.add(bill.voucher.id);
    for (const note of bill.debitNotes) {
      if (note.voucher.id) linkedVoucherIds.add(note.voucher.id);
    }
  }
  for (const expense of inputs.officeExpenses ?? []) {
    if (expense.voucher?.id) linkedVoucherIds.add(expense.voucher.id);
  }
  for (const claim of inputs.expenseClaims ?? []) {
    if (claim.voucher?.id) linkedVoucherIds.add(claim.voucher.id);
    if (claim.settlementVoucher?.id) linkedVoucherIds.add(claim.settlementVoucher.id);
  }
  for (const fund of inputs.pettyCashFunds ?? []) {
    for (const entry of fund.entries) {
      if (entry.voucher.id) linkedVoucherIds.add(entry.voucher.id);
    }
  }

  const materialVoucherIds = materialMovementVoucherIds(inputs.materialMovements ?? []);
  const materialPettyCashIds = materialMovementPettyCashEntryIds(inputs.materialMovements ?? []);
  for (const voucherId of materialVoucherIds) linkedVoucherIds.add(voucherId);

  const excludedVoucherIds = new Set<string>(linkedVoucherIds);
  for (const voucher of inputs.vouchers ?? []) {
    if (voucher.reversalOf?.id) {
      excludedVoucherIds.add(voucher.id);
      excludedVoucherIds.add(voucher.reversalOf.id);
    }
    if (voucher.reversedBy?.id) {
      excludedVoucherIds.add(voucher.id);
      excludedVoucherIds.add(voucher.reversedBy.id);
    }
  }

  const entries: ProjectCostEntry[] = [];

  const grnBillIds = stockBillIds(inputs.materialMovements ?? []);
  const hireBillIds = equipmentHireBillIds(inputs.equipmentHires ?? []);

  // 1 & 2. Posted bills and their debit notes (bills funding site stock via a GRN are excluded)
  for (const bill of inputs.bills ?? []) {
    if (bill.status !== 'posted') continue;
    if (grnBillIds.has(bill.id) || hireBillIds.has(bill.id)) continue;
    const party = partyById.get(bill.partyId);
    const partyDisplay = party ? partyLabel(party) : bill.partyName;

    interface ResolvedBillCostLine {
      line: ProjectCostBillInput['lines'][number];
      projectId: string | null;
      siteId: string | null;
      site: SiteLookupEntry | null;
      category: ProjectCostCategory;
      explicitCategory: boolean;
    }

    const billCostLines: ResolvedBillCostLine[] = [];
    for (const line of bill.lines) {
      if (line.amountPaise <= 0) continue;
      const ledger = ledgerById.get(line.ledgerId);
      if (ledger && ledger.nature !== 'expense') continue;

      const resolvedDim = resolveProjectAndSite(line.projectId, line.siteId, siteById);
      const resolvedCat = resolveProjectCostCategory({
        sourceType: 'bill',
        explicitCategory: line.costCategory ?? null,
        ledgerCostCategory: ledger?.costCategory ?? null,
        partyType: party?.type ?? null,
        ledgerName: line.ledgerName || ledger?.name || null,
        description: line.description,
      });

      billCostLines.push({
        line,
        projectId: resolvedDim.projectId,
        siteId: resolvedDim.siteId,
        site: resolvedDim.site,
        category: resolvedCat.category,
        explicitCategory: resolvedCat.explicit,
      });

      if (resolvedDim.projectId === targetProjectId) {
        entries.push({
          id: `bill:${bill.id}:${line.lineNo}`,
          sourceType: 'bill',
          sourceId: bill.id,
          date: bill.invoiceDate,
          documentNumber: bill.supplierInvoiceNumber,
          voucherId: bill.voucher?.id ?? null,
          voucherNumber: bill.voucher?.number ?? null,
          category: resolvedCat.category,
          explicitCategory: resolvedCat.explicit,
          siteId: resolvedDim.siteId,
          siteCode: resolvedDim.site?.code ?? null,
          siteName: resolvedDim.site?.name ?? null,
          siteLabel: formatSiteLabel(resolvedDim.site),
          partyId: bill.partyId,
          partyName: partyDisplay,
          ledgerId: line.ledgerId,
          ledgerName: line.ledgerName || ledger?.name || null,
          description: line.description,
          amountPaise: line.amountPaise,
        });
      }
    }

    if (billCostLines.length > 0 && bill.debitNotes.length > 0) {
      for (const note of bill.debitNotes) {
        if (note.amountPaise <= 0) continue;
        const ledgerMatched = billCostLines.filter(
          (item) => item.line.ledgerId === note.returnLedgerId,
        );
        const basisLines = ledgerMatched.length > 0 ? ledgerMatched : billCostLines;
        const shares = allocateProportionally(
          note.amountPaise,
          basisLines.map((item) => item.line.amountPaise),
        );

        const returnLedger = ledgerById.get(note.returnLedgerId);
        const grouped = new Map<
          string,
          {
            siteId: string | null;
            site: SiteLookupEntry | null;
            category: ProjectCostCategory;
            explicitCategory: boolean;
            amountPaise: number;
          }
        >();

        basisLines.forEach((basis, idx) => {
          const sharePaise = shares[idx] ?? 0;
          if (sharePaise <= 0 || basis.projectId !== targetProjectId) return;
          const category =
            returnLedger?.costCategory && isProjectCostCategory(returnLedger.costCategory)
              ? returnLedger.costCategory
              : basis.category;
          const key = `${basis.siteId ?? ''}::${category}`;
          const existing = grouped.get(key);
          if (existing) {
            existing.amountPaise += sharePaise;
          } else {
            grouped.set(key, {
              siteId: basis.siteId,
              site: basis.site,
              category,
              explicitCategory: basis.explicitCategory,
              amountPaise: sharePaise,
            });
          }
        });

        let groupIdx = 0;
        for (const group of grouped.values()) {
          groupIdx += 1;
          entries.push({
            id: grouped.size === 1 ? `debit_note:${note.id}` : `debit_note:${note.id}:${groupIdx}`,
            sourceType: 'debit_note',
            sourceId: bill.id,
            date: note.noteDate,
            documentNumber: note.voucher.number
              ? `${note.voucher.number} (Bill ${bill.supplierInvoiceNumber})`
              : `DN · ${bill.supplierInvoiceNumber}`,
            voucherId: note.voucher.id,
            voucherNumber: note.voucher.number,
            category: group.category,
            explicitCategory: group.explicitCategory,
            siteId: group.siteId,
            siteCode: group.site?.code ?? null,
            siteName: group.site?.name ?? null,
            siteLabel: formatSiteLabel(group.site),
            partyId: bill.partyId,
            partyName: partyDisplay,
            ledgerId: note.returnLedgerId,
            ledgerName: note.returnLedgerName || returnLedger?.name || null,
            description: `Debit note: ${note.reason}`,
            amountPaise: -group.amountPaise,
          });
        }
      }
    }
  }

  // 3. Posted office expenses
  for (const expense of inputs.officeExpenses ?? []) {
    if (expense.status !== 'posted' || expense.amountPaise <= 0) continue;
    const resolvedDim = resolveProjectAndSite(expense.projectId, expense.siteId, siteById);
    if (resolvedDim.projectId !== targetProjectId) continue;

    const ledger = ledgerById.get(expense.expenseLedgerId);
    const party = expense.partyId ? partyById.get(expense.partyId) : undefined;
    const resolvedCat = resolveProjectCostCategory({
      sourceType: 'office_expense',
      explicitCategory: expense.costCategory ?? null,
      ledgerCostCategory: ledger?.costCategory ?? null,
      partyType: party?.type ?? null,
      expenseCategoryName: expense.categoryName,
      ledgerName: expense.expenseLedgerName || ledger?.name || null,
      description: expense.description,
    });

    const payee =
      expense.payeeLabel?.trim() || expense.partyName?.trim() || expense.vendorName?.trim() || null;

    entries.push({
      id: `office_expense:${expense.id}`,
      sourceType: 'office_expense',
      sourceId: expense.id,
      date: expense.expenseDate,
      documentNumber: expense.expenseNumber,
      voucherId: expense.voucher?.id ?? null,
      voucherNumber: expense.voucher?.number ?? null,
      category: resolvedCat.category,
      explicitCategory: resolvedCat.explicit,
      siteId: resolvedDim.siteId,
      siteCode: resolvedDim.site?.code ?? null,
      siteName: resolvedDim.site?.name ?? null,
      siteLabel: formatSiteLabel(resolvedDim.site),
      partyId: expense.partyId,
      partyName: payee,
      ledgerId: expense.expenseLedgerId,
      ledgerName: expense.expenseLedgerName || ledger?.name || null,
      description: `${expense.categoryName}: ${expense.description}`,
      amountPaise: expense.amountPaise,
    });
  }

  // 4. Posted / settled TA/DA expense claims
  for (const claim of inputs.expenseClaims ?? []) {
    if ((claim.status !== 'posted' && claim.status !== 'settled') || claim.totalPaise <= 0) {
      continue;
    }
    const resolvedDim = resolveProjectAndSite(claim.projectId, claim.siteId, siteById);
    if (resolvedDim.projectId !== targetProjectId) continue;

    const resolvedCat = resolveProjectCostCategory({
      sourceType: 'expense_claim',
      description: claim.purpose,
    });

    const firstLineWithLedger = claim.lines?.find((l) => Boolean(l.ledgerId));
    const claimLedger = firstLineWithLedger?.ledgerId
      ? ledgerById.get(firstLineWithLedger.ledgerId)
      : undefined;
    const routeText =
      claim.origin && claim.destination ? ` (${claim.origin} → ${claim.destination})` : '';

    entries.push({
      id: `expense_claim:${claim.id}`,
      sourceType: 'expense_claim',
      sourceId: claim.id,
      date: claim.toDate || claim.fromDate,
      documentNumber: claim.claimNumber,
      voucherId: claim.voucher?.id ?? null,
      voucherNumber: claim.voucher?.number ?? null,
      category: resolvedCat.category,
      explicitCategory: resolvedCat.explicit,
      siteId: resolvedDim.siteId,
      siteCode: resolvedDim.site?.code ?? null,
      siteName: resolvedDim.site?.name ?? null,
      siteLabel: formatSiteLabel(resolvedDim.site),
      partyId: claim.employeeId,
      partyName: partyLabel({ code: claim.employeeCode, name: claim.employeeName }),
      ledgerId: firstLineWithLedger?.ledgerId ?? null,
      ledgerName: firstLineWithLedger?.ledgerName ?? claimLedger?.name ?? 'TA/DA Travel',
      description: `${claim.purpose}${routeText}`,
      amountPaise: claim.totalPaise,
    });
  }

  // 5. Posted petty cash expense vouchers (with fund project/site fallback)
  for (const fund of inputs.pettyCashFunds ?? []) {
    const custodianLabel = pettyCashCustodianLabel(fund);
    for (const entry of fund.entries) {
      if (entry.entryType !== 'expense' || entry.amountPaise <= 0) continue;
      if (materialPettyCashIds.has(entry.id)) continue;

      const rawSiteId =
        entry.siteId ??
        (!entry.projectId || fund.projectId === entry.projectId ? fund.siteId : null);
      const rawProjectId = entry.projectId ?? (rawSiteId ? null : fund.projectId);
      const resolvedDim = resolveProjectAndSite(
        rawProjectId ?? fund.projectId,
        rawSiteId,
        siteById,
      );
      if (resolvedDim.projectId !== targetProjectId) continue;

      const ledger = entry.expenseLedgerId ? ledgerById.get(entry.expenseLedgerId) : undefined;
      const party = entry.partyId ? partyById.get(entry.partyId) : undefined;
      const resolvedCat = resolveProjectCostCategory({
        sourceType: 'petty_cash',
        explicitCategory: entry.costCategory ?? null,
        ledgerCostCategory: ledger?.costCategory ?? null,
        partyType: party?.type ?? null,
        expenseCategoryName: entry.categoryName,
        ledgerName: entry.expenseLedgerName || ledger?.name || null,
        description: entry.description,
      });

      const payeeDisplay =
        entry.partyName?.trim() || entry.payeeName?.trim() || `${custodianLabel} (${fund.name})`;

      entries.push({
        id: `petty_cash:${entry.id}`,
        sourceType: 'petty_cash',
        sourceId: fund.id,
        date: entry.entryDate,
        documentNumber: entry.entryNumber,
        voucherId: entry.voucher.id,
        voucherNumber: entry.voucher.number,
        category: resolvedCat.category,
        explicitCategory: resolvedCat.explicit,
        siteId: resolvedDim.siteId,
        siteCode: resolvedDim.site?.code ?? null,
        siteName: resolvedDim.site?.name ?? null,
        siteLabel: formatSiteLabel(resolvedDim.site),
        partyId: entry.partyId ?? fund.custodianId,
        partyName: payeeDisplay,
        ledgerId: entry.expenseLedgerId,
        ledgerName: entry.expenseLedgerName || ledger?.name || null,
        description: entry.categoryName
          ? `${entry.categoryName}: ${entry.description}`
          : entry.description,
        amountPaise: entry.amountPaise,
      });
    }
  }

  // 6. Standalone posted vouchers on expense ledgers (excluding document-linked & reversed vouchers)
  for (const voucher of inputs.vouchers ?? []) {
    if (voucher.status !== 'posted' || excludedVoucherIds.has(voucher.id)) continue;

    for (const line of voucher.lines) {
      const ledger = ledgerById.get(line.ledgerId);
      if (!ledger || ledger.nature !== 'expense') continue;

      const netPaise = line.debitPaise - line.creditPaise;
      if (netPaise === 0) continue;

      const resolvedDim = resolveProjectAndSite(
        line.dimensions.project ?? null,
        line.dimensions.site ?? null,
        siteById,
      );
      if (resolvedDim.projectId !== targetProjectId) continue;

      const party = line.partyId ? partyById.get(line.partyId) : undefined;
      const resolvedCat = resolveProjectCostCategory({
        sourceType: 'voucher',
        ledgerCostCategory: ledger.costCategory ?? null,
        partyType: party?.type ?? null,
        ledgerName: line.ledgerName || ledger.name,
        description: voucher.narration,
      });

      entries.push({
        id: `voucher:${voucher.id}:${line.lineNo}`,
        sourceType: 'voucher',
        sourceId: voucher.id,
        date: voucher.voucherDate,
        documentNumber: voucher.number ?? voucher.id.slice(0, 8),
        voucherId: voucher.id,
        voucherNumber: voucher.number,
        category: resolvedCat.category,
        explicitCategory: resolvedCat.explicit,
        siteId: resolvedDim.siteId,
        siteCode: resolvedDim.site?.code ?? null,
        siteName: resolvedDim.site?.name ?? null,
        siteLabel: formatSiteLabel(resolvedDim.site),
        partyId: line.partyId,
        partyName: line.partyName ?? (party ? partyLabel(party) : null),
        ledgerId: line.ledgerId,
        ledgerName: line.ledgerName || ledger.name,
        description: voucher.narration || ledger.name,
        amountPaise: netPaise,
      });
    }
  }

  // 7. Material issued from site stock or directly purchased for this project (F5.06)
  for (const movement of inputs.materialMovements ?? []) {
    const directReceipt = isDirectMaterialReceipt(movement);
    if ((movement.kind !== 'issue' && !directReceipt) || movement.projectId !== targetProjectId) {
      continue;
    }
    if (movement.valuePaise === 0) continue;
    const site = siteById.get(movement.siteId);
    const description = directReceipt
      ? movement.notes.trim()
        ? `${movement.materialName} — ${movement.notes.trim()}`
        : movement.materialName
      : `${movement.materialCode} · ${movement.materialName} issued for ${movement.activity}`;
    entries.push({
      id: `material_issue:${movement.id}`,
      sourceType: 'material_issue',
      sourceId: movement.id,
      date: movement.movementDate,
      documentNumber: directReceipt
        ? movement.reference || `MAT-${movement.id.slice(-6).toUpperCase()}`
        : `ISS-${movement.id.slice(-6).toUpperCase()}`,
      voucherId: movement.voucherId ?? null,
      voucherNumber: movement.voucherNumber ?? null,
      category: 'material',
      explicitCategory: true,
      siteId: movement.siteId,
      siteCode: site?.code ?? movement.siteCode,
      siteName: site?.name ?? movement.siteName,
      siteLabel: `${site?.code ?? movement.siteCode} · ${site?.name ?? movement.siteName}`,
      partyId: movement.supplierId ?? null,
      partyName: movement.supplierName ?? null,
      ledgerId: null,
      ledgerName: null,
      description,
      amountPaise: movement.valuePaise,
    });
  }

  // 8. Equipment hire posted to this project (F5.07)
  for (const hire of inputs.equipmentHires ?? []) {
    if (hire.projectId !== targetProjectId || hire.amountPaise === 0) continue;
    const site = siteById.get(hire.siteId);
    const siteCode = site?.code ?? hire.siteCode;
    const siteName = site?.name ?? hire.siteName;
    entries.push({
      id: `equipment_hire:${hire.id}`,
      sourceType: 'equipment_hire',
      sourceId: hire.id,
      date: hire.startDate,
      documentNumber: hire.reference || `EQH-${hire.id.slice(-6).toUpperCase()}`,
      voucherId: null,
      voucherNumber: null,
      category: 'equipment',
      explicitCategory: true,
      siteId: hire.siteId,
      siteCode,
      siteName,
      siteLabel: `${siteCode} · ${siteName}`,
      partyId: hire.supplierId,
      partyName: hire.supplierName,
      ledgerId: null,
      ledgerName: null,
      description: `${hire.equipment} hired for ${hire.durationMilli / 1000} ${EQUIPMENT_DURATION_UNITS[hire.rateBasis]}`,
      amountPaise: hire.amountPaise,
    });
  }

  return entries.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.documentNumber.localeCompare(a.documentNumber) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Builds the complete filtered Project Cost Summary / Report for a project, including:
 * - Totals across all 6 cost categories (`labour`, `subcontractor`, `material`, `equipment`, `travel`, `other`),
 * - Per-site cost breakdown across project sites (plus unassigned project-level costs when present),
 * - Sorted transaction entries for drill-down.
 */
export function buildProjectCostSummary(
  inputs: ProjectCostInputs,
  rawFilters?: Partial<ProjectCostFilters>,
): ProjectCostSummary {
  const filters: ProjectCostFilters = {
    siteId: rawFilters?.siteId?.trim() || null,
    category:
      rawFilters?.category && isProjectCostCategory(rawFilters.category)
        ? rawFilters.category
        : null,
    fromDate: rawFilters?.fromDate?.trim() || null,
    toDate: rawFilters?.toDate?.trim() || null,
  };

  const allEntries = collectProjectCosts(inputs);
  const filteredEntries = allEntries.filter((entry) => {
    if (!inDateRange(entry.date, filters.fromDate, filters.toDate)) return false;
    if (!matchesSiteFilter(entry.siteId, filters.siteId)) return false;
    if (filters.category && entry.category !== filters.category) return false;
    return true;
  });

  const byCategory = normalizeProjectBudgets();
  const countByCategory: Record<ProjectCostCategory, number> = {
    labour: 0,
    subcontractor: 0,
    material: 0,
    equipment: 0,
    travel: 0,
    other: 0,
  };

  let totalCostPaise = 0;
  for (const entry of filteredEntries) {
    byCategory[entry.category] += entry.amountPaise;
    countByCategory[entry.category] += 1;
    totalCostPaise += entry.amountPaise;
  }

  const categoryBudgets = normalizeProjectBudgets(inputs.project.budgets);
  const totalBudgetPaise =
    inputs.project.totalBudgetPaise ?? totalProjectBudgetPaise(categoryBudgets);

  const categories: ProjectCategoryCostSummary[] = PROJECT_COST_CATEGORIES.map(
    ({ value: category, label }) => {
      const actualPaise = byCategory[category];
      const sharePercent =
        totalCostPaise > 0 ? Math.round((actualPaise / totalCostPaise) * 1000) / 10 : null;
      return {
        category,
        label,
        budgetPaise: categoryBudgets[category],
        actualPaise,
        transactionCount: countByCategory[category],
        sharePercent,
      };
    },
  );

  // Build per-site breakdown across project sites + unassigned project-level costs if present
  const siteAccumulators = new Map<string | null, ProjectSiteCostSummary>();
  const projectSites = [...(inputs.project.sites ?? [])].sort((a, b) =>
    a.code.localeCompare(b.code),
  );
  for (const site of projectSites) {
    if (filters.siteId && filters.siteId !== site.id) continue;
    siteAccumulators.set(site.id, {
      siteId: site.id,
      siteCode: site.code,
      siteName: site.name,
      siteLabel: `${site.code} · ${site.name}`,
      active: site.active,
      byCategory: normalizeProjectBudgets(),
      totalPaise: 0,
      transactionCount: 0,
    });
  }

  for (const entry of filteredEntries) {
    let siteSummary = siteAccumulators.get(entry.siteId);
    if (!siteSummary) {
      siteSummary = {
        siteId: entry.siteId,
        siteCode: entry.siteCode,
        siteName: entry.siteName ?? 'Project-wide (no site)',
        siteLabel: entry.siteLabel ?? 'Project-wide (no site)',
        active: true,
        byCategory: normalizeProjectBudgets(),
        totalPaise: 0,
        transactionCount: 0,
      };
      siteAccumulators.set(entry.siteId, siteSummary);
    }
    siteSummary.byCategory[entry.category] += entry.amountPaise;
    siteSummary.totalPaise += entry.amountPaise;
    siteSummary.transactionCount += 1;
  }

  const bySite = [...siteAccumulators.values()].sort((a, b) => {
    if (a.siteId === null) return 1;
    if (b.siteId === null) return -1;
    return (a.siteCode ?? '').localeCompare(b.siteCode ?? '');
  });

  return {
    projectId: inputs.project.id,
    projectCode: inputs.project.code,
    projectName: inputs.project.name,
    filters,
    totalBudgetPaise,
    totalCostPaise,
    transactionCount: filteredEntries.length,
    byCategory,
    categories,
    bySite,
    entries: filteredEntries,
  };
}

export const buildProjectCostReport = buildProjectCostSummary;
