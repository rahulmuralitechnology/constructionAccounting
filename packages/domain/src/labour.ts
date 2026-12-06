import type { IsoDate } from './financial-year';
import type { Party } from './party';
import type { ProjectSite } from './project';

/** Party types that can supply labour recorded in attendance. */
export const LABOUR_PARTY_TYPES = ['labour_contractor', 'subcontractor', 'employee'] as const;

export const isLabourParty = (party: Pick<Party, 'type'>): boolean =>
  (LABOUR_PARTY_TYPES as readonly string[]).includes(party.type);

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
  /** Total labour hours, in hundredths of an hour. */
  hoursCenti: number;
  notes: string;
  /** Wage per worker per day, in paise (0 when not recorded). */
  ratePaise?: number;
  /** Workers who did overtime, OT hours each (hundredths) and the OT rate per hour (paise). */
  otWorkers?: number;
  otHoursCenti?: number;
  otRatePaise?: number;
  /** Wages + OT for the entry, in paise. */
  amountPaise?: number;
  createdAt: string;
  /** Pending until a project approver approves it; only approved attendance can be billed. */
  status?: LabourAttendanceStatus;
  /** Whether this site activity is billable to the client (F5.14). */
  isBillable?: boolean;
  approvedAt?: string | null;
  /** The labour contractor bill this attendance was billed on; locked once set. */
  billedBillId?: string | null;
}

export type LabourAttendanceStatus = 'pending' | 'approved';

export const LABOUR_ATTENDANCE_STATUS_LABELS: Record<LabourAttendanceStatus, string> = {
  pending: 'Pending approval',
  approved: 'Approved',
};

export const attendanceStatus = (
  record: Pick<LabourAttendance, 'status'>,
): LabourAttendanceStatus => record.status ?? 'pending';

/** Man-days an entry contributes to a labour bill: one per worker present. */
export const attendanceManDays = (record: Pick<LabourAttendance, 'workers'>): number =>
  record.workers;

/** Approved attendance for the contractor that has not been billed yet. */
export function billableAttendance(
  records: readonly LabourAttendance[],
  contractorId: string,
): LabourAttendance[] {
  return records.filter(
    (r) => r.contractorId === contractorId && attendanceStatus(r) === 'approved' && !r.billedBillId,
  );
}

/** Why an entry cannot be approved, or null. */
export function attendanceApprovalError(
  record: Pick<LabourAttendance, 'status' | 'billedBillId'>,
): string | null {
  if (record.billedBillId) return 'This attendance is already billed.';
  if (attendanceStatus(record) === 'approved') return 'This attendance is already approved.';
  return null;
}

export interface LabourBillLine {
  description: string;
  siteId: string;
  /** Man-days, in thousandths (bill quantity scale). */
  quantityMilli: number;
  ratePaise: number;
  amountPaise: number;
}

/**
 * Groups attendance into bill lines by site and activity: quantity is the man-days, priced at the
 * agreed rate per man-day. Amounts are integer paise.
 */
export function buildLabourBillLines(
  records: readonly LabourAttendance[],
  ratePaise: number,
): LabourBillLine[] {
  const map = new Map<string, LabourBillLine & { days: number }>();
  const sorted = [...records].sort(
    (a, b) => a.workDate.localeCompare(b.workDate) || a.id.localeCompare(b.id),
  );
  for (const r of sorted) {
    const key = `${r.siteId}|${r.activity.toLowerCase()}`;
    const row = map.get(key) ?? {
      description: '',
      siteId: r.siteId,
      quantityMilli: 0,
      ratePaise,
      amountPaise: 0,
      days: 0,
    };
    row.days += attendanceManDays(r);
    row.description = `${r.activity} · ${r.siteCode} · labour man-days`;
    map.set(key, row);
  }
  return [...map.values()].map(({ days, ...line }) => ({
    ...line,
    quantityMilli: days * 1000,
    amountPaise: days * ratePaise,
  }));
}

export interface LabourBillRequest {
  contractorId: string;
  attendanceIds: string[];
  ratePaise: number;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
}

/** Validates a request to bill attendance against what is still billable for the contractor. */
export function validateLabourBillRequest(
  request: LabourBillRequest,
  records: readonly LabourAttendance[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!request.contractorId) errors.contractorId = 'Choose the contractor.';
  if (!Number.isSafeInteger(request.ratePaise) || request.ratePaise <= 0) {
    errors.ratePaise = 'Enter the agreed rate per man-day.';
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
    errors.attendanceIds = 'Select approved attendance to bill.';
  } else {
    const billable = new Set(billableAttendance(records, request.contractorId).map((r) => r.id));
    if (request.attendanceIds.some((id) => !billable.has(id))) {
      errors.attendanceIds =
        'Some selected attendance is not approved, already billed or for another contractor.';
    }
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
  notes?: string;
  isBillable?: boolean;
  ratePaise?: number;
  otWorkers?: number;
  otHoursCenti?: number;
  otRatePaise?: number;
}

export interface LabourWages {
  wagesPaise: number;
  otPaise: number;
  totalPaise: number;
}

/**
 * Wages for one attendance entry: workers × daily rate, plus OT workers × OT hours × OT rate per
 * hour. E.g. 2 masons at ₹1,200 + 1 person × 2 hrs OT at ₹300/hr = ₹2,400 + ₹600 = ₹3,000.
 */
export function labourWages(
  input: Pick<
    LabourAttendanceInput,
    'workers' | 'ratePaise' | 'otWorkers' | 'otHoursCenti' | 'otRatePaise'
  >,
): LabourWages {
  const wagesPaise = (input.workers || 0) * (input.ratePaise || 0);
  const otPaise = Math.round(
    ((input.otWorkers || 0) * (input.otHoursCenti || 0) * (input.otRatePaise || 0)) / 100,
  );
  return { wagesPaise, otPaise, totalPaise: wagesPaise + otPaise };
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
    hoursCenti: Number(input.hoursCenti),
    notes: (input.notes ?? '').trim(),
    isBillable: Boolean(input.isBillable),
    ratePaise: Number(input.ratePaise ?? 0),
    otWorkers: Number(input.otWorkers ?? 0),
    otHoursCenti: Number(input.otHoursCenti ?? 0),
    otRatePaise: Number(input.otRatePaise ?? 0),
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
  else if (!party || !isLabourParty(party)) {
    errors.contractorId = 'Choose a labour contractor or subcontractor.';
  } else if (!party.active) errors.contractorId = 'This contractor is inactive.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.workDate)) errors.workDate = 'Enter the work date.';
  if (!n.activity) errors.activity = 'Enter the activity.';
  else if (n.activity.length > 120) errors.activity = 'Use at most 120 characters.';
  if (!Number.isInteger(n.workers) || n.workers < 1 || n.workers > 10_000) {
    errors.workers = 'Enter a whole number of workers (at least 1).';
  }
  if (!Number.isInteger(n.hoursCenti) || n.hoursCenti <= 0 || n.hoursCenti > 24 * 100 * 10_000) {
    errors.hoursCenti = 'Enter the hours worked.';
  }
  if ((n.notes ?? '').length > 500) errors.notes = 'Use at most 500 characters.';
  const money = (v: number | undefined) => Number.isSafeInteger(v) && (v ?? 0) >= 0;
  if (!money(n.ratePaise)) errors.ratePaise = 'Enter a valid rate.';
  if (!Number.isInteger(n.otWorkers) || (n.otWorkers ?? 0) < 0) {
    errors.otWorkers = 'Enter a whole number of OT workers.';
  } else if ((n.otWorkers ?? 0) > n.workers) {
    errors.otWorkers = 'OT workers cannot be more than the workers present.';
  }
  if (
    !Number.isInteger(n.otHoursCenti) ||
    (n.otHoursCenti ?? 0) < 0 ||
    (n.otHoursCenti ?? 0) > 2400
  ) {
    errors.otHoursCenti = 'Enter the OT hours (up to 24).';
  }
  if (!money(n.otRatePaise)) errors.otRatePaise = 'Enter a valid OT rate.';
  if ((n.otWorkers ?? 0) > 0 && !errors.otHoursCenti && !(n.otHoursCenti ?? 0)) {
    errors.otHoursCenti = 'Enter the OT hours.';
  }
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
      label: `${r.contractorCode} · ${r.contractorName}`,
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
    notes: n.notes ?? '',
    ratePaise: n.ratePaise ?? 0,
    otWorkers: n.otWorkers ?? 0,
    otHoursCenti: n.otHoursCenti ?? 0,
    otRatePaise: n.otRatePaise ?? 0,
    amountPaise: labourWages(n).totalPaise,
    createdAt,
    status: 'pending',
    isBillable: Boolean(n.isBillable),
    approvedAt: null,
    billedBillId: null,
  };
}
