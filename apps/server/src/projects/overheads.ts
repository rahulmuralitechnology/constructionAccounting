import { and, desc, eq, inArray } from 'drizzle-orm';
import { creditNotes, invoices, parties, projectOverheads, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  buildProjectProfitability,
  computeApprovedVariationsPaise,
  formatPaise,
  normalizeProjectOverheadInput,
  partyLabel,
  validateProjectOverhead,
  type CompanySummary,
  type IsoDate,
  type ProjectDetail,
  type ProjectOverheadAllocation,
  type ProjectOverheadInput,
  type ProjectProfitabilityCreditNote,
  type ProjectProfitabilityInvoice,
  type ProjectProfitabilityReport,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { loadProjectCostsInTx, loadProjectDetailsInTx } from './routes';
import { loadVariationsByProjectInTx } from './variations';

export class OverheadError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

/** Loads allocated overheads for the given projects, newest first. */
export async function loadOverheadsByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, ProjectOverheadAllocation[]>> {
  const result = new Map<string, ProjectOverheadAllocation[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select()
    .from(projectOverheads)
    .where(inArray(projectOverheads.projectId, [...projectIds]))
    .orderBy(
      desc(projectOverheads.allocationDate),
      desc(projectOverheads.createdAt),
      desc(projectOverheads.id),
    );
  for (const row of rows) {
    const list = result.get(row.projectId) ?? [];
    list.push({
      id: row.id,
      companyId: row.companyId,
      projectId: row.projectId,
      allocationDate: row.allocationDate as IsoDate,
      description: row.description,
      amountPaise: row.amountPaise,
      notes: row.notes,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    });
    result.set(row.projectId, list);
  }
  return result;
}

/** Allocates an overhead amount to an active/non-closed project and records project audit history. */
export async function allocateProjectOverheadInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new OverheadError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and cannot allocate overheads.`,
    });
  }

  const body = (rawBody ?? {}) as Partial<ProjectOverheadInput>;
  const rawInput: ProjectOverheadInput = {
    allocationDate: typeof body.allocationDate === 'string' ? body.allocationDate : '',
    description: typeof body.description === 'string' ? body.description : '',
    amountPaise: typeof body.amountPaise === 'number' ? body.amountPaise : Number.NaN,
    notes: typeof body.notes === 'string' ? body.notes : '',
  };

  const fieldErrors = validateProjectOverhead(rawInput);
  if (Object.keys(fieldErrors).length > 0) {
    throw new OverheadError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }

  const input = normalizeProjectOverheadInput(rawInput);
  await tx.insert(projectOverheads).values({
    id: uuidv7(),
    companyId: company.id,
    projectId: project.id,
    allocationDate: input.allocationDate,
    description: input.description,
    amountPaise: input.amountPaise,
    notes: input.notes,
    createdBy: actor.id,
  });

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Allocated overhead on ${input.allocationDate}: ${input.description} — ${formatPaise(input.amountPaise)}.`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function updateProjectOverheadInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  overheadId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new OverheadError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and overheads cannot be edited.`,
    });
  }
  const [existing] = await tx
    .select()
    .from(projectOverheads)
    .where(and(eq(projectOverheads.id, overheadId), eq(projectOverheads.projectId, project.id)))
    .for('update');
  if (!existing) {
    throw new OverheadError(404, { code: 'NOT_FOUND', message: 'Overhead allocation not found.' });
  }
  const body = (rawBody ?? {}) as Partial<ProjectOverheadInput>;
  const rawInput: ProjectOverheadInput = {
    allocationDate:
      typeof body.allocationDate === 'string' ? body.allocationDate : existing.allocationDate,
    description: typeof body.description === 'string' ? body.description : existing.description,
    amountPaise: typeof body.amountPaise === 'number' ? body.amountPaise : existing.amountPaise,
    notes: typeof body.notes === 'string' ? body.notes : existing.notes,
  };
  const fieldErrors = validateProjectOverhead(rawInput);
  if (Object.keys(fieldErrors).length > 0) {
    throw new OverheadError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }
  const input = normalizeProjectOverheadInput(rawInput);
  await tx
    .update(projectOverheads)
    .set({
      allocationDate: input.allocationDate,
      description: input.description,
      amountPaise: input.amountPaise,
      notes: input.notes,
    })
    .where(eq(projectOverheads.id, existing.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Updated overhead on ${input.allocationDate}: ${input.description} — ${formatPaise(input.amountPaise)}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function deleteProjectOverheadInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  overheadId: string,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new OverheadError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.name} is closed and overheads cannot be deleted.`,
    });
  }
  const [existing] = await tx
    .select()
    .from(projectOverheads)
    .where(and(eq(projectOverheads.id, overheadId), eq(projectOverheads.projectId, project.id)))
    .for('update');
  if (!existing) {
    throw new OverheadError(404, { code: 'NOT_FOUND', message: 'Overhead allocation not found.' });
  }
  await tx.delete(projectOverheads).where(eq(projectOverheads.id, existing.id));
  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'delete',
    actor,
    summary: `Deleted overhead on ${existing.allocationDate}: ${existing.description} — ${formatPaise(existing.amountPaise)}.`,
  });
  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

/**
 * Computes full project profitability inside a company RLS transaction:
 * - Contract value (+ active/billed variations hook),
 * - Pre-tax posted project invoices minus linked credit notes (draft excluded),
 * - Direct project costs via `loadProjectCostsInTx` (NOT GL ledgers),
 * - Allocated project overheads from `project_overheads`.
 */
export async function loadProjectProfitabilityInTx(
  tx: Transaction,
  project: ProjectDetail,
): Promise<ProjectProfitabilityReport> {
  const [invoiceRows, costSummary, overheadsMap, variationsMap] = await Promise.all([
    tx
      .select({
        invoice: invoices,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(invoices)
      .innerJoin(parties, eq(parties.id, invoices.partyId))
      .where(and(eq(invoices.projectId, project.id), eq(invoices.status, 'posted')))
      .orderBy(desc(invoices.invoiceDate), desc(invoices.invoiceNumber)),
    loadProjectCostsInTx(tx, project),
    project.overheads !== undefined
      ? Promise.resolve(null)
      : loadOverheadsByProjectInTx(tx, [project.id]),
    project.variations !== undefined
      ? Promise.resolve(null)
      : loadVariationsByProjectInTx(tx, [project.id]),
  ]);

  const postedInvoiceIds = invoiceRows.map((row) => row.invoice.id);
  const creditNoteRows =
    postedInvoiceIds.length > 0
      ? await tx
          .select({
            note: creditNotes,
            invoiceNumber: invoices.invoiceNumber,
          })
          .from(creditNotes)
          .innerJoin(invoices, eq(invoices.id, creditNotes.invoiceId))
          .where(inArray(creditNotes.invoiceId, postedInvoiceIds))
          .orderBy(desc(creditNotes.noteDate), desc(creditNotes.createdAt))
      : [];

  const overheads = project.overheads ?? overheadsMap?.get(project.id) ?? [];
  const variations = project.variations ?? variationsMap?.get(project.id) ?? [];
  const approvedVariationsPaise = computeApprovedVariationsPaise(variations);

  const invoiceItems: ProjectProfitabilityInvoice[] = invoiceRows.map(
    ({ invoice, partyCode, partyName }) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: invoice.invoiceDate,
      partyName: partyLabel({ code: partyCode, name: partyName }),
      subtotalPaise: invoice.subtotalPaise,
      taxPaise: invoice.taxPaise,
      totalPaise: invoice.totalPaise,
    }),
  );

  const creditNoteItems: ProjectProfitabilityCreditNote[] = creditNoteRows.map(
    ({ note, invoiceNumber }) => ({
      id: note.id,
      invoiceId: note.invoiceId,
      invoiceNumber,
      creditNoteNumber: note.creditNoteNumber,
      noteDate: note.noteDate,
      reason: note.reason,
      amountPaise: note.amountPaise,
      taxPaise: note.taxPaise,
      totalPaise: note.totalPaise,
    }),
  );

  const summary = buildProjectProfitability({
    contractValuePaise: project.contractValuePaise,
    approvedVariationsPaise,
    postedInvoices: invoiceRows.map(({ invoice }) => ({
      id: invoice.id,
      status: invoice.status,
      subtotalPaise: invoice.subtotalPaise,
    })),
    postedCreditNotes: creditNoteRows.map(({ note }) => ({
      id: note.id,
      invoiceId: note.invoiceId,
      amountPaise: note.amountPaise,
    })),
    directCostPaise: costSummary.totalCostPaise,
    overheads,
  });

  return {
    projectId: project.id,
    projectCode: project.code,
    projectName: project.name,
    ...summary,
    overheads,
    invoices: invoiceItems,
    creditNotes: creditNoteItems,
  };
}
