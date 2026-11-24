import { lastDayOfMonth, type IsoDate } from './financial-year';
import type { InvoiceStatus } from './invoice';
import { MAX_PROJECT_PAISE } from './project';

/**
 * Overhead cost allocated directly to a project (F5.09, Req 9.8).
 * Combined with direct project costs from cost tracking to compute project profitability.
 */
export interface ProjectOverheadAllocation {
  id: string;
  companyId: string;
  projectId: string;
  allocationDate: IsoDate;
  description: string;
  amountPaise: number;
  notes: string;
  createdBy: string | null;
  createdAt: string;
}

export interface ProjectOverheadInput {
  allocationDate: string;
  description: string;
  amountPaise: number;
  notes?: string;
}

export interface NormalizedProjectOverheadInput {
  allocationDate: IsoDate;
  description: string;
  amountPaise: number;
  notes: string;
}

export interface ProfitabilityInvoiceInput {
  id?: string;
  status?: InvoiceStatus;
  subtotalPaise: number;
}

export interface ProfitabilityCreditNoteInput {
  id?: string;
  invoiceId?: string;
  amountPaise: number;
}

export interface ProjectProfitabilityInput {
  contractValuePaise: number;
  /** Approved variations / change orders adjusting contract value (F5.15 hook). */
  approvedVariationsPaise?: number;
  postedInvoices: readonly ProfitabilityInvoiceInput[];
  postedCreditNotes: readonly ProfitabilityCreditNoteInput[];
  /** Direct costs sourced from `buildProjectCostSummary` / `collectProjectCosts`. */
  directCostPaise: number;
  overheads: readonly Pick<ProjectOverheadAllocation, 'amountPaise'>[];
}

export interface ProjectProfitability {
  contractValuePaise: number;
  approvedVariationsPaise: number;
  effectiveContractValuePaise: number;
  grossBilledPaise: number;
  creditNotesPaise: number;
  billedRevenuePaise: number;
  unbilledContractPaise: number;
  directCostsPaise: number;
  allocatedOverheadsPaise: number;
  totalCostsPaise: number;
  grossMarginPaise: number;
  grossMarginPercent: number | null;
  marginPaise: number;
  marginPercent: number | null;
  invoiceCount: number;
  creditNoteCount: number;
  overheadCount: number;
}

export interface ProjectProfitabilityInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: IsoDate;
  partyName: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface ProjectProfitabilityCreditNote {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  creditNoteNumber: string;
  noteDate: IsoDate;
  reason: string;
  amountPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface ProjectProfitabilityReport extends ProjectProfitability {
  projectId: string;
  projectCode: string;
  projectName: string;
  overheads: ProjectOverheadAllocation[];
  invoices: ProjectProfitabilityInvoice[];
  creditNotes: ProjectProfitabilityCreditNote[];
}

function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  return day <= lastDayOfMonth(year, month);
}

export function normalizeProjectOverheadInput(
  input: ProjectOverheadInput,
): NormalizedProjectOverheadInput {
  return {
    allocationDate: input.allocationDate.trim(),
    description: input.description.trim(),
    amountPaise: input.amountPaise,
    notes: (input.notes ?? '').trim(),
  };
}

export function validateProjectOverhead(input: ProjectOverheadInput): Record<string, string> {
  const normalized = normalizeProjectOverheadInput(input);
  const errors: Record<string, string> = {};

  if (!isValidIsoCalendarDate(normalized.allocationDate)) {
    errors.allocationDate = 'Enter a valid allocation date.';
  }
  if (!normalized.description) {
    errors.description = 'Enter an overhead description.';
  } else if (normalized.description.length > 200) {
    errors.description = 'Use at most 200 characters.';
  }
  if (!Number.isSafeInteger(normalized.amountPaise) || normalized.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount greater than zero.';
  } else if (normalized.amountPaise > MAX_PROJECT_PAISE) {
    errors.amountPaise = 'Enter a valid overhead amount.';
  }
  if (normalized.notes.length > 1000) {
    errors.notes = 'Use at most 1,000 characters.';
  }

  return errors;
}

function computeMarginPercent(marginPaise: number, revenuePaise: number): number | null {
  if (revenuePaise <= 0) return null;
  if (marginPaise === 0) return 0;
  return Math.round((marginPaise / revenuePaise) * 100 * 100) / 100;
}

/**
 * Computes project profitability (Req 9.8) from contract value (plus approved variations),
 * pre-tax posted client invoices minus linked credit notes, direct project costs from cost
 * tracking, and allocated project overheads.
 */
export function buildProjectProfitability(input: ProjectProfitabilityInput): ProjectProfitability {
  const approvedVariationsPaise = input.approvedVariationsPaise ?? 0;
  const effectiveContractValuePaise = input.contractValuePaise + approvedVariationsPaise;

  const validInvoices = input.postedInvoices.filter(
    (invoice) => invoice.status === undefined || invoice.status === 'posted',
  );
  const excludedInvoiceIds = new Set(
    input.postedInvoices
      .filter(
        (invoice) => invoice.id && invoice.status !== undefined && invoice.status !== 'posted',
      )
      .map((invoice) => invoice.id!),
  );
  const allInvoicesHaveIds =
    input.postedInvoices.length > 0 && validInvoices.every((invoice) => Boolean(invoice.id));
  const includedInvoiceIds = new Set(
    validInvoices.map((invoice) => invoice.id).filter((id): id is string => Boolean(id)),
  );

  const validCreditNotes = input.postedCreditNotes.filter((note) => {
    if (!note.invoiceId) return true;
    if (excludedInvoiceIds.has(note.invoiceId)) return false;
    if (allInvoicesHaveIds) return includedInvoiceIds.has(note.invoiceId);
    return true;
  });

  const grossBilledPaise = validInvoices.reduce((sum, inv) => sum + inv.subtotalPaise, 0);
  const creditNotesPaise = validCreditNotes.reduce((sum, note) => sum + note.amountPaise, 0);
  const billedRevenuePaise = grossBilledPaise - creditNotesPaise;
  const unbilledContractPaise = effectiveContractValuePaise - billedRevenuePaise;

  const directCostsPaise = input.directCostPaise;
  const allocatedOverheadsPaise = input.overheads.reduce((sum, item) => sum + item.amountPaise, 0);
  const totalCostsPaise = directCostsPaise + allocatedOverheadsPaise;
  const grossMarginPaise = billedRevenuePaise - directCostsPaise;
  const marginPaise = billedRevenuePaise - totalCostsPaise;

  return {
    contractValuePaise: input.contractValuePaise,
    approvedVariationsPaise,
    effectiveContractValuePaise,
    grossBilledPaise,
    creditNotesPaise,
    billedRevenuePaise,
    unbilledContractPaise,
    directCostsPaise,
    allocatedOverheadsPaise,
    totalCostsPaise,
    grossMarginPaise,
    grossMarginPercent: computeMarginPercent(grossMarginPaise, billedRevenuePaise),
    marginPaise,
    marginPercent: computeMarginPercent(marginPaise, billedRevenuePaise),
    invoiceCount: validInvoices.length,
    creditNoteCount: validCreditNotes.length,
    overheadCount: input.overheads.length,
  };
}
