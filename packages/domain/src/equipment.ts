import { QUANTITY_SCALE } from './bill';
import type { IsoDate } from './financial-year';
import type { ProjectSite } from './project';

/**
 * Equipment hire (F5.07, Req 9.6).
 *
 * Cost rule:
 * - A hire records equipment, site, rate basis (per day / per hour), rate and duration.
 *   Amount = duration × rate (duration in milli-units: 10 days = 10_000).
 * - The hire amount is posted to the project as `equipment` cost (source `equipment_hire`)
 *   against the hire's site. No journal voucher is created by the hire itself.
 * - When an equipment hire has an eligible supplier selected, saving it automatically creates
 *   and posts a linked supplier bill (`billId`) with `billableStatus: 'non_billable'` on its bill
 *   line so the supplier payable posts to the Party Ledger / Payables without double-counting
 *   project costs (excluded via `equipmentHireBillIds`) or client billable costs (tracked on the
 *   equipment hire itself).
 */

export type EquipmentRateBasis = 'day' | 'hour';

export const EQUIPMENT_RATE_BASIS_LABELS: Record<EquipmentRateBasis, string> = {
  day: 'Per day',
  hour: 'Per hour',
};

export const EQUIPMENT_DURATION_UNITS: Record<EquipmentRateBasis, string> = {
  day: 'days',
  hour: 'hours',
};

export interface EquipmentHire {
  id: string;
  projectId: string;
  siteId: string;
  siteCode: string;
  siteName: string;
  equipment: string;
  supplierId: string | null;
  supplierName: string | null;
  billId: string | null;
  billNumber?: string | null;
  startDate: IsoDate;
  endDate: IsoDate | null;
  rateBasis: EquipmentRateBasis;
  ratePaise: number;
  /** Thousandths of a day/hour. */
  durationMilli: number;
  /** Optional opening meter reading in thousandths (e.g. 100.0 hrs = 100_000). */
  startReadingMilli?: number | null;
  /** Optional closing meter reading in thousandths (e.g. 101.6 hrs = 101_600). */
  endReadingMilli?: number | null;
  amountPaise: number;
  reference: string;
  notes: string;
  /** Whether this equipment hire cost is billable to the client (F5.14). */
  isBillable?: boolean;
  billedInvoiceId?: string | null;
  billedInvoiceNumber?: string | null;
  createdAt: string;
}

export interface EquipmentHireInput {
  siteId: string;
  equipment: string;
  supplierId?: string | null;
  billId?: string | null;
  startDate: string;
  endDate?: string | null;
  rateBasis: string;
  ratePaise: number;
  durationMilli: number;
  startReadingMilli?: number | null;
  endReadingMilli?: number | null;
  reference?: string;
  notes?: string;
  isBillable?: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));
const MAX_PAISE = 10_000_000_000_000;

export const isEquipmentRateBasis = (value: unknown): value is EquipmentRateBasis =>
  value === 'day' || value === 'hour';

export function equipmentHireAmountPaise(durationMilli: number, ratePaise: number): number {
  return Math.round((durationMilli * ratePaise) / QUANTITY_SCALE);
}

/**
 * Returns duration in milli-units from valid start/end meter readings (`end - start`),
 * or null when readings are omitted or invalid.
 */
export function equipmentReadingDurationMilli(
  startReadingMilli: number | null | undefined,
  endReadingMilli: number | null | undefined,
): number | null {
  if (
    startReadingMilli === null ||
    startReadingMilli === undefined ||
    endReadingMilli === null ||
    endReadingMilli === undefined
  ) {
    return null;
  }
  if (!Number.isInteger(startReadingMilli) || !Number.isInteger(endReadingMilli)) {
    return null;
  }
  if (startReadingMilli < 0 || endReadingMilli <= startReadingMilli) {
    return null;
  }
  return endReadingMilli - startReadingMilli;
}

/** Inclusive day count between two ISO dates (1 Jan → 10 Jan = 10 days), or null if invalid. */
export function hireDaysBetween(startDate: string, endDate: string): number | null {
  if (!isDate(startDate) || !isDate(endDate)) return null;
  const diff = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000);
  return diff < 0 ? null : diff + 1;
}

export function validateEquipmentHire(
  input: EquipmentHireInput,
  sites: readonly Pick<ProjectSite, 'id' | 'status'>[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.equipment.trim()) errors.equipment = 'Enter the equipment hired.';
  else if (input.equipment.length > 120) errors.equipment = 'Use at most 120 characters.';
  const site = sites.find((s) => s.id === input.siteId);
  if (!site) errors.siteId = 'Choose a site of this project.';
  else if (site.status === 'closed') errors.siteId = 'This site is closed.';
  if (!isDate(input.startDate)) errors.startDate = 'Enter the hire start date.';
  if (input.endDate) {
    if (!isDate(input.endDate)) errors.endDate = 'Enter a valid end date.';
    else if (isDate(input.startDate) && input.endDate < input.startDate) {
      errors.endDate = 'End date cannot be before the start date.';
    }
  }
  if (!isEquipmentRateBasis(input.rateBasis)) errors.rateBasis = 'Choose per day or per hour.';
  if (!Number.isInteger(input.ratePaise) || input.ratePaise <= 0 || input.ratePaise > MAX_PAISE) {
    errors.ratePaise = 'Enter a rate greater than zero.';
  }
  const hasStartReading =
    input.startReadingMilli !== null && input.startReadingMilli !== undefined;
  const hasEndReading = input.endReadingMilli !== null && input.endReadingMilli !== undefined;
  if (hasStartReading || hasEndReading) {
    if (!hasStartReading) {
      errors.startReadingMilli = 'Enter the start reading.';
    } else if (!Number.isInteger(input.startReadingMilli) || input.startReadingMilli! < 0) {
      errors.startReadingMilli = 'Start reading must be zero or greater.';
    }
    if (!hasEndReading) {
      errors.endReadingMilli = 'Enter the end reading.';
    } else if (!Number.isInteger(input.endReadingMilli) || input.endReadingMilli! < 0) {
      errors.endReadingMilli = 'End reading must be zero or greater.';
    }
    if (
      !errors.startReadingMilli &&
      !errors.endReadingMilli &&
      input.endReadingMilli! <= input.startReadingMilli!
    ) {
      errors.endReadingMilli = 'End reading must be greater than start reading.';
    }
  }
  if (
    !Number.isInteger(input.durationMilli) ||
    input.durationMilli <= 0 ||
    input.durationMilli > 1_000_000_000
  ) {
    errors.durationMilli = 'Enter a duration greater than zero.';
  } else if (
    !errors.ratePaise &&
    equipmentHireAmountPaise(input.durationMilli, input.ratePaise) > MAX_PAISE
  ) {
    errors.durationMilli = 'The hire amount is too large.';
  }
  return errors;
}

export function equipmentHireBillIds(hires: readonly Pick<EquipmentHire, 'billId'>[]): Set<string> {
  const ids = new Set<string>();
  for (const h of hires) if (h.billId) ids.add(h.billId);
  return ids;
}
