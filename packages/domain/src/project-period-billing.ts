import { GST_RATES, QUANTITY_SCALE } from './bill';
import { formatIsoDate, type IsoDate } from './financial-year';
import {
  invoiceTotals,
  validateInvoice,
  type Invoice,
  type InvoiceInput,
  type InvoicePeriodAttendanceLog,
  type InvoicePeriodBillingSummary,
  type InvoicePeriodItemSourceType,
  type InvoiceStatus,
  type InvoiceTotals,
  type PeriodEditLockStatus,
} from './invoice';
import { formatPaise } from './money';
import { paymentModeLabel, type PaymentMode } from './payment';
import { formatBillingMarkupRate, MAX_BILLING_MARKUP_RATE_BP, MAX_PROJECT_PAISE } from './project';

export const PROJECT_PERIOD_SOURCE_TYPES = [
  'work_entry',
  'material_issue',
  'equipment_hire',
  'bill_line',
  'expense',
  'claim',
  'petty_cash',
  'supplier_payment',
] as const;

export type ProjectPeriodSourceType = (typeof PROJECT_PERIOD_SOURCE_TYPES)[number];

export function isProjectPeriodSourceType(value: unknown): value is ProjectPeriodSourceType {
  return (
    typeof value === 'string' && (PROJECT_PERIOD_SOURCE_TYPES as readonly string[]).includes(value)
  );
}

export const PROJECT_PERIOD_SOURCE_LABELS: Record<ProjectPeriodSourceType, string> = {
  work_entry: 'Work / Agreed rate',
  material_issue: 'Material issue',
  equipment_hire: 'Equipment hire',
  bill_line: 'Supplier / Contractor bill',
  expense: 'Project expense',
  claim: 'TA/DA claim',
  petty_cash: 'Petty cash',
  supplier_payment: 'Advance / supplier payment',
};

export type ProjectPeriodProfitMode = 'per_entry' | 'total';

export const isProjectPeriodProfitMode = (value: unknown): value is ProjectPeriodProfitMode =>
  value === 'per_entry' || value === 'total';

export type ProjectPeriodTotalProfitType = 'percent' | 'fixed';

export const isProjectPeriodTotalProfitType = (
  value: unknown,
): value is ProjectPeriodTotalProfitType => value === 'percent' || value === 'fixed';

export function formatPeriodProfitLabel(
  profitMode: 'none' | 'per_entry' | 'total',
  totalProfitType: ProjectPeriodTotalProfitType | undefined,
  effectiveProfitRateBp: number,
): string {
  if (profitMode === 'total' && totalProfitType === 'fixed') {
    return effectiveProfitRateBp > 0
      ? `Profit (Round-off · ${formatBillingMarkupRate(effectiveProfitRateBp)} of this month's bill)`
      : `Profit (Round-off of this month's bill)`;
  }
  if (profitMode === 'per_entry') {
    return `Profit (Per-entry · ${formatBillingMarkupRate(effectiveProfitRateBp)} of this month's bill)`;
  }
  if (profitMode === 'total') {
    return `Profit (${formatBillingMarkupRate(effectiveProfitRateBp)} of this month's bill)`;
  }
  return 'No profit';
}

export function formatCpProfitLabel(
  profitMode: 'none' | 'per_entry' | 'total',
  totalProfitType: ProjectPeriodTotalProfitType | undefined,
  effectiveProfitRateBp: number,
  baseBilledPaise: number,
): string {
  const baseText = formatPaise(baseBilledPaise);
  if (profitMode === 'total' && totalProfitType === 'fixed') {
    return effectiveProfitRateBp > 0
      ? `C/P (Round-off · ${formatBillingMarkupRate(effectiveProfitRateBp)} of ${baseText})`
      : `C/P (Round-off of ${baseText})`;
  }
  if (profitMode === 'per_entry') {
    return `C/P (Per-entry · ${formatBillingMarkupRate(effectiveProfitRateBp)} of ${baseText})`;
  }
  if (profitMode === 'total') {
    return `C/P (${formatBillingMarkupRate(effectiveProfitRateBp)} of ${baseText})`;
  }
  return 'C/P (None)';
}

export const projectPeriodCandidateKey = (
  sourceType: InvoicePeriodItemSourceType | ProjectPeriodSourceType,
  sourceId: string,
): string => `${sourceType}:${sourceId}`;

export interface ProjectPeriodCandidateItem {
  /** Composite key `${sourceType}:${sourceId}`. */
  id: string;
  sourceType: ProjectPeriodSourceType;
  sourceId: string;
  entryDate: IsoDate;
  carriedForward: boolean;
  documentNumber: string;
  categoryLabel: string;
  description: string;
  payeeOrSite: string;
  quantityLabel: string;
  baseAmountPaise: number;
  siteId: string | null;
  siteName: string | null;
  statusLabel: string;
}

export interface ProjectPeriodClientPaymentCandidate {
  receiptId: string;
  receiptDate: IsoDate;
  voucherNumber: string;
  mode: string;
  reference: string;
  amountPaise: number;
  allocatedPaise: number;
  reservedPaise: number;
  availablePaise: number;
  projectId: string | null;
  inPeriod: boolean;
}

export interface ProjectPeriodInvoiceSummary {
  id: string;
  invoiceNumber: string;
  periodBillNo?: number;
  invoiceDate: IsoDate;
  billingPeriodFrom: IsoDate | null;
  billingPeriodTo: IsoDate | null;
  status: InvoiceStatus;
  profitMode: 'none' | 'per_entry' | 'total';
  totalProfitType: ProjectPeriodTotalProfitType;
  effectiveProfitRateBp: number;
  markupPaise: number;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  amountNotBilledPaise: number;
  advanceAdjustedPaise: number;
  openingBalancePaise: number;
  totalAmountWithOpeningPaise: number;
  closingBalancePaise: number;
  netBalancePaise: number;
  editLockStatus?: PeriodEditLockStatus;
}

export interface ProjectPeriodPreviewResponse {
  projectId: string;
  projectName: string;
  projectLocation?: string | null;
  clientId: string | null;
  clientName: string | null;
  periodFrom: IsoDate;
  periodTo: IsoDate;
  includePrior: boolean;
  nextBillNo?: number;
  defaultProfitRateBp: number;
  openingBalancePaise: number;
  previousInvoiceNumber: string | null;
  currentClosingBalancePaise: number;
  items: ProjectPeriodCandidateItem[];
  clientPayments: ProjectPeriodClientPaymentCandidate[];
  existingPeriodInvoices: ProjectPeriodInvoiceSummary[];
  unbilledAttendance?: InvoicePeriodAttendanceLog[];
}

export interface ProjectPeriodBillLineSelection {
  sourceType: ProjectPeriodSourceType;
  sourceId: string;
  action: 'bill' | 'defer';
  profitRateBp?: number;
  deferralNote?: string;
}

export interface ProjectPeriodPaymentSelection {
  receiptId: string;
  appliedPaise: number;
}

export interface ProjectPeriodBillingInput {
  periodFrom: IsoDate;
  periodTo: IsoDate;
  includePrior?: boolean;
  profitMode: ProjectPeriodProfitMode;
  totalProfitType?: ProjectPeriodTotalProfitType;
  totalProfitRateBp?: number;
  totalProfitAmountPaise?: number;
  items: readonly ProjectPeriodBillLineSelection[];
  payments?: readonly ProjectPeriodPaymentSelection[];
  incomeLedgerId: string;
  markupLedgerId?: string | null;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  placeOfSupply?: string;
  taxRate?: number;
  narration?: string;
  siteId?: string | null;
  retentionRateBp?: number;
  retentionReleaseDate?: IsoDate | null;
}

export interface ProjectPeriodCalculatedItem {
  candidate: ProjectPeriodCandidateItem;
  action: 'bill' | 'defer';
  profitRateBp: number;
  profitPaise: number;
  billedAmountPaise: number;
  deferralNote: string;
}

export interface ProjectPeriodCalculatedPayment {
  candidate: ProjectPeriodClientPaymentCandidate;
  appliedPaise: number;
}

export interface ProjectPeriodChronologicalRow {
  key: string;
  slNo: number | null;
  date: IsoDate;
  kind: 'opening' | 'work' | 'payment' | 'credit_note' | 'profit' | 'tax';
  label: string;
  quantityLabel: string;
  categoryOrRef: string;
  debitPaise: number;
  creditPaise: number;
  runningBalancePaise: number;
}

export interface ProjectPeriodCalculation {
  billedItems: ProjectPeriodCalculatedItem[];
  deferredItems: ProjectPeriodCalculatedItem[];
  selectedPayments: ProjectPeriodCalculatedPayment[];
  openingBalancePaise: number;
  baseBilledPaise: number;
  totalProfitType: ProjectPeriodTotalProfitType;
  effectiveProfitRateBp: number;
  totalProfitPaise: number;
  amountBilledPreTaxPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  grossBillTotalPaise: number;
  totalAmountWithOpeningPaise: number;
  amountNotBilledPaise: number;
  clientPaymentsPaise: number;
  thisPeriodNetPaise: number;
  closingBalancePaise: number;
  netBalancePaise: number;
  chronologicalRows: ProjectPeriodChronologicalRow[];
}

export type ClosingBalanceKind = 'positive' | 'negative' | 'zero';

export function closingBalanceKind(paise: number): ClosingBalanceKind {
  if (paise > 0) return 'positive';
  if (paise < 0) return 'negative';
  return 'zero';
}

export function closingBalanceLabel(paise: number): string {
  if (paise > 0) return 'Payable';
  if (paise < 0) return 'Advance credit';
  return 'Settled';
}

export function computeEffectiveProfitRateBp(baseBilledPaise: number, profitPaise: number): number {
  if (baseBilledPaise <= 0 || profitPaise <= 0) return 0;
  return Math.round((profitPaise * 10_000) / baseBilledPaise);
}

/**
 * Computes the cumulative opening balance carried into the next project period bill.
 * Combines `invoice_period_payments` and `receipt_allocations` per receipt using `max`
 * so carried-forward auto-allocations created when posting a later period invoice are
 * never double-subtracted.
 */
export function computePriorPeriodOpeningBalancePaise(params: {
  billedTotalPaise: number;
  periodPaymentsByReceipt: ReadonlyMap<string, number>;
  allocationsByReceipt: ReadonlyMap<string, number>;
  creditNotesTotalPaise: number;
  nettingsTotalPaise: number;
}): number {
  const allReceiptIds = new Set([
    ...params.periodPaymentsByReceipt.keys(),
    ...params.allocationsByReceipt.keys(),
  ]);
  let settledByReceiptsPaise = 0;
  for (const receiptId of allReceiptIds) {
    settledByReceiptsPaise += Math.max(
      params.periodPaymentsByReceipt.get(receiptId) ?? 0,
      params.allocationsByReceipt.get(receiptId) ?? 0,
    );
  }
  return (
    params.billedTotalPaise -
    settledByReceiptsPaise -
    params.creditNotesTotalPaise -
    params.nettingsTotalPaise
  );
}

/**
 * Computes how much of a client receipt remains available for selection in a new period bill,
 * without double-counting carried-forward `receipt_allocations` on `project_period` invoices
 * alongside `invoice_period_payments` reservations.
 */
export function computePeriodReceiptAvailabilityPaise(params: {
  receiptAmountPaise: number;
  nonPeriodAllocatedPaise: number;
  periodAllocatedPaise: number;
  periodReservedPaise: number;
}): {
  allocatedPaise: number;
  reservedPaise: number;
  availablePaise: number;
} {
  const allocatedPaise = Math.max(0, params.nonPeriodAllocatedPaise);
  const reservedPaise = Math.max(0, params.periodReservedPaise);
  const committedPaise =
    allocatedPaise + Math.max(reservedPaise, Math.max(0, params.periodAllocatedPaise));
  const availablePaise = Math.max(0, params.receiptAmountPaise - committedPaise);
  return { allocatedPaise, reservedPaise, availablePaise };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isIsoDate = (value: unknown): value is IsoDate => {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
};

function clampProfitRateBp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return 0;
  return Math.min(value, MAX_BILLING_MARKUP_RATE_BP);
}

function clampFixedProfitPaise(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return 0;
  return Math.min(value, MAX_PROJECT_PAISE);
}

export function calculateProfitPaise(baseAmountPaise: number, profitRateBp: number): number {
  const safeBase =
    Number.isSafeInteger(baseAmountPaise) && baseAmountPaise > 0 ? baseAmountPaise : 0;
  const safeRate = clampProfitRateBp(profitRateBp);
  if (safeBase === 0 || safeRate === 0) return 0;
  return Math.round((safeBase * safeRate) / 10_000);
}

function truncateLineDesc(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 300) return trimmed;
  return `${trimmed.slice(0, 299)}…`;
}

export function formatPeriodBilledLineDescription(
  candidate: Pick<ProjectPeriodCandidateItem, 'documentNumber' | 'description'>,
  profitMode: ProjectPeriodProfitMode,
  profitRateBp: number,
  baseAmountPaise: number,
): string {
  const prefix = candidate.documentNumber
    ? `${candidate.documentNumber} — ${candidate.description}`
    : candidate.description;
  if (profitMode === 'per_entry' && profitRateBp > 0) {
    return truncateLineDesc(
      `${prefix} (Base ${formatPaise(baseAmountPaise)} + ${formatBillingMarkupRate(profitRateBp)} profit)`,
    );
  }
  return truncateLineDesc(prefix);
}

function buildInvoiceLinesForPeriod(
  billedItems: readonly ProjectPeriodCalculatedItem[],
  profitMode: ProjectPeriodProfitMode,
  totalProfitType: ProjectPeriodTotalProfitType,
  effectiveProfitRateBp: number,
  totalProfitPaise: number,
  input: Pick<ProjectPeriodBillingInput, 'incomeLedgerId' | 'markupLedgerId' | 'taxRate'>,
) {
  const taxRate = input.taxRate ?? 0;
  const markupLedgerId = input.markupLedgerId?.trim() || input.incomeLedgerId;
  const lines = billedItems.map((entry) => ({
    description: formatPeriodBilledLineDescription(
      entry.candidate,
      profitMode,
      entry.profitRateBp,
      entry.candidate.baseAmountPaise,
    ),
    ledgerId: input.incomeLedgerId,
    quantityMilli: QUANTITY_SCALE,
    ratePaise: entry.billedAmountPaise,
    taxRate,
  }));
  if (profitMode === 'total' && totalProfitPaise > 0) {
    lines.push({
      description: formatPeriodProfitLabel('total', totalProfitType, effectiveProfitRateBp),
      ledgerId: markupLedgerId,
      quantityMilli: QUANTITY_SCALE,
      ratePaise: totalProfitPaise,
      taxRate,
    });
  }
  return lines;
}

function sortChronologicalEntries(
  rows: Omit<ProjectPeriodChronologicalRow, 'runningBalancePaise' | 'slNo'>[],
  openingBalancePaise = 0,
  openingDate: IsoDate | '' = '',
): ProjectPeriodChronologicalRow[] {
  const orderWeight = (kind: ProjectPeriodChronologicalRow['kind']) =>
    kind === 'opening'
      ? -1
      : kind === 'work'
        ? 0
        : kind === 'payment' || kind === 'credit_note'
          ? 1
          : kind === 'profit'
            ? 2
            : 3;

  const sorted = [...rows].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      orderWeight(a.kind) - orderWeight(b.kind) ||
      a.key.localeCompare(b.key),
  );

  const result: ProjectPeriodChronologicalRow[] = [];
  let runningBalancePaise = openingBalancePaise;
  let seq = 1;
  if (openingDate) {
    result.push({
      key: 'opening:balance',
      slNo: seq++,
      date: openingDate,
      kind: 'opening',
      label:
        openingBalancePaise < 0
          ? 'Opening balance (Credit from previous month)'
          : openingBalancePaise > 0
            ? 'Opening balance (Carried from previous month)'
            : 'Opening balance',
      quantityLabel: '',
      categoryOrRef: 'Prev closing',
      debitPaise: openingBalancePaise > 0 ? openingBalancePaise : 0,
      creditPaise: openingBalancePaise < 0 ? -openingBalancePaise : 0,
      runningBalancePaise,
    });
  }
  for (const row of sorted) {
    runningBalancePaise += row.debitPaise - row.creditPaise;
    const isNumbered = row.kind !== 'profit' && row.kind !== 'tax';
    result.push({
      ...row,
      slNo: isNumbered ? seq++ : null,
      runningBalancePaise,
    });
  }
  return result;
}

export function calculateProjectPeriodBilling(
  candidates: readonly ProjectPeriodCandidateItem[],
  paymentCandidates: readonly ProjectPeriodClientPaymentCandidate[],
  input: Pick<
    ProjectPeriodBillingInput,
    | 'periodFrom'
    | 'periodTo'
    | 'profitMode'
    | 'totalProfitType'
    | 'totalProfitRateBp'
    | 'totalProfitAmountPaise'
    | 'items'
    | 'payments'
    | 'taxRate'
    | 'retentionRateBp'
  >,
  interState = false,
  openingBalancePaise = 0,
): ProjectPeriodCalculation {
  const candidateByKey = new Map(candidates.map((c) => [c.id, c]));
  const paymentById = new Map(paymentCandidates.map((p) => [p.receiptId, p]));

  const billedItems: ProjectPeriodCalculatedItem[] = [];
  const deferredItems: ProjectPeriodCalculatedItem[] = [];

  for (const sel of input.items) {
    const candidate = candidateByKey.get(projectPeriodCandidateKey(sel.sourceType, sel.sourceId));
    if (!candidate) continue;
    if (sel.action === 'defer') {
      deferredItems.push({
        candidate,
        action: 'defer',
        profitRateBp: 0,
        profitPaise: 0,
        billedAmountPaise: 0,
        deferralNote: (sel.deferralNote ?? '').trim(),
      });
    } else {
      const rateBp = input.profitMode === 'per_entry' ? clampProfitRateBp(sel.profitRateBp) : 0;
      const profitPaise =
        input.profitMode === 'per_entry'
          ? calculateProfitPaise(candidate.baseAmountPaise, rateBp)
          : 0;
      billedItems.push({
        candidate,
        action: 'bill',
        profitRateBp: rateBp,
        profitPaise,
        billedAmountPaise: candidate.baseAmountPaise + profitPaise,
        deferralNote: '',
      });
    }
  }

  billedItems.sort(
    (a, b) =>
      a.candidate.entryDate.localeCompare(b.candidate.entryDate) ||
      a.candidate.documentNumber.localeCompare(b.candidate.documentNumber) ||
      a.candidate.id.localeCompare(b.candidate.id),
  );
  deferredItems.sort(
    (a, b) =>
      a.candidate.entryDate.localeCompare(b.candidate.entryDate) ||
      a.candidate.documentNumber.localeCompare(b.candidate.documentNumber) ||
      a.candidate.id.localeCompare(b.candidate.id),
  );

  const selectedPayments: ProjectPeriodCalculatedPayment[] = [];
  for (const paySel of input.payments ?? []) {
    const candidate = paymentById.get(paySel.receiptId);
    if (!candidate) continue;
    const appliedPaise =
      Number.isSafeInteger(paySel.appliedPaise) && paySel.appliedPaise > 0
        ? paySel.appliedPaise
        : 0;
    if (appliedPaise <= 0) continue;
    selectedPayments.push({ candidate, appliedPaise });
  }
  selectedPayments.sort(
    (a, b) =>
      a.candidate.receiptDate.localeCompare(b.candidate.receiptDate) ||
      a.candidate.voucherNumber.localeCompare(b.candidate.voucherNumber) ||
      a.candidate.receiptId.localeCompare(b.candidate.receiptId),
  );

  const baseBilledPaise = billedItems.reduce((sum, e) => sum + e.candidate.baseAmountPaise, 0);
  const totalProfitType: ProjectPeriodTotalProfitType =
    input.profitMode === 'total' && input.totalProfitType === 'fixed' ? 'fixed' : 'percent';
  const totalProfitRateBp =
    input.profitMode === 'total' && totalProfitType === 'percent'
      ? clampProfitRateBp(input.totalProfitRateBp)
      : 0;
  // Profit is strictly calculated on this period's billed entries alone, never on previous closing / opening balance.
  const totalProfitPaise =
    input.profitMode === 'total'
      ? totalProfitType === 'fixed'
        ? clampFixedProfitPaise(input.totalProfitAmountPaise)
        : calculateProfitPaise(baseBilledPaise, totalProfitRateBp)
      : billedItems.reduce((sum, e) => sum + e.profitPaise, 0);
  const effectiveProfitRateBp =
    input.profitMode === 'total' && totalProfitType === 'percent'
      ? baseBilledPaise > 0
        ? totalProfitRateBp
        : 0
      : computeEffectiveProfitRateBp(baseBilledPaise, totalProfitPaise);

  const taxRate = (GST_RATES as readonly number[]).includes(input.taxRate ?? 0)
    ? (input.taxRate ?? 0)
    : 0;
  const lines = buildInvoiceLinesForPeriod(
    billedItems,
    input.profitMode,
    totalProfitType,
    effectiveProfitRateBp,
    totalProfitPaise,
    { incomeLedgerId: 'preview', markupLedgerId: 'preview', taxRate },
  );
  const totals = invoiceTotals(lines, interState, input.retentionRateBp ?? 0);

  const amountBilledPreTaxPaise = totals.subtotalPaise;
  const grossBillTotalPaise = totals.totalPaise;
  const amountNotBilledPaise = deferredItems.reduce(
    (sum, e) => sum + e.candidate.baseAmountPaise,
    0,
  );
  const clientPaymentsPaise = selectedPayments.reduce((sum, p) => sum + p.appliedPaise, 0);
  const safeOpeningPaise = Number.isSafeInteger(openingBalancePaise) ? openingBalancePaise : 0;
  const totalAmountWithOpeningPaise = grossBillTotalPaise + safeOpeningPaise;
  const thisPeriodNetPaise = grossBillTotalPaise - clientPaymentsPaise;
  const closingBalancePaise = totalAmountWithOpeningPaise - clientPaymentsPaise;
  const netBalancePaise = closingBalancePaise;

  const rawRows: Omit<ProjectPeriodChronologicalRow, 'runningBalancePaise' | 'slNo'>[] = [
    ...billedItems.map((entry) => ({
      key: `work:${entry.candidate.id}`,
      date: entry.candidate.entryDate,
      kind: 'work' as const,
      label:
        input.profitMode === 'per_entry' && entry.profitRateBp > 0
          ? `${entry.candidate.description} (+${formatBillingMarkupRate(entry.profitRateBp)} profit)`
          : entry.candidate.description,
      quantityLabel: entry.candidate.quantityLabel,
      categoryOrRef: entry.candidate.documentNumber || entry.candidate.categoryLabel,
      debitPaise: entry.billedAmountPaise,
      creditPaise: 0,
    })),
    ...selectedPayments.map((p) => ({
      key: `payment:${p.candidate.receiptId}`,
      date: p.candidate.receiptDate,
      kind: 'payment' as const,
      label: `Received amount (${p.candidate.mode.replaceAll('_', ' ')})`,
      quantityLabel: '',
      categoryOrRef: p.candidate.voucherNumber || p.candidate.reference || 'Receipt',
      debitPaise: 0,
      creditPaise: p.appliedPaise,
    })),
  ];

  const statementEndDate = isIsoDate(input.periodTo)
    ? input.periodTo
    : (billedItems.at(-1)?.candidate.entryDate ??
      selectedPayments.at(-1)?.candidate.receiptDate ??
      '');

  if (input.profitMode === 'total' && totalProfitPaise > 0 && statementEndDate) {
    rawRows.push({
      key: 'profit:total',
      date: statementEndDate,
      kind: 'profit',
      label: formatPeriodProfitLabel('total', totalProfitType, effectiveProfitRateBp),
      quantityLabel: '',
      categoryOrRef: totalProfitType === 'fixed' ? 'Round-off profit' : 'End-of-month profit',
      debitPaise: totalProfitPaise,
      creditPaise: 0,
    });
  }

  if (totals.taxPaise > 0 && statementEndDate) {
    rawRows.push({
      key: 'tax:total',
      date: statementEndDate,
      kind: 'tax',
      label: `GST (${taxRate}%)`,
      quantityLabel: '',
      categoryOrRef: 'Tax',
      debitPaise: totals.taxPaise,
      creditPaise: 0,
    });
  }

  const openingDate = isIsoDate(input.periodFrom)
    ? input.periodFrom
    : (billedItems[0]?.candidate.entryDate ?? selectedPayments[0]?.candidate.receiptDate ?? '');

  return {
    billedItems,
    deferredItems,
    selectedPayments,
    openingBalancePaise: safeOpeningPaise,
    baseBilledPaise,
    totalProfitType,
    effectiveProfitRateBp,
    totalProfitPaise,
    amountBilledPreTaxPaise,
    taxPaise: totals.taxPaise,
    cgstPaise: totals.cgstPaise,
    sgstPaise: totals.sgstPaise,
    igstPaise: totals.igstPaise,
    grossBillTotalPaise,
    totalAmountWithOpeningPaise,
    amountNotBilledPaise,
    clientPaymentsPaise,
    thisPeriodNetPaise,
    closingBalancePaise,
    netBalancePaise,
    chronologicalRows: sortChronologicalEntries(rawRows, safeOpeningPaise, openingDate),
  };
}

export interface PeriodStatementCreditNoteRow {
  id: string;
  noteDate: IsoDate;
  creditNoteNumber: string;
  reason: string;
  totalPaise: number;
}

export function buildStoredPeriodChronologicalRows(
  periodBilling: InvoicePeriodBillingSummary,
  totals: Pick<InvoiceTotals, 'taxPaise'>,
  creditNotes: readonly PeriodStatementCreditNoteRow[] = [],
): ProjectPeriodChronologicalRow[] {
  const totalProfitType: ProjectPeriodTotalProfitType =
    periodBilling.totalProfitType === 'fixed' ? 'fixed' : 'percent';
  const rawRows: Omit<ProjectPeriodChronologicalRow, 'runningBalancePaise' | 'slNo'>[] = [
    ...periodBilling.billedItems.map((item) => ({
      key: `work:${item.sourceType}:${item.sourceId}`,
      date: item.entryDate,
      kind: 'work' as const,
      label:
        periodBilling.profitMode === 'per_entry' && item.profitRateBp > 0
          ? `${item.description} (+${formatBillingMarkupRate(item.profitRateBp)} profit)`
          : item.description,
      quantityLabel: item.quantityLabel ?? '',
      categoryOrRef: item.documentNumber || item.categoryLabel,
      debitPaise: item.billedAmountPaise,
      creditPaise: 0,
    })),
    ...periodBilling.payments.map((payment) => ({
      key: `payment:${payment.receiptId}`,
      date: payment.receiptDate,
      kind: 'payment' as const,
      label: `Received amount (${payment.mode.replaceAll('_', ' ')})`,
      quantityLabel: '',
      categoryOrRef: payment.voucherNumber || payment.reference || 'Receipt',
      debitPaise: 0,
      creditPaise: payment.appliedPaise,
    })),
    ...creditNotes.map((cn) => ({
      key: `credit_note:${cn.id}`,
      date: cn.noteDate,
      kind: 'credit_note' as const,
      label: cn.reason ? `Credit / Return — ${cn.reason}` : 'Credit note / Return',
      quantityLabel: '',
      categoryOrRef: cn.creditNoteNumber || 'Credit note',
      debitPaise: 0,
      creditPaise: cn.totalPaise,
    })),
  ];

  if (periodBilling.profitMode === 'total' && periodBilling.profitPaise > 0) {
    rawRows.push({
      key: 'profit:total',
      date: periodBilling.periodTo,
      kind: 'profit',
      label: formatPeriodProfitLabel('total', totalProfitType, periodBilling.effectiveProfitRateBp),
      quantityLabel: '',
      categoryOrRef: totalProfitType === 'fixed' ? 'Round-off profit' : 'End-of-month profit',
      debitPaise: periodBilling.profitPaise,
      creditPaise: 0,
    });
  }

  if (totals.taxPaise > 0) {
    rawRows.push({
      key: 'tax:total',
      date: periodBilling.periodTo,
      kind: 'tax',
      label: 'GST',
      quantityLabel: '',
      categoryOrRef: 'Tax',
      debitPaise: totals.taxPaise,
      creditPaise: 0,
    });
  }

  return sortChronologicalEntries(
    rawRows,
    periodBilling.openingBalancePaise ?? 0,
    periodBilling.periodFrom,
  );
}

export function computePeriodStatementColumnTotals(
  periodBilling: InvoicePeriodBillingSummary,
  totals?: Pick<InvoiceTotals, 'taxPaise'> & { totalPaise?: number },
  creditNotes?: readonly PeriodStatementCreditNoteRow[],
): {
  totalDebitPaise: number;
  totalCreditPaise: number;
  creditNotesPaise: number;
  closingBalancePaise: number;
} {
  const openingDebit = Math.max(0, periodBilling.openingBalancePaise ?? 0);
  const openingCredit = Math.max(0, -(periodBilling.openingBalancePaise ?? 0));
  const creditNotesPaise = creditNotes
    ? creditNotes.reduce((sum, cn) => sum + cn.totalPaise, 0)
    : (periodBilling.creditNotesPaise ?? 0);
  const periodBillTotal =
    totals?.totalPaise ??
    periodBilling.amountBilledTotalPaise ??
    periodBilling.baseBilledPaise + periodBilling.profitPaise + (totals?.taxPaise ?? 0);
  const totalDebitPaise = openingDebit + periodBillTotal;
  const totalCreditPaise =
    openingCredit + (periodBilling.advanceAdjustedPaise ?? 0) + creditNotesPaise;
  const closingBalancePaise = totalDebitPaise - totalCreditPaise;
  return {
    totalDebitPaise,
    totalCreditPaise,
    creditNotesPaise,
    closingBalancePaise,
  };
}

export interface FormatPeriodStatementShareTextOptions {
  includeDeferred?: boolean;
  includeUnbilledAttendance?: boolean;
  includePayments?: boolean;
  includeCumulative?: boolean;
}

export function formatPeriodStatementShareText(
  invoice: Invoice,
  company: { code?: string; legalName: string },
  options: FormatPeriodStatementShareTextOptions = {},
): string {
  const pb = invoice.periodBilling;
  if (!pb) {
    const lines = [
      `TAX INVOICE (${invoice.invoiceNumber})`,
      `Client: ${invoice.partyName}`,
      ...(invoice.projectName ? [`Project: ${invoice.projectName}`] : []),
      ...(invoice.projectLocation ? [`Place: ${invoice.projectLocation}`] : []),
      `Consultant: ${company.legalName}`,
      `Date: ${formatIsoDate(invoice.invoiceDate)}`,
      `Due Date: ${formatIsoDate(invoice.dueDate)}`,
      `Amount: ${formatPaise(invoice.totalPaise)}`,
    ];
    return lines.join('\n');
  }

  const colTotals = computePeriodStatementColumnTotals(pb, invoice, invoice.creditNotes);
  const place = invoice.projectLocation || invoice.siteName || '';
  const lines: string[] = [
    pb.periodBillNo
      ? `ACCOUNT STATEMENT — BILL NO. ${pb.periodBillNo} (${invoice.invoiceNumber})`
      : `ACCOUNT STATEMENT (${invoice.invoiceNumber})`,
    `Client: ${invoice.partyName}`,
    ...(place ? [`Place: ${place}`] : []),
    `Consultant: ${company.legalName}`,
    ...(invoice.projectName ? [`Project: ${invoice.projectName}`] : []),
    `Date: ${formatIsoDate(invoice.invoiceDate)}`,
    `Billing Period: ${formatIsoDate(pb.periodFrom)} to ${formatIsoDate(pb.periodTo)}`,
    '',
    `Opening Balance: ${formatPaise(pb.openingBalancePaise)}`,
    `This Month Bill (Base): ${formatPaise(pb.baseBilledPaise)}`,
    `${formatCpProfitLabel(pb.profitMode, pb.totalProfitType, pb.effectiveProfitRateBp, pb.baseBilledPaise)}: ${formatPaise(pb.profitPaise)}`,
    ...(invoice.taxPaise > 0 ? [`GST: ${formatPaise(invoice.taxPaise)}`] : []),
    `This Month Total: ${formatPaise(invoice.totalPaise)}`,
    `Total Debit: ${formatPaise(colTotals.totalDebitPaise)}`,
    `Total Credit (Payments & Returns): ${formatPaise(colTotals.totalCreditPaise)}`,
    `Closing Balance / Next Month Opening (${closingBalanceLabel(colTotals.closingBalancePaise)}): ${formatPaise(colTotals.closingBalancePaise)}`,
  ];

  if (options.includeCumulative !== false && pb.cumulativeBilledPaise !== undefined) {
    lines.push(
      '',
      'Project-to-Date Totals:',
      `Total Billed to Date: ${formatPaise(pb.cumulativeBilledPaise)}`,
      `Total Received / Credits to Date: ${formatPaise(pb.cumulativeReceivedPaise ?? 0)}`,
      `Cumulative Net Balance: ${formatPaise(pb.cumulativeNetBalancePaise ?? colTotals.closingBalancePaise)}`,
    );
  }

  if (options.includeDeferred !== false && pb.deferredItems.length > 0) {
    lines.push(
      '',
      `Not Billed / Moved to Next Month: ${pb.deferredItems.length} ${pb.deferredItems.length === 1 ? 'entry' : 'entries'} (${formatPaise(pb.amountNotBilledPaise)})`,
    );
  }

  if (
    options.includeUnbilledAttendance !== false &&
    pb.unbilledAttendance &&
    pb.unbilledAttendance.length > 0
  ) {
    lines.push(
      `Unbilled Site Work Logged: ${pb.unbilledAttendance.length} ${pb.unbilledAttendance.length === 1 ? 'entry' : 'entries'}`,
    );
  }

  if (options.includePayments !== false && pb.payments.length > 0) {
    lines.push('', 'Payments Received:');
    for (const pay of pb.payments) {
      const ref = pay.voucherNumber || pay.reference || 'Receipt';
      lines.push(
        `• ${formatIsoDate(pay.receiptDate)} — ${paymentModeLabel(pay.mode as PaymentMode)} (${ref}): ${formatPaise(pay.appliedPaise)}`,
      );
    }
  }

  if (invoice.narration.trim()) {
    lines.push('', `Notes: ${invoice.narration.trim()}`);
  }

  return lines.join('\n');
}

export function buildProjectPeriodInvoiceInput(
  candidates: readonly ProjectPeriodCandidateItem[],
  paymentCandidates: readonly ProjectPeriodClientPaymentCandidate[],
  input: ProjectPeriodBillingInput,
  resolved: { clientId: string; projectId: string; siteId?: string | null },
  interState = false,
  openingBalancePaise = 0,
): { invoiceInput: InvoiceInput; calculation: ProjectPeriodCalculation } {
  const calculation = calculateProjectPeriodBilling(
    candidates,
    paymentCandidates,
    input,
    interState,
    openingBalancePaise,
  );
  const lines = buildInvoiceLinesForPeriod(
    calculation.billedItems,
    input.profitMode,
    calculation.totalProfitType,
    calculation.effectiveProfitRateBp,
    calculation.totalProfitPaise,
    input,
  );

  const invoiceInput: InvoiceInput = {
    partyId: resolved.clientId,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    projectId: resolved.projectId,
    siteId:
      resolved.siteId !== undefined
        ? resolved.siteId
        : input.siteId !== undefined
          ? input.siteId || null
          : null,
    placeOfSupply: (input.placeOfSupply ?? '').trim(),
    narration: (input.narration ?? '').trim(),
    retentionRateBp: input.retentionRateBp ?? 0,
    retentionReleaseDate: input.retentionReleaseDate ?? null,
    lines,
  };

  return { invoiceInput, calculation };
}

export function validateProjectPeriodBilling(
  candidates: readonly ProjectPeriodCandidateItem[],
  paymentCandidates: readonly ProjectPeriodClientPaymentCandidate[],
  input: ProjectPeriodBillingInput,
  resolved: { clientId: string | null; projectId: string; siteId?: string | null },
  interState = false,
  openingBalancePaise = 0,
): {
  fieldErrors: Record<string, string>;
  calculation: ProjectPeriodCalculation;
  invoiceInput: InvoiceInput | null;
} {
  const fieldErrors: Record<string, string> = {};

  if (!isIsoDate(input.periodFrom)) {
    fieldErrors.periodFrom = 'Choose a valid period start date.';
  }
  if (!isIsoDate(input.periodTo)) {
    fieldErrors.periodTo = 'Choose a valid period end date.';
  }
  if (
    isIsoDate(input.periodFrom) &&
    isIsoDate(input.periodTo) &&
    input.periodTo < input.periodFrom
  ) {
    fieldErrors.periodTo = 'Period end date cannot be before start date.';
  }

  if (!resolved.clientId) {
    fieldErrors.clientId = 'Link an active client to this project before generating a period bill.';
  }

  if (!isProjectPeriodProfitMode(input.profitMode)) {
    fieldErrors.profitMode = 'Choose whether profit is applied per entry or on the total.';
  }

  if (input.profitMode === 'total') {
    if (
      input.totalProfitType !== undefined &&
      !isProjectPeriodTotalProfitType(input.totalProfitType)
    ) {
      fieldErrors.totalProfitType = 'Choose either percentage or round-off profit.';
    } else if (input.totalProfitType === 'fixed') {
      const amt = input.totalProfitAmountPaise ?? 0;
      if (!Number.isSafeInteger(amt) || amt < 0 || amt > MAX_PROJECT_PAISE) {
        fieldErrors.totalProfitAmountPaise = 'Enter a round-off profit amount of ₹0 or more.';
      }
    } else {
      const rateBp = input.totalProfitRateBp ?? 0;
      if (!Number.isSafeInteger(rateBp) || rateBp < 0 || rateBp > MAX_BILLING_MARKUP_RATE_BP) {
        fieldErrors.totalProfitRateBp = 'Enter a profit percentage between 0% and 1,000%.';
      }
    }
  }

  const candidateByKey = new Map(candidates.map((c) => [c.id, c]));
  const seenItems = new Set<string>();
  let billedCount = 0;

  for (const sel of input.items) {
    if (!isProjectPeriodSourceType(sel.sourceType)) {
      fieldErrors.items = 'One or more selected entries have an unsupported type.';
      break;
    }
    const key = projectPeriodCandidateKey(sel.sourceType, sel.sourceId);
    if (seenItems.has(key)) {
      fieldErrors.items = 'Remove duplicate entries from the period bill.';
      break;
    }
    seenItems.add(key);

    if (!candidateByKey.has(key)) {
      fieldErrors.items = 'One or more selected entries are no longer available for billing.';
      break;
    }
    if (sel.action !== 'bill' && sel.action !== 'defer') {
      fieldErrors.items = 'Each entry must either be billed this period or moved to next period.';
      break;
    }
    if (sel.action === 'bill') {
      billedCount += 1;
      if (input.profitMode === 'per_entry' && sel.profitRateBp !== undefined) {
        if (
          !Number.isSafeInteger(sel.profitRateBp) ||
          sel.profitRateBp < 0 ||
          sel.profitRateBp > MAX_BILLING_MARKUP_RATE_BP
        ) {
          fieldErrors.items = 'Each entry profit percentage must be between 0% and 1,000%.';
          break;
        }
      }
    }
  }

  if (!fieldErrors.items && billedCount === 0) {
    fieldErrors.items = 'Select at least one entry to bill in this period.';
  }

  const paymentById = new Map(paymentCandidates.map((p) => [p.receiptId, p]));
  const seenPayments = new Set<string>();
  for (const paySel of input.payments ?? []) {
    if (seenPayments.has(paySel.receiptId)) {
      fieldErrors.payments = 'Remove duplicate client payments.';
      break;
    }
    seenPayments.add(paySel.receiptId);
    const candidate = paymentById.get(paySel.receiptId);
    if (!candidate) {
      fieldErrors.payments = 'One or more selected client payments are no longer available.';
      break;
    }
    if (!Number.isSafeInteger(paySel.appliedPaise) || paySel.appliedPaise <= 0) {
      fieldErrors.payments = 'Applied payment amount must be greater than zero.';
      break;
    }
    if (paySel.appliedPaise > candidate.availablePaise) {
      fieldErrors.payments = `Applied amount for receipt ${candidate.voucherNumber || candidate.reference} exceeds available unallocated balance (${formatPaise(candidate.availablePaise)}).`;
      break;
    }
  }

  if (!input.incomeLedgerId?.trim()) {
    fieldErrors.incomeLedgerId = 'Choose an income ledger.';
  }
  const taxRate = input.taxRate ?? 0;
  if (!(GST_RATES as readonly number[]).includes(taxRate)) {
    fieldErrors.taxRate = 'Choose a valid GST rate.';
  }

  const { invoiceInput, calculation } = buildProjectPeriodInvoiceInput(
    candidates,
    paymentCandidates,
    input,
    {
      clientId: resolved.clientId ?? '',
      projectId: resolved.projectId,
      siteId: resolved.siteId,
    },
    interState,
    openingBalancePaise,
  );

  if (invoiceInput.lines.length > 200 && !fieldErrors.items) {
    fieldErrors.items = 'Bill at most 199 entries per period invoice.';
  }

  if (invoiceInput.lines.length > 0 && resolved.clientId) {
    const invoiceErrors = validateInvoice(invoiceInput);
    for (const [field, message] of Object.entries(invoiceErrors)) {
      if (field.startsWith('lines.')) {
        if (field.endsWith('.ledgerId') && !fieldErrors.incomeLedgerId) {
          fieldErrors.incomeLedgerId = message;
        } else if (field.endsWith('.taxRate') && !fieldErrors.taxRate) {
          fieldErrors.taxRate = message;
        } else if (!fieldErrors.items) {
          fieldErrors.items = message;
        }
      } else if (!fieldErrors[field]) {
        fieldErrors[field] = message;
      }
    }
  }

  return {
    fieldErrors,
    calculation,
    invoiceInput: Object.keys(fieldErrors).length === 0 ? invoiceInput : null,
  };
}
