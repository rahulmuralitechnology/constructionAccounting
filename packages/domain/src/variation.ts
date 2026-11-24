import { GST_RATES, lineTax, QUANTITY_SCALE } from './bill';
import { lastDayOfMonth, type IsoDate } from './financial-year';
import {
  invoiceTotals,
  validateInvoice,
  type InvoiceInput,
  type InvoiceLineInput,
} from './invoice';
import { MAX_PROJECT_PAISE, type ProjectStatus } from './project';

/**
 * F5.15 Variations and change orders (Req 7.9).
 *
 * Variation requests start as `pending` and do not affect contract value or billing until
 * approved by an approver (`projects:approve`). Approved variations adjust the project's
 * effective contract value and become eligible to invoice (`billingMode = 'variation'`).
 * Rejected variations are permanently excluded from contract value and billing.
 */

export const VARIATION_STATUSES = ['pending', 'approved', 'rejected', 'billed'] as const;
export type VariationStatus = (typeof VARIATION_STATUSES)[number];

export const VARIATION_STATUS_LABELS: Record<VariationStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  billed: 'Billed',
};

export interface ProjectVariation {
  id: string;
  companyId: string;
  projectId: string;
  variationNumber: string;
  variationDate: IsoDate;
  title: string;
  description: string;
  amountPaise: number;
  status: VariationStatus;
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedByName?: string | null;
  rejectedAt: string | null;
  rejectionReason: string;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectVariationInput {
  variationDate: IsoDate;
  title: string;
  description?: string;
  amountPaise: number;
}

export interface NormalizedProjectVariationInput {
  variationDate: IsoDate;
  title: string;
  description: string;
  amountPaise: number;
}

export interface VariationRejectInput {
  rejectionReason?: string;
}

export interface VariationBillingInput {
  variationIds: readonly string[];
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

export interface VariationBillingPreviewLine {
  variationId: string;
  variationNumber: string;
  variationDate: IsoDate;
  title: string;
  description: string;
  amountPaise: number;
  ledgerId: string;
  taxRate: number;
  taxPaise: number;
}

export interface VariationBillingPreview {
  variationCount: number;
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  retentionPaise: number;
  lines: VariationBillingPreviewLine[];
}

export interface ProjectVariationSummary {
  baseContractValuePaise: number;
  approvedVariationsPaise: number;
  effectiveContractValuePaise: number;
  variationCount: number;
  pendingCount: number;
  pendingPaise: number;
  rejectedCount: number;
  rejectedPaise: number;
  approvedUnbilledCount: number;
  approvedUnbilledPaise: number;
  billedCount: number;
  billedPaise: number;
}

function isValidCalendarIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  return day <= lastDayOfMonth(year, month);
}

/** "VAR-00001" for the first variation request of a project. */
export const formatVariationNumber = (sequence: number) =>
  `VAR-${String(sequence).padStart(5, '0')}`;

/** The next sequential variation number after the highest existing `VAR-xxxxx`. */
export function nextVariationNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = /^VAR-(\d+)$/.exec(number);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatVariationNumber(highest + 1);
}

/** True only when a variation is approved, unbilled, and carries a positive amount. */
export function isVariationEligibleForBilling(
  variation: Pick<ProjectVariation, 'status' | 'billedInvoiceId' | 'amountPaise'>,
): boolean {
  return (
    variation.status === 'approved' &&
    !variation.billedInvoiceId &&
    Number.isSafeInteger(variation.amountPaise) &&
    variation.amountPaise > 0
  );
}

/**
 * Sums the value of variations that adjust the contract value: `'approved'` and `'billed'`.
 * `'pending'` and `'rejected'` variations are excluded.
 */
export function computeApprovedVariationsPaise(
  variations: readonly Pick<ProjectVariation, 'status' | 'amountPaise'>[],
): number {
  let total = 0;
  for (const variation of variations) {
    if (variation.status !== 'approved' && variation.status !== 'billed') continue;
    if (Number.isSafeInteger(variation.amountPaise) && variation.amountPaise > 0) {
      total += variation.amountPaise;
    }
  }
  return total;
}

/** Base contract value plus approved (including already billed) variations. */
export function effectiveContractValuePaise(
  baseContractValuePaise: number,
  variations: readonly Pick<ProjectVariation, 'status' | 'amountPaise'>[],
): number {
  const safeBase =
    Number.isFinite(baseContractValuePaise) && baseContractValuePaise > 0
      ? baseContractValuePaise
      : 0;
  return safeBase + computeApprovedVariationsPaise(variations);
}

export function normalizeVariationInput(
  input: ProjectVariationInput,
): NormalizedProjectVariationInput {
  return {
    variationDate: (input.variationDate ?? '').trim(),
    title: (input.title ?? '').trim(),
    description: (input.description ?? '').trim(),
    amountPaise: Number(input.amountPaise),
  };
}

export function validateProjectVariation(
  input: ProjectVariationInput,
  options?: { projectStatus?: ProjectStatus },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (options?.projectStatus === 'closed') {
    errors.form = 'Closed projects cannot request or modify variations.';
    return errors;
  }

  const n = normalizeVariationInput(input);
  if (!isValidCalendarIsoDate(n.variationDate)) {
    errors.variationDate = 'Enter a valid variation date.';
  }
  if (!n.title) {
    errors.title = 'Enter a variation title.';
  } else if (n.title.length > 200) {
    errors.title = 'Use at most 200 characters.';
  }
  if (n.description.length > 1000) {
    errors.description = 'Use at most 1,000 characters.';
  }
  if (!Number.isSafeInteger(n.amountPaise) || n.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount greater than zero.';
  } else if (n.amountPaise > MAX_PROJECT_PAISE) {
    errors.amountPaise = 'Enter a valid variation amount.';
  }

  return errors;
}

export function variationApprovalError(
  variation: Pick<ProjectVariation, 'status' | 'billedInvoiceId'>,
): string | null {
  if (variation.billedInvoiceId || variation.status === 'billed') {
    return 'This variation is already billed.';
  }
  if (variation.status === 'approved') {
    return 'This variation is already approved.';
  }
  if (variation.status === 'rejected') {
    return 'Rejected variations cannot be approved.';
  }
  return null;
}

export function variationRejectionError(
  variation: Pick<ProjectVariation, 'status' | 'billedInvoiceId'>,
): string | null {
  if (variation.billedInvoiceId || variation.status === 'billed') {
    return 'Billed variations cannot be rejected.';
  }
  if (variation.status === 'approved') {
    return 'Approved variations cannot be rejected.';
  }
  if (variation.status === 'rejected') {
    return 'This variation is already rejected.';
  }
  return null;
}

export function validateVariationRejection(input: VariationRejectInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const reason = (input.rejectionReason ?? '').trim();
  if (reason.length > 500) {
    errors.rejectionReason = 'Use at most 500 characters.';
  }
  return errors;
}

export function sortVariations(variations: readonly ProjectVariation[]): ProjectVariation[] {
  return [...variations].sort(
    (a, b) =>
      a.variationNumber.localeCompare(b.variationNumber) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

export function summarizeProjectVariations(
  baseContractValuePaise: number,
  variations: readonly Pick<ProjectVariation, 'amountPaise' | 'status' | 'billedInvoiceId'>[],
): ProjectVariationSummary {
  const safeBase =
    Number.isFinite(baseContractValuePaise) && baseContractValuePaise > 0
      ? baseContractValuePaise
      : 0;

  let pendingCount = 0;
  let pendingPaise = 0;
  let rejectedCount = 0;
  let rejectedPaise = 0;
  let approvedUnbilledCount = 0;
  let approvedUnbilledPaise = 0;
  let billedCount = 0;
  let billedPaise = 0;

  for (const v of variations) {
    const amount = Number.isSafeInteger(v.amountPaise) && v.amountPaise > 0 ? v.amountPaise : 0;
    if (v.billedInvoiceId || v.status === 'billed') {
      billedCount += 1;
      billedPaise += amount;
    } else if (v.status === 'approved') {
      approvedUnbilledCount += 1;
      approvedUnbilledPaise += amount;
    } else if (v.status === 'rejected') {
      rejectedCount += 1;
      rejectedPaise += amount;
    } else {
      pendingCount += 1;
      pendingPaise += amount;
    }
  }

  const approvedVariationsPaise = approvedUnbilledPaise + billedPaise;

  return {
    baseContractValuePaise: safeBase,
    approvedVariationsPaise,
    effectiveContractValuePaise: safeBase + approvedVariationsPaise,
    variationCount: variations.length,
    pendingCount,
    pendingPaise,
    rejectedCount,
    rejectedPaise,
    approvedUnbilledCount,
    approvedUnbilledPaise,
    billedCount,
    billedPaise,
  };
}

export function formatVariationLineDescription(
  variation: Pick<ProjectVariation, 'variationNumber' | 'title' | 'description'>,
): string {
  const base = `${variation.variationNumber}: ${variation.title}`;
  const desc = variation.description.trim();
  const full = desc ? `${base} — ${desc}` : base;
  if (full.length <= 300) return full;
  return `${full.slice(0, 299)}…`;
}

export interface VariationSelectionValidation {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  selectedVariations: ProjectVariation[];
}

export function validateVariationSelection(
  variationIds: readonly string[],
  variationsById: ReadonlyMap<string, ProjectVariation>,
  clientContext?: { clientId?: string | null; partyId?: string | null } | string | null,
): VariationSelectionValidation {
  const fieldErrors: Record<string, string> = {};
  let conflictMessage: string | null = null;

  if (variationIds.length === 0) {
    fieldErrors.variationIds = 'Select at least one approved variation to invoice.';
    return { fieldErrors, conflictMessage, selectedVariations: [] };
  }

  if (variationIds.length > 200) {
    fieldErrors.variationIds = 'Bill at most 200 variations per invoice.';
    return { fieldErrors, conflictMessage, selectedVariations: [] };
  }

  const seen = new Set<string>();
  const selectedVariations: ProjectVariation[] = [];
  for (const id of variationIds) {
    if (seen.has(id)) {
      fieldErrors.variationIds = 'Remove duplicate variations from the selection.';
      return { fieldErrors, conflictMessage, selectedVariations: [] };
    }
    seen.add(id);
    const variation = variationsById.get(id);
    if (!variation) {
      fieldErrors.variationIds = 'One or more selected variations could not be found.';
      return { fieldErrors, conflictMessage, selectedVariations: [] };
    }
    selectedVariations.push(variation);
  }

  for (const variation of selectedVariations) {
    if (variation.billedInvoiceId || variation.status === 'billed') {
      conflictMessage = `Variation ${variation.variationNumber} (${variation.title}) has already been billed on ${variation.billedInvoiceNumber ?? 'a client invoice'} and cannot be billed again.`;
      fieldErrors.variationIds = conflictMessage;
      break;
    }
    if (variation.status === 'rejected') {
      conflictMessage = `Variation ${variation.variationNumber} (${variation.title}) was rejected and cannot be billed.`;
      fieldErrors.variationIds = conflictMessage;
      break;
    }
    if (variation.status !== 'approved') {
      conflictMessage = `Variation ${variation.variationNumber} (${variation.title}) is pending approval and must be approved before billing.`;
      fieldErrors.variationIds = conflictMessage;
      break;
    }
  }

  if (!conflictMessage && clientContext !== undefined) {
    const resolvedClientId =
      typeof clientContext === 'string' || clientContext === null
        ? (clientContext ?? '').trim()
        : clientContext.partyId?.trim() || clientContext.clientId?.trim() || '';
    if (!resolvedClientId) {
      fieldErrors.partyId = 'Assign a client to this project or choose a customer to bill.';
      fieldErrors.variationIds = fieldErrors.partyId;
    }
  }

  return { fieldErrors, conflictMessage, selectedVariations };
}

export function buildVariationBillingPreview(
  variations: readonly ProjectVariation[],
  options: {
    incomeLedgerId?: string | null;
    taxRate?: number;
    interState?: boolean;
    retentionRateBp?: number;
  } = {},
): VariationBillingPreview {
  const ordered = sortVariations(variations);
  const ledgerId = options.incomeLedgerId?.trim() || '';
  const rawTaxRate = options.taxRate ?? 18;
  const taxRate = (GST_RATES as readonly number[]).includes(rawTaxRate) ? rawTaxRate : 0;

  const lines: VariationBillingPreviewLine[] = ordered.map((variation) => ({
    variationId: variation.id,
    variationNumber: variation.variationNumber,
    variationDate: variation.variationDate,
    title: variation.title,
    description: formatVariationLineDescription(variation),
    amountPaise: variation.amountPaise,
    ledgerId,
    taxRate,
    taxPaise: lineTax(variation.amountPaise, taxRate),
  }));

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
    variationCount: lines.length,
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

export function validateVariationBilling(
  variations: readonly ProjectVariation[],
  input: VariationBillingInput,
  project: { id: string; clientId: string | null },
  options?: { interState?: boolean },
): {
  fieldErrors: Record<string, string>;
  conflictMessage: string | null;
  preview: VariationBillingPreview;
  invoiceInput: InvoiceInput | null;
} {
  const variationsById = new Map(variations.map((v) => [v.id, v]));
  const selection = validateVariationSelection(input.variationIds, variationsById, {
    clientId: project.clientId,
    partyId: input.partyId,
  });
  const errors: Record<string, string> = { ...selection.fieldErrors };

  const partyId = input.partyId?.trim() || project.clientId || '';
  if (!partyId && !errors.partyId) {
    errors.partyId = 'Assign a client to this project or choose a customer to bill.';
  }

  const incomeLedgerId = (input.incomeLedgerId ?? '').trim();
  if (!incomeLedgerId) {
    errors.incomeLedgerId = 'Choose an income ledger.';
  }

  if (!(GST_RATES as readonly number[]).includes(input.taxRate)) {
    errors.taxRate = 'Choose a valid GST rate.';
  }

  const preview = buildVariationBillingPreview(selection.selectedVariations, {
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

  if (lines.length > 0) {
    const invoiceErrors = validateInvoice(invoiceInput);
    for (const [field, message] of Object.entries(invoiceErrors)) {
      if (field.startsWith('lines.')) {
        if (field.endsWith('.ledgerId') && !errors.incomeLedgerId) {
          errors.incomeLedgerId = message;
        } else if (field.endsWith('.taxRate') && !errors.taxRate) {
          errors.taxRate = message;
        } else if (!errors.variationIds) {
          errors.variationIds = message;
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
