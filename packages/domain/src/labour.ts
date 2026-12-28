import type { Bill } from './bill';
import type { IsoDate } from './financial-year';
import type { Party } from './party';
import type { ProjectDetail, ProjectSite } from './project';

/** Party types that can supply labour recorded in attendance. */
export const LABOUR_PARTY_TYPES = ['labour_contractor', 'subcontractor'] as const;

export const isLabourParty = (party: Pick<Party, 'type'>): boolean =>
  (LABOUR_PARTY_TYPES as readonly string[]).includes(party.type);

/** Party types selectable during daily attendance registration (labour, contractors, suppliers, vendors). */
export const ATTENDANCE_PARTY_TYPES = [
  'labour_contractor',
  'subcontractor',
  'supplier',
  'other',
] as const;

export const isAttendanceParty = (party: Pick<Party, 'type'>): boolean =>
  (ATTENDANCE_PARTY_TYPES as readonly string[]).includes(party.type);

/** One day's attendance for a contractor's gang at a site on an activity. */
export interface LabourAttendance {
  id: string;
  projectId: string;
  siteId: string;
  siteCode: string;
  siteName: string;
  contractorId: string;
  contractorCode: string;
  contractorName: string;
  workDate: IsoDate;
  activity: string;
  /** Head count present that day (worker-days). */
  workers: number;
  /** Total overtime (OT) hours, in hundredths of an hour. */
  hoursCenti: number;
  /** OT rate per hour in integer paise. */
  otRatePaise?: number;
  notes: string;
  createdAt: string;
  /** Whether this site activity is billable to the client (F5.14). */
  isBillable?: boolean;
  /** The labour contractor bill this attendance was billed on; locked once set. */
  billedBillId?: string | null;
  /** Specific bill line on `billedBillId` created from this attendance entry. */
  billedBillLineId?: string | null;
  /** Specific bill line on `billedBillId` created for OT hours from this attendance entry. */
  billedOtBillLineId?: string | null;
}

/** Man-days an entry contributes to a labour bill: one per worker present. */
export const attendanceManDays = (record: Pick<LabourAttendance, 'workers'>): number =>
  record.workers;

/** Unbilled attendance for the contractor. */
export function billableAttendance(
  records: readonly LabourAttendance[],
  contractorId: string,
): LabourAttendance[] {
  return records.filter((r) => r.contractorId === contractorId && !r.billedBillId);
}

export interface LabourBillLine {
  description: string;
  siteId: string;
  /** Man-days (or OT hours for OT lines), in thousandths (bill quantity scale). */
  quantityMilli: number;
  ratePaise: number;
  amountPaise: number;
  /** Whether the underlying attendance rows are billable to the project client. */
  isBillable?: boolean;
  /** Whether this bill line represents overtime hours rather than regular man-days. */
  isOt?: boolean;
  /** Attendance record ids grouped into this bill line. */
  attendanceIds?: string[];
}

/** Computes OT amount in integer paise from hundredths of an hour and paise per hour. */
export function attendanceOtAmountPaise(hoursCenti: number, otRatePaise: number): number {
  if (
    !Number.isFinite(hoursCenti) ||
    !Number.isFinite(otRatePaise) ||
    hoursCenti <= 0 ||
    otRatePaise <= 0
  ) {
    return 0;
  }
  return Math.round((hoursCenti * otRatePaise) / 100);
}

/** Computes total bill amount (base man-days/fixed + OT hours × OT rate) for one attendance entry. */
export function attendanceEntryBillTotalPaise(entry: {
  workers: number;
  hoursCenti: number;
  pricingMode?: AttendanceBillPricingMode;
  ratePaise: number;
  otRatePaise?: number;
}): number {
  const basePaise =
    Number.isFinite(entry.ratePaise) && entry.ratePaise > 0
      ? entry.pricingMode === 'fixed'
        ? entry.ratePaise
        : Math.max(0, entry.workers) * entry.ratePaise
      : 0;
  const otPaise = attendanceOtAmountPaise(entry.hoursCenti, entry.otRatePaise ?? 0);
  return basePaise + otPaise;
}

/**
 * Groups attendance into bill lines by site, activity, and billability: quantity is the
 * man-days, priced at the agreed rate per man-day. When `otRatePaise > 0`, also emits an OT line
 * per group with positive OT hours. Amounts are integer paise.
 */
export function buildLabourBillLines(
  records: readonly LabourAttendance[],
  ratePaise: number,
  otRatePaise = 0,
): LabourBillLine[] {
  const map = new Map<
    string,
    LabourBillLine & {
      days: number;
      hoursCenti: number;
      activity: string;
      siteCode: string;
      isBillable: boolean;
      attendanceIds: string[];
    }
  >();
  const sorted = [...records].sort(
    (a, b) => a.workDate.localeCompare(b.workDate) || a.id.localeCompare(b.id),
  );
  for (const r of sorted) {
    const billable = Boolean(r.isBillable);
    const key = `${r.siteId}|${r.activity.toLowerCase()}|${billable ? '1' : '0'}`;
    const row = map.get(key) ?? {
      description: '',
      siteId: r.siteId,
      quantityMilli: 0,
      ratePaise,
      amountPaise: 0,
      days: 0,
      hoursCenti: 0,
      activity: r.activity,
      siteCode: r.siteCode,
      isBillable: billable,
      attendanceIds: [],
    };
    row.days += attendanceManDays(r);
    row.hoursCenti += Math.max(0, r.hoursCenti);
    row.description = `${r.activity} · ${r.siteCode} · labour man-days`;
    row.attendanceIds.push(r.id);
    map.set(key, row);
  }
  const lines: LabourBillLine[] = [];
  for (const { days, hoursCenti, activity, siteCode, ...line } of map.values()) {
    lines.push({
      ...line,
      quantityMilli: days * 1000,
      amountPaise: days * ratePaise,
      isOt: false,
    });
    if (Number.isSafeInteger(otRatePaise) && otRatePaise > 0 && hoursCenti > 0) {
      const otAmountPaise = attendanceOtAmountPaise(hoursCenti, otRatePaise);
      if (otAmountPaise > 0) {
        lines.push({
          description: `${activity} · ${siteCode} · OT hours`,
          siteId: line.siteId,
          quantityMilli: hoursCenti * 10,
          ratePaise: otRatePaise,
          amountPaise: otAmountPaise,
          isBillable: line.isBillable,
          isOt: true,
          attendanceIds: line.attendanceIds,
        });
      }
    }
  }
  return lines;
}

export interface LabourBillRequest {
  contractorId: string;
  attendanceIds: string[];
  ratePaise: number;
  otRatePaise?: number;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  ledgerId?: string;
  autoPost?: boolean;
}

/** Validates a request to bill attendance against what is still unbilled for the contractor. */
export function validateLabourBillRequest(
  request: LabourBillRequest,
  records: readonly LabourAttendance[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!request.contractorId) errors.contractorId = 'Choose the contractor.';
  if (!Number.isSafeInteger(request.ratePaise) || request.ratePaise <= 0) {
    errors.ratePaise = 'Enter the agreed rate per man-day.';
  }
  if (
    request.otRatePaise !== undefined &&
    (!Number.isSafeInteger(request.otRatePaise) || request.otRatePaise < 0)
  ) {
    errors.otRatePaise = 'Enter a valid OT rate per hour (0 or more).';
  }
  if (!request.supplierInvoiceNumber.trim()) {
    errors.supplierInvoiceNumber = "Enter the contractor's bill number.";
  }
  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!isDate(request.invoiceDate)) errors.invoiceDate = 'Enter the bill date.';
  if (!isDate(request.dueDate)) errors.dueDate = 'Enter the due date.';
  else if (isDate(request.invoiceDate) && request.dueDate < request.invoiceDate) {
    errors.dueDate = 'The due date cannot be before the bill date.';
  }
  if (request.attendanceIds.length === 0) {
    errors.attendanceIds = 'Select unbilled attendance to bill.';
  } else {
    const billable = new Set(billableAttendance(records, request.contractorId).map((r) => r.id));
    if (request.attendanceIds.some((id) => !billable.has(id))) {
      errors.attendanceIds =
        'Some selected attendance is already billed or for another contractor.';
    }
  }
  return errors;
}

export type AttendanceBillPricingMode = 'per_day' | 'fixed';

export interface AttendanceWithBillEntry extends LabourAttendanceInput {
  pricingMode?: AttendanceBillPricingMode;
  ratePaise: number;
  otRatePaise?: number;
  supplierInvoiceNumber?: string;
  ledgerId?: string;
}

export interface AttendanceWithBillsRequest {
  entries: AttendanceWithBillEntry[];
  supplierInvoiceNumber?: string;
  invoiceDate: string;
  dueDate: string;
  autoPost?: boolean;
}

export interface AttendanceWithBillsResponse {
  project: ProjectDetail;
  bills: Bill[];
}

/** Builds a bill line from an attendance entry using either per-man-day rate or a fixed lump-sum amount. */
export function buildAttendanceBillLine(entry: {
  activity: string;
  siteCode: string;
  siteId: string;
  workers: number;
  pricingMode?: AttendanceBillPricingMode;
  ratePaise: number;
  isBillable?: boolean;
}): LabourBillLine {
  if (entry.pricingMode === 'fixed') {
    return {
      description: `${entry.activity} · ${entry.siteCode} · ${entry.workers} workers`,
      siteId: entry.siteId,
      quantityMilli: 1000,
      ratePaise: entry.ratePaise,
      amountPaise: entry.ratePaise,
      isBillable: Boolean(entry.isBillable),
    };
  }
  return {
    description: `${entry.activity} · ${entry.siteCode} · labour man-days`,
    siteId: entry.siteId,
    quantityMilli: entry.workers * 1000,
    ratePaise: entry.ratePaise,
    amountPaise: entry.workers * entry.ratePaise,
    isBillable: Boolean(entry.isBillable),
  };
}

/** Builds an OT bill line from an attendance entry when both OT hours and OT rate per hour are positive. */
export function buildAttendanceOtBillLine(entry: {
  activity: string;
  siteCode: string;
  siteId: string;
  hoursCenti: number;
  otRatePaise?: number;
  isBillable?: boolean;
}): LabourBillLine | null {
  const otRatePaise = entry.otRatePaise ?? 0;
  if (
    !Number.isFinite(entry.hoursCenti) ||
    !Number.isSafeInteger(otRatePaise) ||
    entry.hoursCenti <= 0 ||
    otRatePaise <= 0
  ) {
    return null;
  }
  const amountPaise = attendanceOtAmountPaise(entry.hoursCenti, otRatePaise);
  if (amountPaise <= 0) return null;
  return {
    description: `${entry.activity} · ${entry.siteCode} · OT hours`,
    siteId: entry.siteId,
    quantityMilli: entry.hoursCenti * 10,
    ratePaise: otRatePaise,
    amountPaise,
    isBillable: Boolean(entry.isBillable),
    isOt: true,
  };
}

/** Validates bill-level fields for recording attendance and immediately creating bills. */
export function validateAttendanceWithBillsRequest(
  request: AttendanceWithBillsRequest,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!isDate(request.invoiceDate)) errors.invoiceDate = 'Enter the bill date.';
  if (!isDate(request.dueDate)) errors.dueDate = 'Enter the due date.';
  else if (isDate(request.invoiceDate) && request.dueDate < request.invoiceDate) {
    errors.dueDate = 'The due date cannot be before the bill date.';
  }
  if (!Array.isArray(request.entries) || request.entries.length === 0) {
    errors.entries = 'Add at least one attendance entry.';
  } else {
    request.entries.forEach((entry, index) => {
      if (!Number.isSafeInteger(entry.ratePaise) || entry.ratePaise <= 0) {
        errors[`entries.${index}.ratePaise`] = 'Enter a rate or amount greater than 0.';
      }
      if (
        entry.otRatePaise !== undefined &&
        (!Number.isSafeInteger(entry.otRatePaise) || entry.otRatePaise < 0)
      ) {
        errors[`entries.${index}.otRatePaise`] = 'Enter an OT rate per hour of 0 or more.';
      }
    });
  }
  return errors;
}

export interface LabourAttendanceInput {
  siteId: string;
  contractorId: string;
  workDate: string;
  activity: string;
  workers: number;
  hoursCenti: number;
  otRatePaise?: number;
  notes?: string;
  isBillable?: boolean;
}

export interface LabourAttendanceTotal {
  id: string;
  label: string;
  entries: number;
  workerDays: number;
  hoursCenti: number;
}

export interface LabourAttendanceSummary {
  byContractor: LabourAttendanceTotal[];
  bySite: LabourAttendanceTotal[];
  total: { entries: number; workerDays: number; hoursCenti: number };
}

export function normalizeLabourAttendanceInput(
  input: LabourAttendanceInput,
): LabourAttendanceInput {
  return {
    siteId: (input.siteId ?? '').trim(),
    contractorId: (input.contractorId ?? '').trim(),
    workDate: (input.workDate ?? '').trim(),
    activity: (input.activity ?? '').trim(),
    workers: Number(input.workers),
    hoursCenti:
      input.hoursCenti === undefined || input.hoursCenti === null ? 0 : Number(input.hoursCenti),
    otRatePaise:
      input.otRatePaise === undefined || input.otRatePaise === null ? 0 : Number(input.otRatePaise),
    notes: (input.notes ?? '').trim(),
    isBillable: Boolean(input.isBillable),
  };
}

/** Validates attendance against the project's sites and the company's labour parties. */
export function validateLabourAttendance(
  input: LabourAttendanceInput,
  sites: readonly Pick<ProjectSite, 'id' | 'status'>[],
  parties: readonly Pick<Party, 'id' | 'type' | 'active'>[],
): Record<string, string> {
  const n = normalizeLabourAttendanceInput(input);
  const errors: Record<string, string> = {};
  const site = sites.find((item) => item.id === n.siteId);
  if (!n.siteId) errors.siteId = 'Choose the site.';
  else if (!site) errors.siteId = 'Choose a site of this project.';
  else if (site.status === 'closed') errors.siteId = 'This site is closed.';
  const party = parties.find((item) => item.id === n.contractorId);
  if (!n.contractorId) errors.contractorId = 'Choose the contractor.';
  else if (!party || !isAttendanceParty(party)) {
    errors.contractorId = 'Choose a labour contractor, subcontractor, supplier or vendor.';
  } else if (!party.active) errors.contractorId = 'This contractor is inactive.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.workDate)) errors.workDate = 'Enter the work date.';
  if (!n.activity) errors.activity = 'Enter the activity.';
  else if (n.activity.length > 120) errors.activity = 'Use at most 120 characters.';
  if (!Number.isInteger(n.workers) || n.workers < 1 || n.workers > 10_000) {
    errors.workers = 'Enter a whole number of workers (at least 1).';
  }
  if (!Number.isInteger(n.hoursCenti) || n.hoursCenti < 0 || n.hoursCenti > 24 * 100 * 10_000) {
    errors.hoursCenti = 'Enter total OT hours (0 or more).';
  }
  const otRate = n.otRatePaise ?? 0;
  if (!Number.isSafeInteger(otRate) || otRate < 0) {
    errors.otRatePaise = 'Enter OT rate per hour (0 or more).';
  }
  if ((n.notes ?? '').length > 500) errors.notes = 'Use at most 500 characters.';
  return errors;
}

/** Formats hundredths of an hour, e.g. 4250 → "42.5". */
export function formatHoursCenti(hoursCenti: number): string {
  const value = hoursCenti / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, '');
}

/** Parses an hours string ("8", "7.5") into hundredths, or NaN. */
export function parseHoursCenti(text: string): number {
  const trimmed = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}

export function sortLabourAttendance(records: readonly LabourAttendance[]): LabourAttendance[] {
  return [...records].sort(
    (a, b) =>
      b.workDate.localeCompare(a.workDate) ||
      b.createdAt.localeCompare(a.createdAt) ||
      b.id.localeCompare(a.id),
  );
}

export function summarizeLabourAttendance(
  records: readonly LabourAttendance[],
): LabourAttendanceSummary {
  const group = (key: (r: LabourAttendance) => { id: string; label: string }) => {
    const map = new Map<string, LabourAttendanceTotal>();
    for (const record of records) {
      const { id, label } = key(record);
      const row = map.get(id) ?? { id, label, entries: 0, workerDays: 0, hoursCenti: 0 };
      row.entries += 1;
      row.workerDays += record.workers;
      row.hoursCenti += record.hoursCenti;
      map.set(id, row);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  };
  return {
    byContractor: group((r) => ({
      id: r.contractorId,
      label: r.contractorName,
    })),
    bySite: group((r) => ({ id: r.siteId, label: `${r.siteCode} · ${r.siteName}` })),
    total: {
      entries: records.length,
      workerDays: records.reduce((sum, r) => sum + r.workers, 0),
      hoursCenti: records.reduce((sum, r) => sum + r.hoursCenti, 0),
    },
  };
}

/** Builds the stored record from validated input (used by both the server and offline desktop). */
export function buildLabourAttendance(
  id: string,
  projectId: string,
  input: LabourAttendanceInput,
  site: Pick<ProjectSite, 'id' | 'code' | 'name'>,
  party: Pick<Party, 'id' | 'code' | 'name'>,
  createdAt: string,
): LabourAttendance {
  const n = normalizeLabourAttendanceInput(input);
  return {
    id,
    projectId,
    siteId: site.id,
    siteCode: site.code,
    siteName: site.name,
    contractorId: party.id,
    contractorCode: party.code,
    contractorName: party.name,
    workDate: n.workDate as IsoDate,
    activity: n.activity,
    workers: n.workers,
    hoursCenti: n.hoursCenti,
    otRatePaise: n.otRatePaise ?? 0,
    notes: n.notes ?? '',
    createdAt,
    isBillable: Boolean(n.isBillable),
    billedBillId: null,
    billedBillLineId: null,
    billedOtBillLineId: null,
  };
}
