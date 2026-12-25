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
  /** GRN / challan number for receipts. */
  reference: string;
  /** Activity the material was issued for. */
  activity: string;
  notes: string;
  /** Whether a material issue is billable to the client (F5.14). Always false for receipts. */
  isBillable?: boolean;
  billedInvoiceId?: string | null;
  billedInvoiceNumber?: string | null;
  createdAt: string;
}

export interface MaterialReceiptInput {
  siteId: string;
  materialId: string;
  movementDate: string;
  quantityMilli: number;
  ratePaise: number;
  supplierId?: string | null;
  billId?: string | null;
  reference: string;
  notes?: string;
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
  if (!Number.isSafeInteger(input.quantityMilli) || input.quantityMilli <= 0) {
    errors.quantityMilli = 'Enter the quantity received.';
  }
  if (!Number.isSafeInteger(input.ratePaise) || input.ratePaise <= 0) {
    errors.ratePaise = 'Enter the rate per unit.';
  } else if (receiptValuePaise(input.quantityMilli || 0, input.ratePaise) > MAX_PAISE) {
    errors.ratePaise = 'The receipt value is too large.';
  }
  if (!String(input.reference ?? '').trim()) errors.reference = 'Enter the GRN or challan number.';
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
