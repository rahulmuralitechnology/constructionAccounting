import { QUANTITY_SCALE } from './bill';
import type { IsoDate } from './financial-year';
import type { ProjectSite } from './project';

/**
 * Material tracking (F5.06, Req 9.5).
 *
 * No stock is kept: material received at site is used there in full.
 * - A receipt (GRN, qty × rate) is stored with a paired `issue` of the same quantity and value,
 *   which is the project's `material` cost (source `material_issue`).
 * - A supplier bill linked to a receipt is excluded from project cost tracking to avoid counting
 *   the same material twice. Unlinked bills keep their normal cost treatment.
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
  /** On an issue: the receipt it was created with; null for older standalone issues. */
  receiptId?: string | null;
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
  /** Whether the client is billed for this material (stored on the paired issue). */
  isBillable?: boolean;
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

/** Bill ids linked to a material receipt; excluded from project cost tracking. */
export function stockBillIds(movements: readonly Pick<MaterialMovement, 'billId'>[]): Set<string> {
  const ids = new Set<string>();
  for (const m of movements) if (m.billId) ids.add(m.billId);
  return ids;
}
