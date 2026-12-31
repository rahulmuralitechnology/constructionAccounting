import {
  BILL_STATUS_LABELS,
  formatQuantityCompact,
  GST_RATES,
  QUANTITY_SCALE,
  type Bill,
  type BillLine,
} from './bill';
import { CLAIM_METHOD_LABELS, CLAIM_STATUS_LABELS, type ExpenseClaimSummary } from './claim';
import type { EquipmentHire } from './equipment';
import { OFFICE_EXPENSE_STATUS_LABELS, type OfficeExpenseSummary } from './expense';
import type { IsoDate } from './financial-year';
import { validateInvoice, type InvoiceInput } from './invoice';
import type { MaterialMovement } from './material';
import type { PettyCashEntry } from './petty-cash';
import { paymentBillableAmountPaise, type PaymentSummary } from './payment';
import {
  formatBillingMarkupRate,
  isProjectBillingMarkupType,
  MAX_BILLING_MARKUP_RATE_BP,
  MAX_PROJECT_PAISE,
  type ProjectBillingMarkupType,
} from './project';

/**
 * F4.11 Billable expense flag (Req 8.13, Ex 11).
 *
 * Every office expense, TA/DA claim, and petty cash expense voucher carries a `billableStatus`:
 * - `non_billable` (default): internal company cost, strictly excluded from the billable cost list.
 * - `billable`: recoverable from a client — requires both `projectId` and `clientId`.
 * - `pending_review`: held in a review queue until classified as `billable` or `non_billable`.
 */
export const BILLABLE_STATUSES = ['non_billable', 'billable', 'pending_review'] as const;
export type BillableStatus = (typeof BILLABLE_STATUSES)[number];

export const BILLABLE_STATUS_LABELS: Record<BillableStatus, string> = {
  non_billable: 'Non-billable',
  billable: 'Billable',
  pending_review: 'Pending review',
};

export const BILLABLE_STATUS_OPTIONS: readonly { value: BillableStatus; label: string }[] =
  BILLABLE_STATUSES.map((value) => ({
    value,
    label: BILLABLE_STATUS_LABELS[value],
  }));

export function isBillableStatus(value: unknown): value is BillableStatus {
  return typeof value === 'string' && (BILLABLE_STATUSES as readonly string[]).includes(value);
}

export function normalizeBillableStatus(value: unknown): BillableStatus {
  return isBillableStatus(value) ? value : 'non_billable';
}

/**
 * Validates billability fields on expenses, TA/DA claims, petty cash vouchers, and classification updates.
 * When `billableStatus === 'billable'`, both `projectId` and `clientId` are mandatory.
 */
export function validateBillableFields(
  input: {
    billableStatus?: unknown;
    projectId?: string | null;
    clientId?: string | null;
  },
  options?: { requireClient?: boolean },
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (input.billableStatus !== undefined && !isBillableStatus(input.billableStatus)) {
    errors.billableStatus =
      'Choose whether this expense is billable, non-billable, or pending review.';
    return errors;
  }

  const status: BillableStatus = input.billableStatus ?? 'non_billable';
  const requireClient = options?.requireClient ?? true;
  if (status === 'billable') {
    if (!input.projectId?.trim()) {
      errors.projectId = 'Select a project for a billable expense.';
    }
    if (requireClient && !input.clientId?.trim()) {
      errors.clientId = 'Select a client for a billable expense.';
    }
  }

  return errors;
}

export const BILLABLE_COST_SOURCE_TYPES = [
  'expense',
  'claim',
  'petty_cash',
  'bill_line',
  'material_issue',
  'equipment_hire',
  'supplier_payment',
] as const;
export type BillableCostSourceType = (typeof BILLABLE_COST_SOURCE_TYPES)[number];

export function isBillableCostSourceType(value: unknown): value is BillableCostSourceType {
  return (
    typeof value === 'string' && (BILLABLE_COST_SOURCE_TYPES as readonly string[]).includes(value)
  );
}

export const BILLABLE_COST_SOURCE_LABELS: Record<BillableCostSourceType, string> = {
  expense: 'Office expense',
  claim: 'TA/DA claim',
  petty_cash: 'Petty cash voucher',
  bill_line: 'Supplier bill',
  material_issue: 'Material issue',
  equipment_hire: 'Equipment hire',
  supplier_payment: 'Supplier / advance payment',
};

export const BILLABLE_COST_VIEWS = [
  'billable',
  'ready_to_bill',
  'billed',
  'pending_review',
] as const;
export type BillableCostView = (typeof BILLABLE_COST_VIEWS)[number];

export function isBillableCostView(value: unknown): value is BillableCostView {
  return typeof value === 'string' && (BILLABLE_COST_VIEWS as readonly string[]).includes(value);
}

export interface BillableCostItem {
  /** Composite unique row key `${sourceType}:${sourceId}` for DataGrid. */
  id: string;
  sourceType: BillableCostSourceType;
  sourceId: string;
  /** Populated for `petty_cash` entries so UI can drill down to the petty cash fund. */
  fundId: string | null;
  /** Populated for `bill_line` entries so UI can drill down to the supplier bill. */
  billId?: string | null;
  documentNumber: string;
  costDate: IsoDate;
  categoryOrType: string;
  description: string;
  payeeLabel: string;
  quantityLabel?: string;
  /** Pre-tax recoverable cost amount in paise. */
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
  status: string;
  statusLabel: string;
  /** True when billable, posted/settled, linked to client+project, and not yet billed (F5.10). */
  readyToBill: boolean;
  billableStatus: BillableStatus;
  clientId: string | null;
  clientName: string | null;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  voucher: { id: string; number: string | null } | null;
}

export interface BillableCostsSummary {
  billableCount: number;
  totalBillablePaise: number;
  readyToBillCount: number;
  readyToBillPaise: number;
  unbilledPaise: number;
  billedCount: number;
  billedPaise: number;
  pendingReviewCount: number;
  pendingReviewPaise: number;
}

export interface BillableCostsResponse {
  view: BillableCostView;
  items: BillableCostItem[];
  summary: BillableCostsSummary;
}

export interface ClassifyBillableCostInput {
  billableStatus: BillableStatus;
  clientId?: string | null;
  projectId?: string | null;
}

export function isDocumentReadyToBill(status: string, billedInvoiceId: string | null): boolean {
  if (billedInvoiceId) return false;
  return status === 'posted' || status === 'settled';
}

function isItemReadyToBill(params: {
  billableStatus: BillableStatus;
  status: string;
  billedInvoiceId: string | null;
  amountPaise: number;
  clientId: string | null;
  projectId: string | null;
}): boolean {
  return (
    params.billableStatus === 'billable' &&
    isDocumentReadyToBill(params.status, params.billedInvoiceId) &&
    params.amountPaise > 0 &&
    Boolean(params.clientId) &&
    Boolean(params.projectId)
  );
}

export function officeExpenseToBillableCostItem(
  expense: OfficeExpenseSummary,
): BillableCostItem | null {
  const billableStatus = normalizeBillableStatus(expense.billableStatus);
  const billedInvoiceId = expense.billedInvoiceId ?? null;
  const clientId = expense.clientId ?? null;
  return {
    id: `expense:${expense.id}`,
    sourceType: 'expense',
    sourceId: expense.id,
    fundId: null,
    billId: null,
    documentNumber: expense.expenseNumber,
    costDate: expense.expenseDate,
    categoryOrType: expense.categoryName,
    description: expense.description,
    payeeLabel: expense.payeeLabel || '—',
    amountPaise: expense.amountPaise,
    taxPaise: expense.taxPaise,
    totalPaise: expense.totalPaise,
    status: expense.status,
    statusLabel: OFFICE_EXPENSE_STATUS_LABELS[expense.status],
    readyToBill: isItemReadyToBill({
      billableStatus,
      status: expense.status,
      billedInvoiceId,
      amountPaise: expense.amountPaise,
      clientId,
      projectId: expense.projectId,
    }),
    billableStatus,
    clientId,
    clientName: expense.clientName ?? null,
    projectId: expense.projectId,
    projectName: expense.projectName,
    siteId: expense.siteId,
    siteName: expense.siteName,
    billedInvoiceId,
    billedInvoiceNumber: expense.billedInvoiceNumber ?? null,
    voucher: expense.voucher,
  };
}

export function expenseClaimToBillableCostItem(
  claim: ExpenseClaimSummary,
): BillableCostItem | null {
  const billableStatus = normalizeBillableStatus(claim.billableStatus);
  const billedInvoiceId = claim.billedInvoiceId ?? null;
  const clientId = claim.clientId ?? null;
  return {
    id: `claim:${claim.id}`,
    sourceType: 'claim',
    sourceId: claim.id,
    fundId: null,
    billId: null,
    documentNumber: claim.claimNumber,
    costDate: claim.toDate,
    categoryOrType: CLAIM_METHOD_LABELS[claim.method],
    description: `${claim.purpose} (${claim.origin} → ${claim.destination})`,
    payeeLabel: claim.employeeName,
    amountPaise: claim.totalPaise,
    taxPaise: 0,
    totalPaise: claim.totalPaise,
    status: claim.status,
    statusLabel: CLAIM_STATUS_LABELS[claim.status],
    readyToBill: isItemReadyToBill({
      billableStatus,
      status: claim.status,
      billedInvoiceId,
      amountPaise: claim.totalPaise,
      clientId,
      projectId: claim.projectId,
    }),
    billableStatus,
    clientId,
    clientName: claim.clientName ?? null,
    projectId: claim.projectId,
    projectName: claim.projectName,
    siteId: claim.siteId,
    siteName: claim.siteName,
    billedInvoiceId,
    billedInvoiceNumber: claim.billedInvoiceNumber ?? null,
    voucher: claim.voucher ? { id: claim.voucher.id, number: claim.voucher.number } : null,
  };
}

export function pettyCashEntryToBillableCostItem(
  entry: PettyCashEntry,
  fund: { id: string; name: string },
): BillableCostItem | null {
  if (entry.entryType !== 'expense') return null;
  const billableStatus = normalizeBillableStatus(entry.billableStatus);
  const billedInvoiceId = entry.billedInvoiceId ?? null;
  const clientId = entry.clientId ?? null;
  const payee = entry.partyName?.trim() || entry.payeeName.trim() || fund.name;
  return {
    id: `petty_cash:${entry.id}`,
    sourceType: 'petty_cash',
    sourceId: entry.id,
    fundId: fund.id,
    billId: null,
    documentNumber: entry.entryNumber,
    costDate: entry.entryDate,
    categoryOrType: entry.categoryName ?? 'Petty cash',
    description: entry.description,
    payeeLabel: payee,
    amountPaise: entry.amountPaise,
    taxPaise: 0,
    totalPaise: entry.amountPaise,
    status: 'posted',
    statusLabel: 'Posted',
    readyToBill: isItemReadyToBill({
      billableStatus,
      status: 'posted',
      billedInvoiceId,
      amountPaise: entry.amountPaise,
      clientId,
      projectId: entry.projectId,
    }),
    billableStatus,
    clientId,
    clientName: entry.clientName ?? null,
    projectId: entry.projectId,
    projectName: entry.projectName,
    siteId: entry.siteId,
    siteName: entry.siteName,
    billedInvoiceId,
    billedInvoiceNumber: entry.billedInvoiceNumber ?? null,
    voucher: entry.voucher,
  };
}

export function billLineToBillableCostItem(
  bill: Pick<
    Bill,
    'id' | 'supplierInvoiceNumber' | 'invoiceDate' | 'partyName' | 'status' | 'voucher'
  >,
  line: BillLine,
  labels?: { projectName?: string | null; siteName?: string | null; quantityLabel?: string },
): BillableCostItem | null {
  if (!line.id || line.amountPaise <= 0) return null;
  const billableStatus = normalizeBillableStatus(line.billableStatus);
  const billedInvoiceId = line.billedInvoiceId ?? null;
  const clientId = line.clientId ?? null;
  const projectId = line.projectId ?? null;
  return {
    id: `bill_line:${line.id}`,
    sourceType: 'bill_line',
    sourceId: line.id,
    fundId: null,
    billId: bill.id,
    documentNumber: `${bill.supplierInvoiceNumber} #${line.lineNo}`,
    costDate: bill.invoiceDate,
    categoryOrType: line.ledgerName,
    description: line.description,
    payeeLabel: bill.partyName,
    quantityLabel:
      labels?.quantityLabel ??
      (line.quantityMilli !== QUANTITY_SCALE ? formatQuantityCompact(line.quantityMilli) : ''),
    amountPaise: line.amountPaise,
    taxPaise: line.taxPaise,
    totalPaise: line.amountPaise + line.taxPaise,
    status: bill.status,
    statusLabel: BILL_STATUS_LABELS[bill.status],
    readyToBill: isItemReadyToBill({
      billableStatus,
      status: bill.status,
      billedInvoiceId,
      amountPaise: line.amountPaise,
      clientId,
      projectId,
    }),
    billableStatus,
    clientId,
    clientName: line.clientName ?? null,
    projectId,
    projectName: labels?.projectName ?? null,
    siteId: line.siteId ?? null,
    siteName: labels?.siteName ?? null,
    billedInvoiceId,
    billedInvoiceNumber: line.billedInvoiceNumber ?? null,
    voucher: bill.voucher,
  };
}

function projectCostRecordToBillableItem(params: {
  sourceType: 'material_issue' | 'equipment_hire';
  sourceId: string;
  billId: string | null;
  documentNumber: string;
  costDate: IsoDate;
  categoryOrType: string;
  description: string;
  payeeLabel: string;
  quantityLabel?: string;
  amountPaise: number;
  statusLabel: string;
  isBillable: boolean;
  projectId: string;
  projectName: string | null;
  clientId: string | null;
  clientName: string | null;
  siteId: string;
  siteName: string;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
}): BillableCostItem | null {
  if (params.amountPaise <= 0) return null;
  const billableStatus: BillableStatus = params.isBillable ? 'billable' : 'non_billable';
  const clientId = params.isBillable ? params.clientId : null;
  const clientName = params.isBillable ? params.clientName : null;
  return {
    id: `${params.sourceType}:${params.sourceId}`,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    fundId: null,
    billId: params.billId,
    documentNumber: params.documentNumber,
    costDate: params.costDate,
    categoryOrType: params.categoryOrType,
    description: params.description,
    payeeLabel: params.payeeLabel,
    quantityLabel: params.quantityLabel ?? '',
    amountPaise: params.amountPaise,
    taxPaise: 0,
    totalPaise: params.amountPaise,
    status: 'posted',
    statusLabel: params.statusLabel,
    readyToBill: isItemReadyToBill({
      billableStatus,
      status: 'posted',
      billedInvoiceId: params.billedInvoiceId,
      amountPaise: params.amountPaise,
      clientId,
      projectId: params.projectId,
    }),
    billableStatus,
    clientId,
    clientName,
    projectId: params.projectId,
    projectName: params.projectName,
    siteId: params.siteId,
    siteName: params.siteName,
    billedInvoiceId: params.billedInvoiceId,
    billedInvoiceNumber: params.billedInvoiceNumber,
    voucher: null,
  };
}

/**
 * Converts a material issue or billable direct material receipt into a BillableCostItem.
 * For billable receipts, supplier/cash/bank/petty-cash details and internal codes are intentionally
 * omitted so client bills show only Material name, Narration (if given), Amount, and optional Qty.
 */
export function materialIssueToBillableCostItem(
  movement: MaterialMovement,
  project: { name: string | null; clientId: string | null; clientName: string | null },
): BillableCostItem | null {
  const siteLabel = `${movement.siteCode} · ${movement.siteName}`;
  const qtyLabel =
    movement.quantityMilli > 0
      ? `${formatQuantityCompact(movement.quantityMilli)} ${movement.unit.toUpperCase()}`
      : '';
  if (movement.kind === 'receipt') {
    if (!movement.isBillable) return null;
    const narration = movement.notes.trim();
    return projectCostRecordToBillableItem({
      sourceType: 'material_issue',
      sourceId: movement.id,
      billId: null,
      documentNumber: '',
      costDate: movement.movementDate,
      categoryOrType: 'Material',
      description: narration ? `${movement.materialName} — ${narration}` : movement.materialName,
      payeeLabel: '',
      quantityLabel: qtyLabel,
      amountPaise: movement.valuePaise,
      statusLabel: 'Recorded',
      isBillable: true,
      projectId: movement.projectId,
      projectName: project.name,
      clientId: project.clientId,
      clientName: project.clientName,
      siteId: movement.siteId,
      siteName: siteLabel,
      billedInvoiceId: movement.billedInvoiceId ?? null,
      billedInvoiceNumber: movement.billedInvoiceNumber ?? null,
    });
  }
  return projectCostRecordToBillableItem({
    sourceType: 'material_issue',
    sourceId: movement.id,
    billId: movement.billId,
    documentNumber: movement.reference || `${movement.materialCode} · ${movement.siteCode}`,
    costDate: movement.movementDate,
    categoryOrType: 'Material issue',
    description: movement.activity
      ? `${movement.materialName} — ${movement.activity}`
      : movement.materialName,
    payeeLabel: movement.supplierName || siteLabel,
    quantityLabel: qtyLabel,
    amountPaise: movement.valuePaise,
    statusLabel: 'Issued',
    isBillable: Boolean(movement.isBillable),
    projectId: movement.projectId,
    projectName: project.name,
    clientId: project.clientId,
    clientName: project.clientName,
    siteId: movement.siteId,
    siteName: siteLabel,
    billedInvoiceId: movement.billedInvoiceId ?? null,
    billedInvoiceNumber: movement.billedInvoiceNumber ?? null,
  });
}

/** Converts an equipment hire log into a BillableCostItem (F5.14). */
export function equipmentHireToBillableCostItem(
  hire: EquipmentHire,
  project: { name: string | null; clientId: string | null; clientName: string | null },
): BillableCostItem | null {
  const siteLabel = `${hire.siteCode} · ${hire.siteName}`;
  return projectCostRecordToBillableItem({
    sourceType: 'equipment_hire',
    sourceId: hire.id,
    billId: hire.billId,
    documentNumber: hire.reference || `${hire.siteCode} · ${hire.startDate}`,
    costDate: hire.startDate,
    categoryOrType: 'Equipment hire',
    description: `${hire.equipment} (per ${hire.rateBasis})`,
    payeeLabel: hire.supplierName || siteLabel,
    quantityLabel: `${formatQuantityCompact(hire.durationMilli)} ${hire.rateBasis === 'hour' ? 'HRS' : 'DAYS'}`,
    amountPaise: hire.amountPaise,
    statusLabel: 'Recorded',
    isBillable: Boolean(hire.isBillable),
    projectId: hire.projectId,
    projectName: project.name,
    clientId: project.clientId,
    clientName: project.clientName,
    siteId: hire.siteId,
    siteName: siteLabel,
    billedInvoiceId: hire.billedInvoiceId ?? null,
    billedInvoiceNumber: hire.billedInvoiceNumber ?? null,
  });
}

/** Converts a project-linked supplier/advance payment into a BillableCostItem. */
export function supplierPaymentToBillableCostItem(
  payment: Pick<
    PaymentSummary,
    | 'id'
    | 'partyName'
    | 'paymentDate'
    | 'reference'
    | 'amountPaise'
    | 'advancePaise'
    | 'projectId'
    | 'isBillable'
    | 'billedInvoiceId'
    | 'billedInvoiceNumber'
    | 'voucher'
  > & { narration: string },
  project: { name: string | null; clientId: string | null; clientName: string | null },
): BillableCostItem | null {
  if (!payment.projectId) return null;
  const amountPaise = paymentBillableAmountPaise(payment);
  if (amountPaise <= 0) return null;
  const isAdvance = (payment.advancePaise ?? 0) > 0;
  const isBillable = Boolean(payment.isBillable);
  const billableStatus: BillableStatus = isBillable ? 'billable' : 'non_billable';
  const clientId = isBillable ? project.clientId : null;
  const clientName = isBillable ? project.clientName : null;
  const billedInvoiceId = payment.billedInvoiceId ?? null;
  const description =
    payment.narration.trim() ||
    (isAdvance
      ? `Advance payment — ${payment.partyName}`
      : `Payment — ${payment.partyName}`);
  return {
    id: `supplier_payment:${payment.id}`,
    sourceType: 'supplier_payment',
    sourceId: payment.id,
    fundId: null,
    billId: null,
    documentNumber: payment.voucher.number || payment.reference || 'Payment',
    costDate: payment.paymentDate,
    categoryOrType: isAdvance ? 'Advance payment' : 'Supplier payment',
    description,
    payeeLabel: payment.partyName,
    quantityLabel: '',
    amountPaise,
    taxPaise: 0,
    totalPaise: amountPaise,
    status: 'posted',
    statusLabel: 'Posted',
    readyToBill: isItemReadyToBill({
      billableStatus,
      status: 'posted',
      billedInvoiceId,
      amountPaise,
      clientId,
      projectId: payment.projectId,
    }),
    billableStatus,
    clientId,
    clientName,
    projectId: payment.projectId,
    projectName: project.name,
    siteId: null,
    siteName: null,
    billedInvoiceId,
    billedInvoiceNumber: payment.billedInvoiceNumber ?? null,
    voucher: payment.voucher,
  };
}

export type NonBillableProjectItemKind =
  'work_entry' | 'attendance' | 'material_issue' | 'equipment_hire';

export interface NonBillableProjectItem {
  id: string;
  kind: NonBillableProjectItemKind;
  kindLabel: string;
  itemDate: IsoDate;
  siteLabel: string;
  description: string;
  metricLabel: string;
  amountPaise: number | null;
}

/**
 * Collects read-only non-billable costs and activities recorded against a project (F5.14).
 * These records stay in internal project cost / margin calculations and are excluded from all
 * client billing selections.
 */
export function collectNonBillableProjectItems(input: {
  workEntries?: readonly {
    id: string;
    workDate: IsoDate;
    itemName: string;
    unit: string;
    description: string;
    siteName: string | null;
    quantityMilli: number;
    amountPaise: number;
    isBillable: boolean;
  }[];
  attendance?: readonly {
    id: string;
    workDate: IsoDate;
    siteCode: string;
    siteName: string;
    contractorName: string;
    activity: string;
    workers: number;
    hoursCenti: number;
    isBillable?: boolean;
  }[];
  materialMovements?: readonly MaterialMovement[];
  equipmentHires?: readonly EquipmentHire[];
}): NonBillableProjectItem[] {
  const items: NonBillableProjectItem[] = [];

  for (const entry of input.workEntries ?? []) {
    if (entry.isBillable) continue;
    items.push({
      id: `work_entry:${entry.id}`,
      kind: 'work_entry',
      kindLabel: 'Agreed-rate work',
      itemDate: entry.workDate,
      siteLabel: entry.siteName ?? 'All sites',
      description: entry.description ? `${entry.itemName} — ${entry.description}` : entry.itemName,
      metricLabel: `${(entry.quantityMilli / QUANTITY_SCALE).toString()} ${entry.unit}`,
      amountPaise: entry.amountPaise,
    });
  }

  for (const row of input.attendance ?? []) {
    if (row.isBillable) continue;
    items.push({
      id: `attendance:${row.id}`,
      kind: 'attendance',
      kindLabel: 'Labour activity',
      itemDate: row.workDate,
      siteLabel: `${row.siteCode} · ${row.siteName}`,
      description: `${row.contractorName} — ${row.activity}`,
      metricLabel: `${row.workers} workers · ${(row.hoursCenti / 100).toFixed(2)} hrs`,
      amountPaise: null,
    });
  }

  for (const movement of input.materialMovements ?? []) {
    const isDirectReceipt = movement.kind === 'receipt' && movement.quantityMilli <= 0;
    if ((movement.kind !== 'issue' && !isDirectReceipt) || movement.isBillable) continue;
    const detailText = movement.kind === 'receipt' ? movement.notes.trim() : movement.activity;
    items.push({
      id: `material_issue:${movement.id}`,
      kind: 'material_issue',
      kindLabel: movement.kind === 'receipt' ? 'Material purchase' : 'Material issue',
      itemDate: movement.movementDate,
      siteLabel: `${movement.siteCode} · ${movement.siteName}`,
      description: detailText ? `${movement.materialName} — ${detailText}` : movement.materialName,
      metricLabel:
        movement.quantityMilli > 0
          ? `${(movement.quantityMilli / QUANTITY_SCALE).toString()} ${movement.unit}`
          : '—',
      amountPaise: movement.valuePaise,
    });
  }

  for (const hire of input.equipmentHires ?? []) {
    if (hire.isBillable) continue;
    items.push({
      id: `equipment_hire:${hire.id}`,
      kind: 'equipment_hire',
      kindLabel: 'Equipment hire',
      itemDate: hire.startDate,
      siteLabel: `${hire.siteCode} · ${hire.siteName}`,
      description: `${hire.equipment} (per ${hire.rateBasis})`,
      metricLabel: `${(hire.durationMilli / QUANTITY_SCALE).toString()} ${hire.rateBasis}(s)`,
      amountPaise: hire.amountPaise,
    });
  }

  return items.sort((a, b) => b.itemDate.localeCompare(a.itemDate) || a.id.localeCompare(b.id));
}

export interface BillableCostFilter {
  view?: BillableCostView;
  clientId?: string | null;
  projectId?: string | null;
  sourceType?: BillableCostSourceType | null;
  readyOnly?: boolean;
}

/**
 * Builds the filtered billable cost list and summary metrics across all expense sources.
 * Non-billable items (`billableStatus === 'non_billable'`) are strictly excluded from both
 * the billable cost list and the pending review queue (Req 8.13, Ex 11).
 */
export function buildBillableCostsResponse(
  candidates: readonly (BillableCostItem | null | undefined)[],
  filter?: BillableCostFilter,
): BillableCostsResponse {
  const view: BillableCostView = isBillableCostView(filter?.view) ? filter.view : 'billable';
  const clientFilter = filter?.clientId?.trim() || null;
  const projectFilter = filter?.projectId?.trim() || null;
  const sourceFilter = filter?.sourceType ?? null;
  const readyOnly = Boolean(filter?.readyOnly);

  const matchingScope = candidates.filter((item): item is BillableCostItem => {
    if (!item) return false;
    // Ex 11: Non-billable items are never part of billable costs or pending review.
    if (item.billableStatus === 'non_billable') return false;
    if (clientFilter && item.clientId !== clientFilter) return false;
    if (projectFilter && item.projectId !== projectFilter) return false;
    if (sourceFilter && item.sourceType !== sourceFilter) return false;
    return true;
  });

  const sorted = [...matchingScope].sort(
    (a, b) =>
      b.costDate.localeCompare(a.costDate) ||
      b.documentNumber.localeCompare(a.documentNumber) ||
      a.id.localeCompare(b.id),
  );

  const billableItems = sorted.filter((item) => item.billableStatus === 'billable');
  const pendingReviewItems = sorted.filter((item) => item.billableStatus === 'pending_review');
  const readyItems = billableItems.filter((item) => item.readyToBill);
  const billedItems = billableItems.filter((item) => Boolean(item.billedInvoiceId));

  const summary: BillableCostsSummary = {
    billableCount: billableItems.length,
    totalBillablePaise: billableItems.reduce((sum, item) => sum + item.amountPaise, 0),
    readyToBillCount: readyItems.length,
    readyToBillPaise: readyItems.reduce((sum, item) => sum + item.amountPaise, 0),
    unbilledPaise: billableItems
      .filter((item) => !item.billedInvoiceId)
      .reduce((sum, item) => sum + item.amountPaise, 0),
    billedCount: billedItems.length,
    billedPaise: billedItems.reduce((sum, item) => sum + item.amountPaise, 0),
    pendingReviewCount: pendingReviewItems.length,
    pendingReviewPaise: pendingReviewItems.reduce((sum, item) => sum + item.amountPaise, 0),
  };

  let items: BillableCostItem[];
  switch (view) {
    case 'pending_review':
      items = pendingReviewItems;
      break;
    case 'ready_to_bill':
      items = readyItems;
      break;
    case 'billed':
      items = billedItems;
      break;
    case 'billable':
      items = readyOnly ? readyItems : billableItems;
      break;
  }

  return { view, items, summary };
}

/**
 * F5.10 Exact-cost billing (Req 7.2, Ex 8).
 *
 * Selects eligible posted/settled unbilled billable costs for a single client,
 * generates a draft client invoice at exact pre-tax cost (quantity 1 × amountPaise, tax added
 * separately), and locks the source cost records via `billedInvoiceId`.
 */
export interface BillableCostRef {
  sourceType: BillableCostSourceType;
  sourceId: string;
}

export const billableCostKey = (ref: Pick<BillableCostRef, 'sourceType' | 'sourceId'>): string =>
  `${ref.sourceType}:${ref.sourceId}`;

export interface ExactCostBillingInput {
  items: readonly BillableCostRef[];
  incomeLedgerId: string;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  placeOfSupply?: string;
  taxRate?: number;
  narration?: string;
  projectId?: string | null;
  siteId?: string | null;
  retentionRateBp?: number;
  retentionReleaseDate?: IsoDate | null;
}

export interface ExactCostSelectionSummary {
  count: number;
  subtotalPaise: number;
  clientIds: string[];
  projectIds: string[];
  singleClientId: string | null;
  singleProjectId: string | null;
  singleSiteId: string | null;
  hasMixedClients: boolean;
  hasIneligibleItems: boolean;
  canBill: boolean;
  validationError: string | null;
}

export function isBillableCostEligibleForBilling(item: BillableCostItem): boolean {
  return (
    item.billableStatus === 'billable' &&
    !item.billedInvoiceId &&
    item.readyToBill &&
    item.amountPaise > 0 &&
    Boolean(item.clientId) &&
    Boolean(item.projectId)
  );
}

export function summarizeExactCostSelection(
  items: readonly BillableCostItem[],
): ExactCostSelectionSummary {
  if (items.length === 0) {
    return {
      count: 0,
      subtotalPaise: 0,
      clientIds: [],
      projectIds: [],
      singleClientId: null,
      singleProjectId: null,
      singleSiteId: null,
      hasMixedClients: false,
      hasIneligibleItems: false,
      canBill: false,
      validationError: null,
    };
  }

  const hasIneligibleItems = items.some((item) => !isBillableCostEligibleForBilling(item));
  const clientIds = [...new Set(items.map((item) => item.clientId).filter(Boolean))] as string[];
  const projectIds = [...new Set(items.map((item) => item.projectId).filter(Boolean))] as string[];
  const siteIds = [...new Set(items.map((item) => item.siteId).filter(Boolean))] as string[];

  const hasMixedClients = clientIds.length > 1;
  const singleClientId = clientIds.length === 1 ? clientIds[0]! : null;
  const singleProjectId = projectIds.length === 1 ? projectIds[0]! : null;
  const singleSiteId =
    siteIds.length === 1 && items.every((item) => item.siteId === siteIds[0]) ? siteIds[0]! : null;

  let validationError: string | null = null;
  if (hasIneligibleItems) {
    validationError = 'Only confirmed, unbilled billable costs can be included.';
  } else if (hasMixedClients || !singleClientId) {
    validationError = 'All selected costs must belong to the same client.';
  }

  return {
    count: items.length,
    subtotalPaise: items.reduce((sum, item) => sum + item.amountPaise, 0),
    clientIds,
    projectIds,
    singleClientId,
    singleProjectId,
    singleSiteId,
    hasMixedClients,
    hasIneligibleItems,
    canBill: !hasIneligibleItems && !hasMixedClients && Boolean(singleClientId),
    validationError,
  };
}

export function formatExactCostLineDescription(
  item: Pick<BillableCostItem, 'documentNumber' | 'description'>,
): string {
  const full = `${item.documentNumber} — ${item.description}`.trim();
  if (full.length <= 300) return full;
  return `${full.slice(0, 299)}…`;
}

export function sortExactCostItems(items: readonly BillableCostItem[]): BillableCostItem[] {
  return [...items].sort(
    (a, b) =>
      a.costDate.localeCompare(b.costDate) ||
      a.documentNumber.localeCompare(b.documentNumber) ||
      a.id.localeCompare(b.id),
  );
}

export interface ExactCostSelectionValidation {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  selectedItems: BillableCostItem[];
  clientId: string | null;
  projectId: string | null;
  siteId: string | null;
}

export function validateExactCostSelection(
  refs: readonly BillableCostRef[],
  resolvedByKey: ReadonlyMap<string, BillableCostItem>,
  options?: { projectId?: string | null; siteId?: string | null },
): ExactCostSelectionValidation {
  const fieldErrors: Record<string, string> = {};
  let conflictMessage: string | null = null;

  if (refs.length === 0) {
    fieldErrors.items = 'Select at least one billable cost to invoice.';
    return {
      fieldErrors,
      conflictMessage,
      selectedItems: [],
      clientId: null,
      projectId: null,
      siteId: null,
    };
  }

  if (refs.length > 200) {
    fieldErrors.items = 'Bill at most 200 cost items per invoice.';
    return {
      fieldErrors,
      conflictMessage,
      selectedItems: [],
      clientId: null,
      projectId: null,
      siteId: null,
    };
  }

  const seen = new Set<string>();
  const selectedItems: BillableCostItem[] = [];
  for (const ref of refs) {
    const key = billableCostKey(ref);
    if (seen.has(key)) {
      fieldErrors.items = 'Remove duplicate cost items from the billing selection.';
      return {
        fieldErrors,
        conflictMessage,
        selectedItems: [],
        clientId: null,
        projectId: null,
        siteId: null,
      };
    }
    seen.add(key);

    const item = resolvedByKey.get(key);
    if (!item) {
      fieldErrors.items = 'One or more selected cost items could not be found.';
      return {
        fieldErrors,
        conflictMessage,
        selectedItems: [],
        clientId: null,
        projectId: null,
        siteId: null,
      };
    }
    selectedItems.push(item);
  }

  for (const item of selectedItems) {
    if (item.billedInvoiceId) {
      conflictMessage = `${item.documentNumber} has already been billed on ${item.billedInvoiceNumber ?? 'a client invoice'} and is locked.`;
      fieldErrors.items = conflictMessage;
      break;
    }
    if (item.billableStatus !== 'billable') {
      fieldErrors.items = `${item.documentNumber} is marked ${BILLABLE_STATUS_LABELS[item.billableStatus].toLowerCase()} and cannot be billed.`;
      break;
    }
    if (!item.readyToBill) {
      conflictMessage = `${item.documentNumber} is ${item.statusLabel.toLowerCase()} and must be posted before billing.`;
      fieldErrors.items = conflictMessage;
      break;
    }
    if (!item.clientId || !item.projectId || item.amountPaise <= 0) {
      fieldErrors.items = `${item.documentNumber} is missing a client, project, or positive cost amount.`;
      break;
    }
  }

  const summary = summarizeExactCostSelection(selectedItems);
  if (!fieldErrors.items && (summary.hasMixedClients || !summary.singleClientId)) {
    fieldErrors.items =
      'All selected costs in an exact-cost invoice must belong to the same client.';
  }

  const requestedProjectId = options?.projectId?.trim() || null;
  if (requestedProjectId && selectedItems.some((item) => item.projectId !== requestedProjectId)) {
    fieldErrors.projectId = 'All selected costs must belong to the chosen project.';
  }

  const resolvedProjectId = requestedProjectId ?? summary.singleProjectId;
  const requestedSiteId = options?.siteId?.trim() || null;
  const resolvedSiteId = requestedSiteId ?? summary.singleSiteId;

  return {
    fieldErrors,
    conflictMessage,
    selectedItems,
    clientId: summary.singleClientId,
    projectId: resolvedProjectId,
    siteId: resolvedSiteId,
  };
}

export function buildExactCostInvoiceInput(
  selectedItems: readonly BillableCostItem[],
  input: Omit<ExactCostBillingInput, 'items'>,
  resolved?: { clientId?: string | null; projectId?: string | null; siteId?: string | null },
): InvoiceInput {
  const ordered = sortExactCostItems(selectedItems);
  const summary = summarizeExactCostSelection(ordered);
  const taxRate = input.taxRate ?? 0;

  return {
    partyId: resolved?.clientId ?? summary.singleClientId ?? '',
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    projectId:
      resolved?.projectId !== undefined
        ? resolved.projectId
        : input.projectId !== undefined
          ? input.projectId || null
          : summary.singleProjectId,
    siteId:
      resolved?.siteId !== undefined
        ? resolved.siteId
        : input.siteId !== undefined
          ? input.siteId || null
          : summary.singleSiteId,
    placeOfSupply: (input.placeOfSupply ?? '').trim(),
    narration: (input.narration ?? '').trim(),
    retentionRateBp: input.retentionRateBp ?? 0,
    retentionReleaseDate: input.retentionReleaseDate ?? null,
    lines: ordered.map((item) => ({
      description: formatExactCostLineDescription(item),
      ledgerId: input.incomeLedgerId,
      quantityMilli: QUANTITY_SCALE,
      ratePaise: item.amountPaise,
      taxRate,
    })),
  };
}

function mergeInvoiceValidationErrors(
  errors: Record<string, string>,
  invoiceInput: InvoiceInput,
  incomeLedgerId: string,
  taxRate: number,
): void {
  if (invoiceInput.lines.length > 0) {
    const invoiceErrors = validateInvoice(invoiceInput);
    for (const [field, message] of Object.entries(invoiceErrors)) {
      if (field.startsWith('lines.')) {
        if (field.endsWith('.ledgerId') && !errors.incomeLedgerId) {
          errors.incomeLedgerId = message;
        } else if (field.endsWith('.taxRate') && !errors.taxRate) {
          errors.taxRate = message;
        } else if (!errors.items) {
          errors.items = message;
        }
      } else if (field === 'partyId') {
        if (!errors.items) errors.items = message;
      } else {
        errors[field] = message;
      }
    }
    return;
  }

  const headerErrors = validateInvoice({
    ...invoiceInput,
    partyId: invoiceInput.partyId || 'placeholder',
    lines: [
      {
        description: 'placeholder',
        ledgerId: incomeLedgerId || 'placeholder',
        quantityMilli: QUANTITY_SCALE,
        ratePaise: 100,
        taxRate: (GST_RATES as readonly number[]).includes(taxRate) ? taxRate : 0,
      },
    ],
  });
  for (const [field, message] of Object.entries(headerErrors)) {
    if (!field.startsWith('lines.') && field !== 'partyId') {
      errors[field] = message;
    }
  }
}

export function validateExactCostBilling(
  selectedItems: readonly BillableCostItem[],
  input: Omit<ExactCostBillingInput, 'items'>,
  options?: { refs?: readonly BillableCostRef[] },
): {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  invoiceInput: InvoiceInput | null;
} {
  const resolvedMap = new Map(selectedItems.map((item) => [item.id, item]));
  const refs =
    options?.refs ??
    selectedItems.map((item) => ({ sourceType: item.sourceType, sourceId: item.sourceId }));

  const selection = validateExactCostSelection(refs, resolvedMap, {
    projectId: input.projectId ?? null,
    siteId: input.siteId ?? null,
  });
  const errors: Record<string, string> = { ...selection.fieldErrors };

  if (!input.incomeLedgerId?.trim()) {
    errors.incomeLedgerId = 'Choose an income ledger.';
  }
  const taxRate = input.taxRate ?? 0;
  if (!(GST_RATES as readonly number[]).includes(taxRate)) {
    errors.taxRate = 'Choose a valid GST rate.';
  }

  const invoiceInput = buildExactCostInvoiceInput(selectedItems, input, {
    clientId: selection.clientId,
    projectId: selection.projectId,
    siteId: selection.siteId,
  });

  mergeInvoiceValidationErrors(errors, invoiceInput, input.incomeLedgerId, taxRate);

  return {
    fieldErrors: errors,
    conflictMessage: selection.conflictMessage,
    invoiceInput: Object.keys(errors).length === 0 ? invoiceInput : null,
  };
}

/**
 * F5.11 Cost-plus-markup billing (Req 7.3, Ex 7).
 *
 * Applies a contract percentage or fixed markup on selected billable costs,
 * producing an invoice where GST is calculated on the post-markup pre-tax amount.
 */
export interface CostPlusMarkupConfig {
  billingMarkupType?: ProjectBillingMarkupType | null;
  billingMarkupRateBp?: number | null;
  billingMarkupFixedPaise?: number | null;
}

export interface CostPlusBreakdown {
  costSubtotalPaise: number;
  markupType: ProjectBillingMarkupType;
  markupRateBp: number;
  markupFixedPaise: number;
  markupPaise: number;
  preTaxSubtotalPaise: number;
}

export interface CostPlusBillingInput extends ExactCostBillingInput {
  billingMarkupType?: ProjectBillingMarkupType;
  billingMarkupRateBp?: number;
  billingMarkupFixedPaise?: number;
  markupLedgerId?: string | null;
}

export function calculateCostPlusMarkupPaise(
  costSubtotalPaise: number,
  config: CostPlusMarkupConfig,
): number {
  const safeCost =
    Number.isSafeInteger(costSubtotalPaise) && costSubtotalPaise > 0 ? costSubtotalPaise : 0;
  const type = config.billingMarkupType ?? 'none';
  if (type === 'percent') {
    const rateBp = config.billingMarkupRateBp ?? 0;
    if (!Number.isSafeInteger(rateBp) || rateBp <= 0) return 0;
    return Math.round((safeCost * rateBp) / 10_000);
  }
  if (type === 'fixed') {
    const fixedPaise = config.billingMarkupFixedPaise ?? 0;
    if (!Number.isSafeInteger(fixedPaise) || fixedPaise <= 0) return 0;
    return fixedPaise;
  }
  return 0;
}

export function computeCostPlusBreakdown(
  costSubtotalPaise: number,
  config: CostPlusMarkupConfig,
): CostPlusBreakdown {
  const markupType: ProjectBillingMarkupType = isProjectBillingMarkupType(config.billingMarkupType)
    ? config.billingMarkupType
    : 'none';
  const markupRateBp = markupType === 'percent' ? (config.billingMarkupRateBp ?? 0) : 0;
  const markupFixedPaise = markupType === 'fixed' ? (config.billingMarkupFixedPaise ?? 0) : 0;
  const markupPaise = calculateCostPlusMarkupPaise(costSubtotalPaise, {
    billingMarkupType: markupType,
    billingMarkupRateBp: markupRateBp,
    billingMarkupFixedPaise: markupFixedPaise,
  });
  return {
    costSubtotalPaise,
    markupType,
    markupRateBp,
    markupFixedPaise,
    markupPaise,
    preTaxSubtotalPaise: costSubtotalPaise + markupPaise,
  };
}

export function formatCostPlusMarkupLineDescription(
  breakdown: Pick<CostPlusBreakdown, 'markupType' | 'markupRateBp'>,
): string {
  if (breakdown.markupType === 'percent') {
    return `Cost-plus markup (${formatBillingMarkupRate(breakdown.markupRateBp)})`;
  }
  return 'Cost-plus fixed contract markup';
}

export function buildCostPlusInvoiceInput(
  selectedItems: readonly BillableCostItem[],
  input: Omit<CostPlusBillingInput, 'items'>,
  resolved?: { clientId?: string | null; projectId?: string | null; siteId?: string | null },
): { invoiceInput: InvoiceInput; breakdown: CostPlusBreakdown } {
  const baseInvoice = buildExactCostInvoiceInput(selectedItems, input, resolved);
  const costSubtotalPaise = baseInvoice.lines.reduce((sum, line) => sum + line.ratePaise, 0);
  const breakdown = computeCostPlusBreakdown(costSubtotalPaise, {
    billingMarkupType: input.billingMarkupType ?? 'none',
    billingMarkupRateBp: input.billingMarkupRateBp ?? 0,
    billingMarkupFixedPaise: input.billingMarkupFixedPaise ?? 0,
  });
  const taxRate = input.taxRate ?? 0;
  const markupLedgerId = input.markupLedgerId?.trim() || input.incomeLedgerId;
  const lines =
    breakdown.markupPaise > 0
      ? [
          ...baseInvoice.lines,
          {
            description: formatCostPlusMarkupLineDescription(breakdown),
            ledgerId: markupLedgerId,
            quantityMilli: QUANTITY_SCALE,
            ratePaise: breakdown.markupPaise,
            taxRate,
          },
        ]
      : baseInvoice.lines;

  return {
    invoiceInput: {
      ...baseInvoice,
      lines,
    },
    breakdown,
  };
}

export function validateCostPlusBilling(
  selectedItems: readonly BillableCostItem[],
  input: Omit<CostPlusBillingInput, 'items'>,
  options?: { refs?: readonly BillableCostRef[]; requireMarkup?: boolean },
): {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  breakdown: CostPlusBreakdown;
  invoiceInput: InvoiceInput | null;
} {
  const resolvedMap = new Map(selectedItems.map((item) => [item.id, item]));
  const refs =
    options?.refs ??
    selectedItems.map((item) => ({ sourceType: item.sourceType, sourceId: item.sourceId }));

  const selection = validateExactCostSelection(refs, resolvedMap, {
    projectId: input.projectId ?? null,
    siteId: input.siteId ?? null,
  });
  const errors: Record<string, string> = { ...selection.fieldErrors };
  const summary = summarizeExactCostSelection(selection.selectedItems);

  const markupType = input.billingMarkupType ?? 'none';
  if (!isProjectBillingMarkupType(markupType)) {
    errors.billingMarkupType = 'Choose a valid cost-plus billing markup type.';
  } else if (options?.requireMarkup && markupType === 'none') {
    errors.billingMarkupType =
      'Configure a cost-plus markup on the project or specify markup terms.';
  } else if (markupType !== 'none') {
    if (summary.projectIds.length > 1 && !errors.items) {
      errors.items = 'All selected costs in a cost-plus invoice must belong to the same project.';
    }
    if (markupType === 'percent') {
      const rateBp = input.billingMarkupRateBp ?? 0;
      if (!Number.isSafeInteger(rateBp) || rateBp <= 0 || rateBp > MAX_BILLING_MARKUP_RATE_BP) {
        errors.billingMarkupRateBp = 'Enter a markup percentage greater than 0% (up to 1,000%).';
      }
    } else if (markupType === 'fixed') {
      const fixedPaise = input.billingMarkupFixedPaise ?? 0;
      if (!Number.isSafeInteger(fixedPaise) || fixedPaise <= 0 || fixedPaise > MAX_PROJECT_PAISE) {
        errors.billingMarkupFixedPaise = 'Enter a fixed markup amount greater than zero.';
      }
    }
  }

  if (!input.incomeLedgerId?.trim()) {
    errors.incomeLedgerId = 'Choose an income ledger.';
  }
  const taxRate = input.taxRate ?? 0;
  if (!(GST_RATES as readonly number[]).includes(taxRate)) {
    errors.taxRate = 'Choose a valid GST rate.';
  }

  const { invoiceInput, breakdown } = buildCostPlusInvoiceInput(selectedItems, input, {
    clientId: selection.clientId,
    projectId: selection.projectId,
    siteId: selection.siteId,
  });

  if (invoiceInput.lines.length > 200 && !errors.items) {
    errors.items = 'Bill at most 199 cost items per cost-plus invoice.';
  }

  mergeInvoiceValidationErrors(errors, invoiceInput, input.incomeLedgerId, taxRate);

  return {
    fieldErrors: errors,
    conflictMessage: selection.conflictMessage,
    breakdown,
    invoiceInput: Object.keys(errors).length === 0 ? invoiceInput : null,
  };
}
