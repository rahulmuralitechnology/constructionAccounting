import { GST_RATES, lineTax, QUANTITY_SCALE } from './bill';
import { lastDayOfMonth, type IsoDate } from './financial-year';
import {
  invoiceTotals,
  validateInvoice,
  type InvoiceInput,
  type InvoiceLineInput,
} from './invoice';
import { MAX_PROJECT_PAISE, type ProjectSite, type ProjectStatus } from './project';

/**
 * F5.12 Agreed-rate billing (Req 7.4, Ex 9).
 *
 * Projects maintain contract rate schedules (item/activity, unit, rate in paise, optional default
 * income ledger and GST rate). Work entries record quantities, days or hours against a schedule;
 * once approved (and marked billable), they can be selected into an `agreed_rate` client invoice
 * where pre-tax amount = quantityMilli × ratePaise / 1000, rounded to integer paise, with GST
 * calculated separately.
 */

export const AGREED_RATE_UNIT_SUGGESTIONS = [
  'Units',
  'Days',
  'Hours',
  'Sq.m',
  'Cu.m',
  'Rmt',
  'MT',
] as const;

export const WORK_ENTRY_STATUSES = ['draft', 'approved'] as const;
export type WorkEntryStatus = (typeof WORK_ENTRY_STATUSES)[number];

export const WORK_ENTRY_STATUS_LABELS: Record<WorkEntryStatus, string> = {
  draft: 'Draft',
  approved: 'Approved',
};

export interface ProjectRateSchedule {
  id: string;
  companyId: string;
  projectId: string;
  itemName: string;
  unit: string;
  ratePaise: number;
  ledgerId: string | null;
  ledgerName: string | null;
  taxRate: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRateScheduleInput {
  itemName: string;
  unit: string;
  ratePaise: number;
  ledgerId?: string | null;
  taxRate?: number;
  active?: boolean;
}

export interface ProjectWorkEntry {
  id: string;
  companyId: string;
  projectId: string;
  siteId: string | null;
  siteCode: string | null;
  siteName: string | null;
  rateScheduleId: string;
  itemName: string;
  unit: string;
  ratePaise: number;
  defaultLedgerId: string | null;
  defaultTaxRate: number;
  workDate: IsoDate;
  description: string;
  /** Thousandths of the schedule's unit (40 units = 40_000). */
  quantityMilli: number;
  /** Pre-tax amount in integer paise: round(quantityMilli × ratePaise / 1000). */
  amountPaise: number;
  status: WorkEntryStatus;
  isBillable: boolean;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectWorkEntryInput {
  rateScheduleId: string;
  siteId?: string | null;
  workDate: IsoDate;
  description?: string;
  quantityMilli: number;
  isBillable?: boolean;
}

export interface AgreedRateBillingInput {
  workEntryIds: readonly string[];
  partyId?: string | null;
  incomeLedgerId?: string | null;
  taxRate?: number | null;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  placeOfSupply?: string;
  narration?: string;
  siteId?: string | null;
  retentionRateBp?: number;
  retentionReleaseDate?: IsoDate | null;
}

export interface AgreedRateBillingPreviewLine {
  workEntryId: string;
  rateScheduleId: string;
  itemName: string;
  unit: string;
  workDate: IsoDate;
  siteId: string | null;
  siteCode: string | null;
  description: string;
  quantityMilli: number;
  ratePaise: number;
  amountPaise: number;
  ledgerId: string;
  taxRate: number;
  taxPaise: number;
}

export interface AgreedRateBillingPreview {
  entryCount: number;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  retentionPaise: number;
  lines: AgreedRateBillingPreviewLine[];
}

function isValidCalendarIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  return day <= lastDayOfMonth(year, month);
}

/** Pre-tax amount for agreed-rate work: quantity (in thousandths) × rate / 1000, rounded to paise. */
export function agreedRateAmountPaise(quantityMilli: number, ratePaise: number): number {
  if (!Number.isFinite(quantityMilli) || !Number.isFinite(ratePaise)) return 0;
  return Math.round((quantityMilli * ratePaise) / QUANTITY_SCALE);
}

/** True only when a work entry is approved, billable, unbilled, and has positive quantity & rate. */
export function isWorkEntryEligibleForBilling(
  entry: Pick<ProjectWorkEntry, 'status' | 'isBillable' | 'billedInvoiceId' | 'quantityMilli' | 'ratePaise'>,
): boolean {
  return (
    entry.status === 'approved' &&
    entry.isBillable === true &&
    !entry.billedInvoiceId &&
    entry.quantityMilli > 0 &&
    entry.ratePaise > 0
  );
}

export function normalizeRateScheduleInput(
  input: ProjectRateScheduleInput,
): Required<ProjectRateScheduleInput> {
  return {
    itemName: (input.itemName ?? '').trim(),
    unit: (input.unit ?? '').trim(),
    ratePaise: Number(input.ratePaise),
    ledgerId: typeof input.ledgerId === 'string' && input.ledgerId.trim() ? input.ledgerId.trim() : null,
    taxRate: input.taxRate ?? 18,
    active: input.active ?? true,
  };
}

export function validateRateSchedule(input: ProjectRateScheduleInput): Record<string, string> {
  const n = normalizeRateScheduleInput(input);
  const errors: Record<string, string> = {};
  if (!n.itemName) errors.itemName = 'Enter the schedule item or activity name.';
  else if (n.itemName.length > 120) errors.itemName = 'Use at most 120 characters.';
  if (!n.unit) errors.unit = 'Enter the billing unit (e.g. Units, Days, Hours).';
  else if (n.unit.length > 40) errors.unit = 'Use at most 40 characters.';
  if (!Number.isSafeInteger(n.ratePaise) || n.ratePaise <= 0 || n.ratePaise > MAX_PROJECT_PAISE) {
    errors.ratePaise = 'Enter an agreed rate greater than zero.';
  }
  if (!(GST_RATES as readonly number[]).includes(n.taxRate)) {
    errors.taxRate = 'Choose a valid GST rate.';
  }
  return errors;
}

export function normalizeWorkEntryInput(
  input: ProjectWorkEntryInput,
): Required<ProjectWorkEntryInput> {
  return {
    rateScheduleId: (input.rateScheduleId ?? '').trim(),
    siteId: typeof input.siteId === 'string' && input.siteId.trim() ? input.siteId.trim() : null,
    workDate: (input.workDate ?? '').trim(),
    description: (input.description ?? '').trim(),
    quantityMilli: Number(input.quantityMilli),
    isBillable: input.isBillable ?? true,
  };
}

export function validateWorkEntry(
  input: ProjectWorkEntryInput,
  schedules: readonly Pick<ProjectRateSchedule, 'id' | 'active' | 'ratePaise'>[],
  sites: readonly Pick<ProjectSite, 'id' | 'status'>[],
  options?: { projectStatus?: ProjectStatus },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (options?.projectStatus === 'closed') {
    errors.form = 'Closed projects cannot accept new work entries.';
    return errors;
  }

  const n = normalizeWorkEntryInput(input);
  const schedule = schedules.find((s) => s.id === n.rateScheduleId);
  if (!n.rateScheduleId) {
    errors.rateScheduleId = 'Choose a rate schedule item.';
  } else if (!schedule) {
    errors.rateScheduleId = 'Choose a rate schedule belonging to this project.';
  } else if (!schedule.active) {
    errors.rateScheduleId = 'Choose an active rate schedule.';
  }

  if (n.siteId) {
    const site = sites.find((s) => s.id === n.siteId);
    if (!site) errors.siteId = 'Choose a site belonging to this project.';
    else if (site.status === 'closed') errors.siteId = 'This site is closed.';
  }

  if (!isValidCalendarIsoDate(n.workDate)) {
    errors.workDate = 'Enter a valid work date.';
  }

  if (n.description.length > 300) {
    errors.description = 'Use at most 300 characters.';
  }

  if (
    !Number.isSafeInteger(n.quantityMilli) ||
    n.quantityMilli <= 0 ||
    n.quantityMilli > 1_000_000_000_000
  ) {
    errors.quantityMilli = 'Enter a quantity greater than zero.';
  } else if (
    schedule &&
    agreedRateAmountPaise(n.quantityMilli, schedule.ratePaise) > MAX_PROJECT_PAISE
  ) {
    errors.quantityMilli = 'The work entry amount is too large.';
  }

  return errors;
}

export function workEntryApprovalError(
  entry: Pick<ProjectWorkEntry, 'status' | 'billedInvoiceId'>,
): string | null {
  if (entry.billedInvoiceId) return 'This work entry is already billed.';
  if (entry.status === 'approved') return 'This work entry is already approved.';
  return null;
}

export function formatAgreedRateLineDescription(
  entry: Pick<ProjectWorkEntry, 'itemName' | 'unit' | 'description' | 'siteCode'>,
): string {
  const base = `${entry.itemName} (${entry.unit})${entry.siteCode ? ` · ${entry.siteCode}` : ''}`;
  const full = entry.description.trim() ? `${base} — ${entry.description.trim()}` : base;
  if (full.length <= 300) return full;
  return `${full.slice(0, 299)}…`;
}

export function sortWorkEntries(entries: readonly ProjectWorkEntry[]): ProjectWorkEntry[] {
  return [...entries].sort(
    (a, b) =>
      b.workDate.localeCompare(a.workDate) ||
      b.createdAt.localeCompare(a.createdAt) ||
      b.id.localeCompare(a.id),
  );
}

export function sortRateSchedules(schedules: readonly ProjectRateSchedule[]): ProjectRateSchedule[] {
  return [...schedules].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.itemName.localeCompare(b.itemName),
  );
}

export interface AgreedRateSelectionValidation {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  selectedEntries: ProjectWorkEntry[];
  singleSiteId: string | null;
}

export function validateAgreedRateSelection(
  workEntryIds: readonly string[],
  entriesById: ReadonlyMap<string, ProjectWorkEntry>,
): AgreedRateSelectionValidation {
  const fieldErrors: Record<string, string> = {};
  let conflictMessage: string | null = null;

  if (workEntryIds.length === 0) {
    fieldErrors.workEntryIds = 'Select at least one approved work entry to invoice.';
    return { fieldErrors, conflictMessage, selectedEntries: [], singleSiteId: null };
  }

  if (workEntryIds.length > 200) {
    fieldErrors.workEntryIds = 'Bill at most 200 work entries per invoice.';
    return { fieldErrors, conflictMessage, selectedEntries: [], singleSiteId: null };
  }

  const seen = new Set<string>();
  const selectedEntries: ProjectWorkEntry[] = [];
  for (const id of workEntryIds) {
    if (seen.has(id)) {
      fieldErrors.workEntryIds = 'Remove duplicate work entries from the selection.';
      return { fieldErrors, conflictMessage, selectedEntries: [], singleSiteId: null };
    }
    seen.add(id);
    const entry = entriesById.get(id);
    if (!entry) {
      fieldErrors.workEntryIds = 'One or more selected work entries could not be found.';
      return { fieldErrors, conflictMessage, selectedEntries: [], singleSiteId: null };
    }
    selectedEntries.push(entry);
  }

  for (const entry of selectedEntries) {
    if (entry.billedInvoiceId) {
      conflictMessage = `${entry.itemName} has already been billed on ${entry.billedInvoiceNumber ?? 'a client invoice'} and cannot be billed again.`;
      fieldErrors.workEntryIds = conflictMessage;
      break;
    }
    if (entry.status !== 'approved') {
      conflictMessage = `${entry.itemName} is in draft and must be approved before billing.`;
      fieldErrors.workEntryIds = conflictMessage;
      break;
    }
    if (!entry.isBillable) {
      fieldErrors.workEntryIds = `${entry.itemName} is marked non-billable and cannot be included on a client invoice.`;
      break;
    }
    if (entry.quantityMilli <= 0 || entry.ratePaise <= 0) {
      fieldErrors.workEntryIds = `${entry.itemName} must have positive quantity and rate.`;
      break;
    }
  }

  const siteIds = [
    ...new Set(selectedEntries.map((entry) => entry.siteId).filter((id): id is string => Boolean(id))),
  ];
  const singleSiteId =
    siteIds.length === 1 && selectedEntries.every((entry) => entry.siteId === siteIds[0])
      ? siteIds[0]!
      : null;

  return { fieldErrors, conflictMessage, selectedEntries, singleSiteId };
}

export function buildAgreedRateBillingPreview(
  entries: readonly ProjectWorkEntry[],
  options: {
    incomeLedgerId?: string | null;
    taxRate?: number | null;
    interState?: boolean;
    retentionRateBp?: number;
  } = {},
): AgreedRateBillingPreview {
  const ordered = [...entries].sort(
    (a, b) =>
      a.workDate.localeCompare(b.workDate) ||
      a.itemName.localeCompare(b.itemName) ||
      a.id.localeCompare(b.id),
  );
  const overrideLedgerId = options.incomeLedgerId?.trim() || '';
  const overrideTaxRate =
    options.taxRate !== undefined && options.taxRate !== null ? options.taxRate : null;

  const lines: AgreedRateBillingPreviewLine[] = ordered.map((entry) => {
    const amountPaise = agreedRateAmountPaise(entry.quantityMilli, entry.ratePaise);
    const ledgerId = overrideLedgerId || entry.defaultLedgerId || '';
    const taxRate = overrideTaxRate ?? entry.defaultTaxRate;
    const taxPaise = lineTax(amountPaise, (GST_RATES as readonly number[]).includes(taxRate) ? taxRate : 0);
    return {
      workEntryId: entry.id,
      rateScheduleId: entry.rateScheduleId,
      itemName: entry.itemName,
      unit: entry.unit,
      workDate: entry.workDate,
      siteId: entry.siteId,
      siteCode: entry.siteCode,
      description: formatAgreedRateLineDescription(entry),
      quantityMilli: entry.quantityMilli,
      ratePaise: entry.ratePaise,
      amountPaise,
      ledgerId,
      taxRate,
      taxPaise,
    };
  });

  const totals = invoiceTotals(
    lines.map((line) => ({
      quantityMilli: line.quantityMilli,
      ratePaise: line.ratePaise,
      taxRate: (GST_RATES as readonly number[]).includes(line.taxRate) ? line.taxRate : 0,
    })),
    Boolean(options.interState),
    options.retentionRateBp ?? 0,
  );

  return {
    entryCount: lines.length,
    subtotalPaise: totals.subtotalPaise,
    taxPaise: totals.taxPaise,
    cgstPaise: totals.cgstPaise,
    sgstPaise: totals.sgstPaise,
    igstPaise: totals.igstPaise,
    totalPaise: totals.totalPaise,
    retentionPaise: totals.retentionPaise,
    lines,
  };
}

export function validateAgreedRateBilling(
  entries: readonly ProjectWorkEntry[],
  input: AgreedRateBillingInput,
  project: { id: string; clientId: string | null },
  options?: { interState?: boolean },
): {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  preview: AgreedRateBillingPreview;
  invoiceInput: InvoiceInput | null;
} {
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  const selection = validateAgreedRateSelection(input.workEntryIds, entriesById);
  const errors: Record<string, string> = { ...selection.fieldErrors };

  const partyId = input.partyId?.trim() || project.clientId || '';
  if (!partyId) {
    errors.partyId = 'Assign a client to this project or choose a customer to bill.';
  }

  if (
    input.taxRate !== undefined &&
    input.taxRate !== null &&
    !(GST_RATES as readonly number[]).includes(input.taxRate)
  ) {
    errors.taxRate = 'Choose a valid GST rate.';
  }

  const preview = buildAgreedRateBillingPreview(selection.selectedEntries, {
    incomeLedgerId: input.incomeLedgerId,
    taxRate: input.taxRate,
    interState: options?.interState ?? false,
    retentionRateBp: input.retentionRateBp ?? 0,
  });

  const resolvedSiteId =
    input.siteId !== undefined ? input.siteId?.trim() || null : selection.singleSiteId;

  const lines: InvoiceLineInput[] = preview.lines.map((line) => ({
    description: line.description,
    ledgerId: line.ledgerId,
    quantityMilli: line.quantityMilli,
    ratePaise: line.ratePaise,
    taxRate: line.taxRate,
  }));

  const invoiceInput: InvoiceInput = {
    partyId,
    invoiceDate: (input.invoiceDate ?? '').trim(),
    dueDate: (input.dueDate ?? '').trim(),
    projectId: project.id,
    siteId: resolvedSiteId,
    placeOfSupply: (input.placeOfSupply ?? '').trim(),
    narration: (input.narration ?? '').trim(),
    retentionRateBp: input.retentionRateBp ?? 0,
    retentionReleaseDate: input.retentionReleaseDate ?? null,
    lines,
  };

  if (lines.length > 0) {
    if (lines.some((line) => !line.ledgerId) && !errors.incomeLedgerId) {
      errors.incomeLedgerId = 'Choose an income ledger.';
    }
    const invoiceErrors = validateInvoice(invoiceInput);
    for (const [field, message] of Object.entries(invoiceErrors)) {
      if (field.startsWith('lines.')) {
        if (field.endsWith('.ledgerId') && !errors.incomeLedgerId) {
          errors.incomeLedgerId = message;
        } else if (field.endsWith('.taxRate') && !errors.taxRate) {
          errors.taxRate = message;
        } else if (!errors.workEntryIds) {
          errors.workEntryIds = message;
        }
      } else if (!errors[field]) {
        errors[field] = message;
      }
    }
  } else {
    const headerErrors = validateInvoice({
      ...invoiceInput,
      partyId: invoiceInput.partyId || 'placeholder',
      lines: [
        {
          description: 'placeholder',
          ledgerId: input.incomeLedgerId?.trim() || 'placeholder',
          quantityMilli: QUANTITY_SCALE,
          ratePaise: 100,
          taxRate: 0,
        },
      ],
    });
    for (const [field, message] of Object.entries(headerErrors)) {
      if (!field.startsWith('lines.') && field !== 'partyId' && !errors[field]) {
        errors[field] = message;
      }
    }
  }

  return {
    fieldErrors: errors,
    conflictMessage: selection.conflictMessage,
    preview,
    invoiceInput: Object.keys(errors).length === 0 ? invoiceInput : null,
  };
}
