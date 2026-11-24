import { GST_RATES, lineTax, QUANTITY_SCALE } from './bill';
import { lastDayOfMonth, type IsoDate } from './financial-year';
import {
  invoiceTotals,
  validateInvoice,
  type InvoiceInput,
  type InvoiceLineInput,
} from './invoice';
import type { ProjectStatus } from './project';

/**
 * F5.13 Fixed / lump-sum and milestone billing (Req 7.5, Ex 10).
 *
 * Projects break a fixed/lump-sum contract value into ordered percentage milestones (in basis
 * points, where 2500 = 25%). Progress claims can be submitted against pending milestones,
 * approvers (`projects:approve`) approve milestones, and only approved unbilled milestones can be
 * converted into a `milestone` client invoice.
 */

export const MAX_MILESTONE_PERCENTAGE_BP = 10_000;

export const MILESTONE_STATUSES = ['pending', 'claim_submitted', 'approved', 'billed'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  pending: 'Pending',
  claim_submitted: 'Claim submitted',
  approved: 'Approved',
  billed: 'Billed',
};

export interface ProjectMilestone {
  id: string;
  companyId: string;
  projectId: string;
  sequenceNo: number;
  title: string;
  description: string;
  /** Contract share in basis points (2500 = 25%). */
  percentageBp: number;
  /** Pre-tax amount in integer paise: round(contractValuePaise × percentageBp / 10000). */
  amountPaise: number;
  dueDate: IsoDate | null;
  claimSubmittedAt: string | null;
  claimNotes: string;
  status: MilestoneStatus;
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMilestoneInput {
  sequenceNo?: number;
  title: string;
  description?: string;
  percentageBp: number;
  dueDate?: IsoDate | null;
}

export interface NormalizedProjectMilestoneInput {
  sequenceNo: number | undefined;
  title: string;
  description: string;
  percentageBp: number;
  dueDate: IsoDate | null;
}

export interface MilestoneClaimInput {
  claimNotes?: string;
}

export interface MilestoneBillingInput {
  milestoneIds: readonly string[];
  partyId?: string | null;
  incomeLedgerId: string;
  taxRate: number;
  invoiceDate: IsoDate;
  dueDate: IsoDate;
  placeOfSupply?: string;
  narration?: string;
  siteId?: string | null;
  retentionRateBp?: number;
  retentionReleaseDate?: IsoDate | null;
}

export interface MilestoneBillingPreviewLine {
  milestoneId: string;
  sequenceNo: number;
  title: string;
  percentageBp: number;
  description: string;
  dueDate: IsoDate | null;
  amountPaise: number;
  ledgerId: string;
  taxRate: number;
  taxPaise: number;
}

export interface MilestoneBillingPreview {
  milestoneCount: number;
  totalPercentageBp: number;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  retentionPaise: number;
  lines: MilestoneBillingPreviewLine[];
}

export interface ProjectMilestoneSummary {
  contractValuePaise: number;
  milestoneCount: number;
  totalScheduledPercentageBp: number;
  totalScheduledPaise: number;
  unscheduledPercentageBp: number;
  unscheduledPaise: number;
  pendingCount: number;
  pendingPaise: number;
  claimSubmittedCount: number;
  claimSubmittedPaise: number;
  approvedUnbilledCount: number;
  approvedUnbilledPaise: number;
  billedCount: number;
  billedPaise: number;
  remainingUnbilledPaise: number;
}

function isValidCalendarIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  return day <= lastDayOfMonth(year, month);
}

/** Pre-tax milestone amount in integer paise: round(contractValuePaise × percentageBp / 10000). */
export function calculateMilestoneAmountPaise(
  contractValuePaise: number,
  percentageBp: number,
): number {
  if (
    !Number.isFinite(contractValuePaise) ||
    !Number.isFinite(percentageBp) ||
    contractValuePaise <= 0 ||
    percentageBp <= 0
  ) {
    return 0;
  }
  return Math.round((contractValuePaise * percentageBp) / MAX_MILESTONE_PERCENTAGE_BP);
}

/** "25%", "12.5%", "33.33%". */
export function formatMilestonePercentage(percentageBp: number): string {
  if (!Number.isFinite(percentageBp)) return '0%';
  return `${(percentageBp / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

/** Parses "25", "12.5", or "33.33" percent into basis points; blank or invalid is NaN. */
export function parseMilestonePercentage(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return Number.NaN;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100);
}

/** True only when a milestone is approved, unbilled, and yields a positive amount. */
export function isMilestoneEligibleForBilling(
  milestone: Pick<ProjectMilestone, 'status' | 'billedInvoiceId' | 'percentageBp' | 'amountPaise'>,
): boolean {
  return (
    milestone.status === 'approved' &&
    !milestone.billedInvoiceId &&
    milestone.percentageBp > 0 &&
    milestone.amountPaise > 0
  );
}

export function normalizeMilestoneInput(
  input: ProjectMilestoneInput,
): NormalizedProjectMilestoneInput {
  const rawDue = typeof input.dueDate === 'string' ? input.dueDate.trim() : '';
  return {
    sequenceNo: input.sequenceNo === undefined ? undefined : Number(input.sequenceNo),
    title: (input.title ?? '').trim(),
    description: (input.description ?? '').trim(),
    percentageBp: Number(input.percentageBp),
    dueDate: rawDue ? (rawDue as IsoDate) : null,
  };
}

export function validateMilestone(
  input: ProjectMilestoneInput,
  existingMilestones: readonly Pick<ProjectMilestone, 'id' | 'sequenceNo' | 'percentageBp'>[],
  options?: { editingId?: string; projectStatus?: ProjectStatus },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (options?.projectStatus === 'closed') {
    errors.form = 'Closed projects cannot add or modify milestones.';
    return errors;
  }

  const n = normalizeMilestoneInput(input);
  if (!n.title) {
    errors.title = 'Enter a milestone title.';
  } else if (n.title.length > 200) {
    errors.title = 'Use at most 200 characters.';
  }

  if (n.description.length > 500) {
    errors.description = 'Use at most 500 characters.';
  }

  if (n.dueDate !== null && !isValidCalendarIsoDate(n.dueDate)) {
    errors.dueDate = 'Enter a valid due date.';
  }

  if (n.sequenceNo !== undefined) {
    if (!Number.isSafeInteger(n.sequenceNo) || n.sequenceNo <= 0 || n.sequenceNo > 10_000) {
      errors.sequenceNo = 'Enter a sequence number of 1 or more.';
    } else if (
      existingMilestones.some((m) => m.id !== options?.editingId && m.sequenceNo === n.sequenceNo)
    ) {
      errors.sequenceNo = `Milestone #${n.sequenceNo} already exists on this project.`;
    }
  }

  if (
    !Number.isSafeInteger(n.percentageBp) ||
    n.percentageBp <= 0 ||
    n.percentageBp > MAX_MILESTONE_PERCENTAGE_BP
  ) {
    errors.percentageBp = 'Enter a percentage greater than 0% up to 100%.';
  } else {
    const otherBp = existingMilestones
      .filter((m) => m.id !== options?.editingId)
      .reduce((sum, m) => sum + m.percentageBp, 0);
    if (otherBp + n.percentageBp > MAX_MILESTONE_PERCENTAGE_BP) {
      const remainingBp = Math.max(0, MAX_MILESTONE_PERCENTAGE_BP - otherBp);
      errors.percentageBp = `Total milestone percentage cannot exceed 100% (${formatMilestonePercentage(remainingBp)} remaining).`;
    }
  }

  return errors;
}

export function milestoneEditError(
  milestone: Pick<ProjectMilestone, 'status' | 'billedInvoiceId'>,
): string | null {
  if (milestone.billedInvoiceId || milestone.status === 'billed') {
    return 'Billed milestones cannot be edited.';
  }
  if (milestone.status === 'approved') {
    return 'Approved milestones cannot be edited.';
  }
  return null;
}

export function milestoneClaimError(
  milestone: Pick<ProjectMilestone, 'status' | 'billedInvoiceId'>,
): string | null {
  if (milestone.billedInvoiceId || milestone.status === 'billed') {
    return 'This milestone is already billed.';
  }
  if (milestone.status === 'approved') {
    return 'This milestone is already approved.';
  }
  if (milestone.status === 'claim_submitted') {
    return 'A progress claim has already been submitted for this milestone.';
  }
  return null;
}

export function validateMilestoneClaim(input: MilestoneClaimInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const notes = (input.claimNotes ?? '').trim();
  if (notes.length > 500) {
    errors.claimNotes = 'Use at most 500 characters.';
  }
  return errors;
}

export function milestoneApprovalError(
  milestone: Pick<ProjectMilestone, 'status' | 'billedInvoiceId'>,
): string | null {
  if (milestone.billedInvoiceId || milestone.status === 'billed') {
    return 'This milestone is already billed.';
  }
  if (milestone.status === 'approved') {
    return 'This milestone is already approved.';
  }
  return null;
}

export function sortMilestones(milestones: readonly ProjectMilestone[]): ProjectMilestone[] {
  return [...milestones].sort(
    (a, b) =>
      a.sequenceNo - b.sequenceNo ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

export function summarizeProjectMilestones(
  contractValuePaise: number,
  milestones: readonly Pick<ProjectMilestone, 'percentageBp' | 'status' | 'billedInvoiceId'>[],
): ProjectMilestoneSummary {
  const safeContract =
    Number.isFinite(contractValuePaise) && contractValuePaise > 0 ? contractValuePaise : 0;
  let totalScheduledPercentageBp = 0;
  let totalScheduledPaise = 0;
  let pendingCount = 0;
  let pendingPaise = 0;
  let claimSubmittedCount = 0;
  let claimSubmittedPaise = 0;
  let approvedUnbilledCount = 0;
  let approvedUnbilledPaise = 0;
  let billedCount = 0;
  let billedPaise = 0;

  for (const m of milestones) {
    const amount = calculateMilestoneAmountPaise(safeContract, m.percentageBp);
    totalScheduledPercentageBp += m.percentageBp;
    totalScheduledPaise += amount;
    if (m.billedInvoiceId || m.status === 'billed') {
      billedCount += 1;
      billedPaise += amount;
    } else if (m.status === 'approved') {
      approvedUnbilledCount += 1;
      approvedUnbilledPaise += amount;
    } else if (m.status === 'claim_submitted') {
      claimSubmittedCount += 1;
      claimSubmittedPaise += amount;
    } else {
      pendingCount += 1;
      pendingPaise += amount;
    }
  }

  return {
    contractValuePaise: safeContract,
    milestoneCount: milestones.length,
    totalScheduledPercentageBp,
    totalScheduledPaise,
    unscheduledPercentageBp: Math.max(0, MAX_MILESTONE_PERCENTAGE_BP - totalScheduledPercentageBp),
    unscheduledPaise: Math.max(0, safeContract - totalScheduledPaise),
    pendingCount,
    pendingPaise,
    claimSubmittedCount,
    claimSubmittedPaise,
    approvedUnbilledCount,
    approvedUnbilledPaise,
    billedCount,
    billedPaise,
    remainingUnbilledPaise: Math.max(0, safeContract - billedPaise),
  };
}

export function formatMilestoneLineDescription(
  milestone: Pick<ProjectMilestone, 'sequenceNo' | 'title' | 'description' | 'percentageBp'>,
): string {
  const base = `Milestone ${milestone.sequenceNo}: ${milestone.title} (${formatMilestonePercentage(milestone.percentageBp)})`;
  const desc = milestone.description.trim();
  const full = desc ? `${base} — ${desc}` : base;
  if (full.length <= 300) return full;
  return `${full.slice(0, 299)}…`;
}

export interface MilestoneSelectionValidation {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  selectedMilestones: ProjectMilestone[];
}

export function validateMilestoneSelection(
  milestoneIds: readonly string[],
  milestonesById: ReadonlyMap<string, ProjectMilestone>,
  contractValuePaise: number,
): MilestoneSelectionValidation {
  const fieldErrors: Record<string, string> = {};
  let conflictMessage: string | null = null;

  if (milestoneIds.length === 0) {
    fieldErrors.milestoneIds = 'Select at least one approved milestone to invoice.';
    return { fieldErrors, conflictMessage, selectedMilestones: [] };
  }

  if (milestoneIds.length > 200) {
    fieldErrors.milestoneIds = 'Bill at most 200 milestones per invoice.';
    return { fieldErrors, conflictMessage, selectedMilestones: [] };
  }

  const seen = new Set<string>();
  const selectedMilestones: ProjectMilestone[] = [];
  for (const id of milestoneIds) {
    if (seen.has(id)) {
      fieldErrors.milestoneIds = 'Remove duplicate milestones from the selection.';
      return { fieldErrors, conflictMessage, selectedMilestones: [] };
    }
    seen.add(id);
    const milestone = milestonesById.get(id);
    if (!milestone) {
      fieldErrors.milestoneIds = 'One or more selected milestones could not be found.';
      return { fieldErrors, conflictMessage, selectedMilestones: [] };
    }
    selectedMilestones.push(milestone);
  }

  for (const milestone of selectedMilestones) {
    if (milestone.billedInvoiceId || milestone.status === 'billed') {
      conflictMessage = `Milestone #${milestone.sequenceNo} (${milestone.title}) has already been billed on ${milestone.billedInvoiceNumber ?? 'a client invoice'} and cannot be billed again.`;
      fieldErrors.milestoneIds = conflictMessage;
      break;
    }
    if (milestone.status !== 'approved') {
      conflictMessage = `Milestone #${milestone.sequenceNo} (${milestone.title}) is ${MILESTONE_STATUS_LABELS[milestone.status].toLowerCase()} and must be approved before billing.`;
      fieldErrors.milestoneIds = conflictMessage;
      break;
    }
  }

  if (!conflictMessage && (!Number.isSafeInteger(contractValuePaise) || contractValuePaise <= 0)) {
    fieldErrors.contractValuePaise =
      'Set a contract value greater than zero on this project before billing milestones.';
    fieldErrors.milestoneIds = fieldErrors.contractValuePaise;
  }

  return { fieldErrors, conflictMessage, selectedMilestones };
}

export function buildMilestoneBillingPreview(
  contractValuePaise: number,
  milestones: readonly ProjectMilestone[],
  options: {
    incomeLedgerId?: string | null;
    taxRate?: number;
    interState?: boolean;
    retentionRateBp?: number;
  } = {},
): MilestoneBillingPreview {
  const ordered = sortMilestones(milestones);
  const ledgerId = options.incomeLedgerId?.trim() || '';
  const rawTaxRate = options.taxRate ?? 18;
  const taxRate = (GST_RATES as readonly number[]).includes(rawTaxRate) ? rawTaxRate : 0;

  const lines: MilestoneBillingPreviewLine[] = ordered.map((milestone) => {
    const amountPaise = calculateMilestoneAmountPaise(contractValuePaise, milestone.percentageBp);
    return {
      milestoneId: milestone.id,
      sequenceNo: milestone.sequenceNo,
      title: milestone.title,
      percentageBp: milestone.percentageBp,
      description: formatMilestoneLineDescription(milestone),
      dueDate: milestone.dueDate,
      amountPaise,
      ledgerId,
      taxRate,
      taxPaise: lineTax(amountPaise, taxRate),
    };
  });

  const totals = invoiceTotals(
    lines.map((line) => ({
      quantityMilli: QUANTITY_SCALE,
      ratePaise: line.amountPaise,
      taxRate: line.taxRate,
    })),
    Boolean(options.interState),
    options.retentionRateBp ?? 0,
  );

  return {
    milestoneCount: lines.length,
    totalPercentageBp: ordered.reduce((sum, m) => sum + m.percentageBp, 0),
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

export function validateMilestoneBilling(
  contractValuePaise: number,
  milestones: readonly ProjectMilestone[],
  input: MilestoneBillingInput,
  project: { id: string; clientId: string | null },
  options?: { interState?: boolean },
): {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  preview: MilestoneBillingPreview;
  invoiceInput: InvoiceInput | null;
} {
  const milestonesById = new Map(milestones.map((m) => [m.id, m]));
  const selection = validateMilestoneSelection(
    input.milestoneIds,
    milestonesById,
    contractValuePaise,
  );
  const errors: Record<string, string> = { ...selection.fieldErrors };

  const partyId = input.partyId?.trim() || project.clientId || '';
  if (!partyId) {
    errors.partyId = 'Assign a client to this project or choose a customer to bill.';
  }

  const incomeLedgerId = (input.incomeLedgerId ?? '').trim();
  if (!incomeLedgerId) {
    errors.incomeLedgerId = 'Choose an income ledger.';
  }

  if (!(GST_RATES as readonly number[]).includes(input.taxRate)) {
    errors.taxRate = 'Choose a valid GST rate.';
  }

  const preview = buildMilestoneBillingPreview(contractValuePaise, selection.selectedMilestones, {
    incomeLedgerId,
    taxRate: input.taxRate,
    interState: options?.interState ?? false,
    retentionRateBp: input.retentionRateBp ?? 0,
  });

  const lines: InvoiceLineInput[] = preview.lines.map((line) => ({
    description: line.description,
    ledgerId: line.ledgerId,
    quantityMilli: QUANTITY_SCALE,
    ratePaise: line.amountPaise,
    taxRate: line.taxRate,
  }));

  const invoiceInput: InvoiceInput = {
    partyId,
    invoiceDate: (input.invoiceDate ?? '').trim(),
    dueDate: (input.dueDate ?? '').trim(),
    projectId: project.id,
    siteId: input.siteId?.trim() || null,
    placeOfSupply: (input.placeOfSupply ?? '').trim(),
    narration: (input.narration ?? '').trim(),
    retentionRateBp: input.retentionRateBp ?? 0,
    retentionReleaseDate: input.retentionReleaseDate ?? null,
    lines,
  };

  if (lines.length > 0 && !errors.contractValuePaise) {
    const invoiceErrors = validateInvoice(invoiceInput);
    for (const [field, message] of Object.entries(invoiceErrors)) {
      if (field.startsWith('lines.')) {
        if (field.endsWith('.ledgerId') && !errors.incomeLedgerId) {
          errors.incomeLedgerId = message;
        } else if (field.endsWith('.taxRate') && !errors.taxRate) {
          errors.taxRate = message;
        } else if (!errors.milestoneIds) {
          errors.milestoneIds = message;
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
          ledgerId: incomeLedgerId || 'placeholder',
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
