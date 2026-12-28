import { QUANTITY_SCALE } from './bill';
import type { IsoDate } from './financial-year';
import type { ProjectSite } from './project';

/**
 * Material tracking (F5.06, Req 9.5).
 *
 * Valuation & cost rule:
 * - A goods receipt (GRN) puts material into **site stock** at its receipt value (qty × rate).
 *   It is NOT a project cost.
 * - A site issue moves stock to the project at the site's **weighted average** rate; the issue
 *   value is the project's `material` cost (source `material_issue`).
 * - When a goods receipt (GRN) has an active eligible supplier selected, saving it automatically
 *   creates and posts a linked supplier bill (`billId`) with `billableStatus: 'non_billable'` on
 *   its bill line so the supplier payable posts to the Party Ledger / Payables without double-
 *   counting project costs (excluded via `stockBillIds`) or client billable costs (tracked on
 *   material issues).
 */

export interface Material {
  id: string;
  code: string;
  name: string;
  /** Unit of measure, e.g. "bag", "MT", "cum". */
  unit: string;
  defaultTaxCodeId?: string | null;
  defaultTaxCodeCode?: string | null;
  defaultTaxCodeName?: string | null;
  active: boolean;
}

export interface MaterialInput {
  code: string;
  name: string;
  unit: string;
  defaultTaxCodeId?: string | null;
}

export type MaterialMovementKind = 'receipt' | 'issue';

export const MATERIAL_MOVEMENT_KIND_LABELS: Record<MaterialMovementKind, string> = {
  receipt: 'Receipt (GRN)',
  issue: 'Issue to project',
};

export interface MaterialMovement {
  id: string;
  projectId: string;
  siteId: string;
  siteCode: string;
  siteName: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  kind: MaterialMovementKind;
  movementDate: IsoDate;
  /** Thousandths of the material's unit. */
  quantityMilli: number;
  ratePaise: number;
  valuePaise: number;
  supplierId: string | null;
  supplierName: string | null;
  billId: string | null;
  billNumber?: string | null;
  paidFromLedgerId?: string | null;
  paidFromLedgerName?: string | null;
  pettyCashFundId?: string | null;
  pettyCashFundName?: string | null;
  pettyCashEntryId?: string | null;
  voucherId?: string | null;
  voucherNumber?: string | null;
  /** Optional GRN / challan number for receipts. */
  reference: string;
  /** Activity the material was issued for. */
  activity: string;
  notes: string;
  /** Whether a material movement (issue or direct receipt) is billable to the client. */
  isBillable?: boolean;
  billedInvoiceId?: string | null;
  billedInvoiceNumber?: string | null;
  createdAt: string;
}

export interface MaterialReceiptInput {
  siteId: string;
  materialId: string;
  movementDate: string;
  /** Optional quantity (thousandths of unit); 0 or omitted for lump-sum purchases. */
  quantityMilli?: number | null;
  /** Optional legacy rate per unit (paise); used when `valuePaise` is omitted. */
  ratePaise?: number | null;
  /** Total amount in paise; required unless positive `quantityMilli` and `ratePaise` are given. */
  valuePaise?: number | null;
  supplierId?: string | null;
  paidFromLedgerId?: string | null;
  pettyCashFundId?: string | null;
  billId?: string | null;
  reference?: string;
  notes?: string;
  isBillable?: boolean;
}

export interface MaterialIssueInput {
  siteId: string;
  materialId: string;
  movementDate: string;
  quantityMilli: number;
  activity: string;
  notes?: string;
  isBillable?: boolean;
}

export interface SiteStockRow {
  id: string;
  siteId: string;
  siteCode: string;
  siteName: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  receivedMilli: number;
  issuedMilli: number;
  quantityMilli: number;
  valuePaise: number;
  /** Weighted average rate per unit of the remaining stock. */
  averageRatePaise: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));
const MAX_PAISE = 10_000_000_000_000;

export const materialLabel = (m: Pick<Material, 'code' | 'name'>) => `${m.code} · ${m.name}`;

export function receiptValuePaise(quantityMilli: number, ratePaise: number): number {
  return Math.round((quantityMilli * ratePaise) / QUANTITY_SCALE);
}

/**
 * Resolves normalized `{ quantityMilli, ratePaise, valuePaise }` for a material receipt.
 * Supports both manual lump-sum `valuePaise` (with optional `quantityMilli`) and legacy
 * `quantityMilli × ratePaise`.
 */
export function resolveMaterialReceiptAmounts(
  input: Pick<MaterialReceiptInput, 'quantityMilli' | 'ratePaise' | 'valuePaise'>,
): { quantityMilli: number; ratePaise: number; valuePaise: number } {
  const hasQty = input.quantityMilli !== undefined && input.quantityMilli !== null;
  const quantityMilli = hasQty
    ? input.quantityMilli === 0
      ? 0
      : Number(input.quantityMilli)
    : 0;
  if (input.valuePaise !== undefined && input.valuePaise !== null) {
    const valuePaise = Number(input.valuePaise);
    const ratePaise =
      Number.isSafeInteger(valuePaise) &&
      valuePaise > 0 &&
      Number.isSafeInteger(quantityMilli) &&
      quantityMilli > 0
        ? Math.round((valuePaise * QUANTITY_SCALE) / quantityMilli)
        : 0;
    return { quantityMilli, ratePaise, valuePaise };
  }
  if (
    Number.isSafeInteger(quantityMilli) &&
    quantityMilli > 0 &&
    input.ratePaise !== undefined &&
    input.ratePaise !== null &&
    Number.isSafeInteger(Number(input.ratePaise)) &&
    Number(input.ratePaise) > 0
  ) {
    const ratePaise = Number(input.ratePaise);
    return { quantityMilli, ratePaise, valuePaise: receiptValuePaise(quantityMilli, ratePaise) };
  }
  return {
    quantityMilli,
    ratePaise: input.ratePaise != null ? Number(input.ratePaise) : Number.NaN,
    valuePaise: Number.NaN,
  };
}

/**
 * Direct / billable receipts bypass unissued Site Stock and count directly as project material
 * cost (and can be billed straight onto a Client Bill without a separate Issue step).
 */
export function isDirectMaterialReceipt(
  m: Pick<MaterialMovement, 'kind' | 'quantityMilli' | 'isBillable'>,
): boolean {
  return m.kind === 'receipt' && (m.quantityMilli <= 0 || Boolean(m.isBillable));
}

/**
 * Returns every material movement that counts directly toward project material cost.
 * - Legacy `issue` rows always count.
 * - `receipt` rows count immediately unless a legacy `issue` row exists for the same
 *   `(siteId, materialId)` (in which case only lump-sum or billable receipts count directly,
 *   preventing double-counting of historical stock-then-issue entries).
 */
export function collectProjectMaterialCostMovements<
  T extends Pick<
    MaterialMovement,
    'kind' | 'projectId' | 'siteId' | 'materialId' | 'quantityMilli' | 'isBillable' | 'valuePaise'
  >,
>(movements: readonly T[], projectId?: string): T[] {
  const scoped = projectId ? movements.filter((m) => m.projectId === projectId) : movements;
  const legacyIssuedKeys = new Set<string>();
  for (const m of scoped) {
    if (m.kind === 'issue') legacyIssuedKeys.add(`${m.siteId}:${m.materialId}`);
  }
  return scoped.filter(
    (m) =>
      m.kind === 'issue' ||
      (m.kind === 'receipt' &&
        (!legacyIssuedKeys.has(`${m.siteId}:${m.materialId}`) || isDirectMaterialReceipt(m))),
  );
}

export function normalizeMaterialInput(input: MaterialInput): MaterialInput {
  return {
    code: String(input.code ?? '')
      .trim()
      .toUpperCase(),
    name: String(input.name ?? '').trim(),
    unit: String(input.unit ?? '').trim(),
    ...(input.defaultTaxCodeId !== undefined
      ? {
          defaultTaxCodeId:
            typeof input.defaultTaxCodeId === 'string' && input.defaultTaxCodeId.trim()
              ? input.defaultTaxCodeId.trim()
              : null,
        }
      : {}),
  };
}

export function validateMaterial(
  input: MaterialInput,
  existing: readonly Pick<Material, 'id' | 'code'>[] = [],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.code) errors.code = 'Enter a material code.';
  else if (input.code.length > 20) errors.code = 'Use at most 20 characters.';
  else if (existing.some((m) => m.code.toUpperCase() === input.code.toUpperCase())) {
    errors.code = 'Another material already uses this code.';
  }
  if (!input.name) errors.name = 'Enter the material name.';
  if (!input.unit) errors.unit = 'Enter the unit, for example bag or MT.';
  return errors;
}

function sortKey(m: Pick<MaterialMovement, 'movementDate' | 'createdAt' | 'id'>) {
  return `${m.movementDate}|${m.createdAt}|${m.id}`;
}

/** Newest first. */
export function sortMaterialMovements<T extends MaterialMovement>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

/**
 * Site stock per (site, material) using a running weighted average: receipts add qty & value,
 * issues remove qty at their recorded value.
 */
export function computeSiteStock(movements: readonly MaterialMovement[]): SiteStockRow[] {
  const rows = new Map<string, SiteStockRow>();
  const ordered = [...movements].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  for (const m of ordered) {
    if (isDirectMaterialReceipt(m)) continue;
    const key = `${m.siteId}:${m.materialId}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        id: key,
        siteId: m.siteId,
        siteCode: m.siteCode,
        siteName: m.siteName,
        materialId: m.materialId,
        materialCode: m.materialCode,
        materialName: m.materialName,
        unit: m.unit,
        receivedMilli: 0,
        issuedMilli: 0,
        quantityMilli: 0,
        valuePaise: 0,
        averageRatePaise: 0,
      };
      rows.set(key, row);
    }
    if (m.kind === 'receipt') {
      row.receivedMilli += m.quantityMilli;
      row.quantityMilli += m.quantityMilli;
      row.valuePaise += m.valuePaise;
    } else {
      row.issuedMilli += m.quantityMilli;
      row.quantityMilli -= m.quantityMilli;
      row.valuePaise -= m.valuePaise;
    }
    if (row.quantityMilli <= 0) row.valuePaise = 0;
    row.averageRatePaise =
      row.quantityMilli > 0 ? Math.round((row.valuePaise * QUANTITY_SCALE) / row.quantityMilli) : 0;
  }
  return [...rows.values()].sort(
    (a, b) => a.siteCode.localeCompare(b.siteCode) || a.materialCode.localeCompare(b.materialCode),
  );
}

/**
 * Value of issuing `quantityMilli` from a stock position at weighted average; issuing the whole
 * remaining quantity takes the whole remaining value so no rounding residue is left behind.
 */
export function issueValuePaise(
  stock: Pick<SiteStockRow, 'quantityMilli' | 'valuePaise'>,
  quantityMilli: number,
): number {
  if (stock.quantityMilli <= 0) return 0;
  if (quantityMilli >= stock.quantityMilli) return stock.valuePaise;
  return Math.round((stock.valuePaise * quantityMilli) / stock.quantityMilli);
}

export function validateMaterialReceipt(
  input: MaterialReceiptInput,
  sites: readonly Pick<ProjectSite, 'id' | 'status'>[],
  materials: readonly Pick<Material, 'id' | 'active'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.movementDate)) errors.movementDate = 'Enter the receipt date.';
  const site = sites.find((s) => s.id === input.siteId);
  if (!site) errors.siteId = 'Choose the site.';
  else if (site.status === 'closed') errors.siteId = 'This site is closed.';
  const material = materials.find((m) => m.id === input.materialId);
  if (!material) errors.materialId = 'Choose the material.';
  else if (!material.active) errors.materialId = 'This material is inactive.';

  const amounts = resolveMaterialReceiptAmounts(input);
  if (
    input.quantityMilli !== undefined &&
    input.quantityMilli !== null &&
    input.quantityMilli !== 0 &&
    (!Number.isSafeInteger(amounts.quantityMilli) || amounts.quantityMilli < 0)
  ) {
    errors.quantityMilli = 'Enter a valid quantity.';
  }

  const hasExplicitAmount = input.valuePaise !== undefined && input.valuePaise !== null;
  if (!Number.isSafeInteger(amounts.valuePaise) || amounts.valuePaise <= 0) {
    if (hasExplicitAmount || !amounts.quantityMilli) {
      errors.valuePaise = 'Enter the amount.';
    } else {
      errors.ratePaise = 'Enter the rate per unit.';
    }
  } else if (amounts.valuePaise > MAX_PAISE) {
    if (hasExplicitAmount) errors.valuePaise = 'The amount is too large.';
    else errors.ratePaise = 'The receipt value is too large.';
  }

  const hasSupplierSource = Boolean(input.supplierId || input.billId);
  const hasCashBankSource = Boolean(input.paidFromLedgerId || input.pettyCashFundId);
  if (hasSupplierSource && hasCashBankSource) {
    errors.supplierId = 'Choose either a supplier or a cash/bank account, not both.';
  }
  return errors;
}

export function validateMaterialIssue(
  input: MaterialIssueInput,
  sites: readonly Pick<ProjectSite, 'id' | 'status'>[],
  stock: readonly SiteStockRow[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.movementDate)) errors.movementDate = 'Enter the issue date.';
  const site = sites.find((s) => s.id === input.siteId);
  if (!site) errors.siteId = 'Choose the site.';
  else if (site.status === 'closed') errors.siteId = 'This site is closed.';
  if (!input.materialId) errors.materialId = 'Choose the material.';
  if (!String(input.activity ?? '').trim()) errors.activity = 'Enter the activity.';
  if (!Number.isSafeInteger(input.quantityMilli) || input.quantityMilli <= 0) {
    errors.quantityMilli = 'Enter the quantity issued.';
  } else if (!errors.siteId && !errors.materialId) {
    const row = stock.find((r) => r.siteId === input.siteId && r.materialId === input.materialId);
    const available = row?.quantityMilli ?? 0;
    if (input.quantityMilli > available) {
      const unit = row ? ` ${row.unit}` : '';
      errors.quantityMilli = `Only ${formatMilli(available)}${unit} in stock at this site.`;
    }
  }
  return errors;
}

function formatMilli(quantityMilli: number): string {
  const whole = Math.trunc(quantityMilli / QUANTITY_SCALE);
  const fraction = String(Math.abs(quantityMilli % QUANTITY_SCALE))
    .padStart(3, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** Bill ids funded into site stock through a GRN; excluded from project cost tracking. */
export function stockBillIds(movements: readonly Pick<MaterialMovement, 'billId'>[]): Set<string> {
  const ids = new Set<string>();
  for (const m of movements) if (m.billId) ids.add(m.billId);
  return ids;
}

/** Payment voucher ids created by direct material purchases; excluded from standalone vouchers. */
export function materialMovementVoucherIds(
  movements: readonly Pick<MaterialMovement, 'voucherId'>[],
): Set<string> {
  const ids = new Set<string>();
  for (const m of movements) if (m.voucherId) ids.add(m.voucherId);
  return ids;
}

/** Petty cash entry ids created by direct material purchases; excluded from petty cash cost rows. */
export function materialMovementPettyCashEntryIds(
  movements: readonly Pick<MaterialMovement, 'pettyCashEntryId'>[],
): Set<string> {
  const ids = new Set<string>();
  for (const m of movements) if (m.pettyCashEntryId) ids.add(m.pettyCashEntryId);
  return ids;
}
