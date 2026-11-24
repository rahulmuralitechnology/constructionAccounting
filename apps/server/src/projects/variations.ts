import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { companies, invoices, projects, projectVariations, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  diffRecords,
  formatPaise,
  isInterState,
  nextVariationNumber,
  normalizeVariationInput,
  validateProjectVariation,
  validateVariationBilling,
  validateVariationRejection,
  variationApprovalError,
  variationRejectionError,
  type CompanySummary,
  type Invoice,
  type IsoDate,
  type ProjectDetail,
  type ProjectVariation,
  type ProjectVariationInput,
  type VariationBillingInput,
  type VariationStatus,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import {
  checkInvoiceReferences,
  INVOICE_AUDIT_FIELDS,
  insertDraftInvoice,
  invoiceAuditView,
  InvoiceError,
  loadInvoice,
} from '../invoices/routes';
import { loadProjectDetailsInTx } from './routes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class VariationError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function invalid(fieldErrors: Record<string, string>, fallback = 'Check the highlighted fields.') {
  const firstMessage =
    fieldErrors.form ??
    fieldErrors.variationIds ??
    fieldErrors.partyId ??
    fieldErrors.incomeLedgerId ??
    fieldErrors.title ??
    fieldErrors.amountPaise ??
    fieldErrors.variationDate ??
    Object.values(fieldErrors)[0] ??
    fallback;
  return new VariationError(400, {
    code: 'VALIDATION_FAILED',
    message: firstMessage,
    fieldErrors,
  });
}

const variationBody = z.object({
  variationDate: z.string().max(30).default(''),
  title: z.string().max(500).default(''),
  description: z.string().max(2000).optional(),
  amountPaise: z.number().default(Number.NaN),
});

const rejectBody = z.object({
  rejectionReason: z.string().max(1000).optional(),
});

const variationInvoiceBody = z.object({
  variationIds: z.array(z.string().max(100)).max(500).default([]),
  partyId: z.string().max(100).nullable().optional(),
  incomeLedgerId: z.string().max(100).default(''),
  taxRate: z.number().default(18),
  invoiceDate: z.string().max(30).default(''),
  dueDate: z.string().max(30).default(''),
  placeOfSupply: z.string().max(10).default(''),
  narration: z.string().max(2000).default(''),
  siteId: z.string().max(100).nullable().optional(),
  retentionRateBp: z.number().default(0),
  retentionReleaseDate: z.string().max(30).nullable().optional(),
});

const variationApproverAlias = alias(users, 'variation_approver');
const variationRejecterAlias = alias(users, 'variation_rejecter');

/** Loads variations and change orders for the given projects, ordered by variation number. */
export async function loadVariationsByProjectInTx(
  tx: Transaction,
  projectIds: readonly string[],
): Promise<Map<string, ProjectVariation[]>> {
  const result = new Map<string, ProjectVariation[]>();
  if (projectIds.length === 0) return result;
  const rows = await tx
    .select({
      row: projectVariations,
      billedInvoiceNumber: invoices.invoiceNumber,
      approvedByName: variationApproverAlias.displayName,
      rejectedByName: variationRejecterAlias.displayName,
    })
    .from(projectVariations)
    .leftJoin(invoices, eq(invoices.id, projectVariations.billedInvoiceId))
    .leftJoin(variationApproverAlias, eq(variationApproverAlias.id, projectVariations.approvedBy))
    .leftJoin(variationRejecterAlias, eq(variationRejecterAlias.id, projectVariations.rejectedBy))
    .where(inArray(projectVariations.projectId, [...projectIds]))
    .orderBy(
      asc(projectVariations.variationNumber),
      asc(projectVariations.createdAt),
      asc(projectVariations.id),
    );

  for (const { row, billedInvoiceNumber, approvedByName, rejectedByName } of rows) {
    const list = result.get(row.projectId) ?? [];
    list.push({
      id: row.id,
      companyId: row.companyId,
      projectId: row.projectId,
      variationNumber: row.variationNumber,
      variationDate: row.variationDate as IsoDate,
      title: row.title,
      description: row.description,
      amountPaise: row.amountPaise,
      status: row.status as VariationStatus,
      approvedBy: row.approvedBy,
      approvedByName: approvedByName ?? null,
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
      rejectedBy: row.rejectedBy,
      rejectedByName: rejectedByName ?? null,
      rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
      rejectionReason: row.rejectionReason,
      billedInvoiceId: row.billedInvoiceId,
      billedInvoiceNumber: billedInvoiceNumber ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
    result.set(row.projectId, list);
  }
  return result;
}

export async function createVariationInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (project.status === 'closed') {
    throw new VariationError(400, {
      code: 'VALIDATION_FAILED',
      message: `Project ${project.code} · ${project.name} is closed and cannot request variations.`,
    });
  }

  // Lock the project row so concurrent variation requests generate unique sequential VAR-xxxxx numbers.
  const [lockedProject] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, project.id))
    .for('update');
  if (!lockedProject) {
    throw new VariationError(404, { code: 'NOT_FOUND', message: 'Project not found.' });
  }

  const parsed = variationBody.safeParse(rawBody);
  const rawInput: ProjectVariationInput = parsed.success
    ? parsed.data
    : { variationDate: '', title: '', amountPaise: Number.NaN };
  const input = normalizeVariationInput(rawInput);

  const errors = validateProjectVariation(input, { projectStatus: project.status });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const existingNumbers = await tx
    .select({ variationNumber: projectVariations.variationNumber })
    .from(projectVariations)
    .where(eq(projectVariations.projectId, project.id));
  const variationNumber = nextVariationNumber(existingNumbers.map((r) => r.variationNumber));

  try {
    await tx.insert(projectVariations).values({
      id: uuidv7(),
      companyId: company.id,
      projectId: project.id,
      variationNumber,
      variationDate: input.variationDate,
      title: input.title,
      description: input.description,
      amountPaise: input.amountPaise,
      status: 'pending',
      createdBy: actor.id,
    });
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
    throw new VariationError(409, {
      code: 'CONFLICT',
      message: `Variation ${variationNumber} already exists on this project.`,
    });
  }

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Requested variation ${variationNumber} "${input.title}" (${formatPaise(input.amountPaise)} on ${input.variationDate}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function approveVariationInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  variationId: string,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(variationId)) {
    throw new VariationError(404, { code: 'NOT_FOUND', message: 'Variation not found.' });
  }

  const [row] = await tx
    .select()
    .from(projectVariations)
    .where(and(eq(projectVariations.id, variationId), eq(projectVariations.projectId, project.id)))
    .for('update');
  if (!row) {
    throw new VariationError(404, { code: 'NOT_FOUND', message: 'Variation not found.' });
  }

  const problem = variationApprovalError({
    status: row.status as VariationStatus,
    billedInvoiceId: row.billedInvoiceId,
  });
  if (problem) {
    throw new VariationError(409, { code: 'CONFLICT', message: problem });
  }

  const now = new Date();
  await tx
    .update(projectVariations)
    .set({
      status: 'approved',
      approvedBy: actor.id,
      approvedAt: now,
      updatedAt: now,
    })
    .where(eq(projectVariations.id, row.id));

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'approve',
    actor,
    summary: `Approved variation ${row.variationNumber} "${row.title}" (${formatPaise(row.amountPaise)}).`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function rejectVariationInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  variationId: string,
  rawBody: unknown,
): Promise<ProjectDetail> {
  if (!UUID_RE.test(variationId)) {
    throw new VariationError(404, { code: 'NOT_FOUND', message: 'Variation not found.' });
  }

  const [row] = await tx
    .select()
    .from(projectVariations)
    .where(and(eq(projectVariations.id, variationId), eq(projectVariations.projectId, project.id)))
    .for('update');
  if (!row) {
    throw new VariationError(404, { code: 'NOT_FOUND', message: 'Variation not found.' });
  }

  const problem = variationRejectionError({
    status: row.status as VariationStatus,
    billedInvoiceId: row.billedInvoiceId,
  });
  if (problem) {
    throw new VariationError(409, { code: 'CONFLICT', message: problem });
  }

  const parsed = rejectBody.safeParse(rawBody ?? {});
  const rejectionReason = parsed.success ? (parsed.data.rejectionReason ?? '').trim() : '';
  const errors = validateVariationRejection({ rejectionReason });
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const now = new Date();
  await tx
    .update(projectVariations)
    .set({
      status: 'rejected',
      rejectedBy: actor.id,
      rejectedAt: now,
      rejectionReason,
      updatedAt: now,
    })
    .where(eq(projectVariations.id, row.id));

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'reject',
    actor,
    summary: `Rejected variation ${row.variationNumber} "${row.title}" (${formatPaise(row.amountPaise)})${rejectionReason ? `: ${rejectionReason}` : ''}.`,
  });

  const [detail] = await loadProjectDetailsInTx(tx, [project.id]);
  return detail!;
}

export async function createVariationInvoiceInTx(
  tx: Transaction,
  company: Pick<CompanySummary, 'id'>,
  actor: AuthUser,
  project: ProjectDetail,
  rawBody: unknown,
): Promise<Invoice> {
  const parsed = variationInvoiceBody.safeParse(rawBody);
  if (!parsed.success) {
    throw invalid({ variationIds: 'Check the variation billing inputs.' });
  }
  const data = parsed.data;
  const rawIds = data.variationIds.map((id) => id.trim()).filter(Boolean);
  if (rawIds.length === 0) {
    throw invalid({ variationIds: 'Select at least one approved variation to invoice.' });
  }
  if (rawIds.some((id) => !UUID_RE.test(id))) {
    throw invalid({ variationIds: 'Select valid variations.' });
  }

  const uniqueIds = [...new Set(rawIds)];
  // Lock selected variation rows before reading so concurrent billing requests cannot double-bill.
  await tx
    .select({ id: projectVariations.id })
    .from(projectVariations)
    .where(
      and(eq(projectVariations.projectId, project.id), inArray(projectVariations.id, uniqueIds)),
    )
    .for('update');

  const [freshProject] = await tx
    .select({
      id: projects.id,
      clientId: projects.clientId,
    })
    .from(projects)
    .where(eq(projects.id, project.id));
  if (!freshProject) {
    throw new VariationError(404, { code: 'NOT_FOUND', message: 'Project not found.' });
  }

  const variationsMap = await loadVariationsByProjectInTx(tx, [project.id]);
  const variations = variationsMap.get(project.id) ?? [];

  const [companyRow] = await tx
    .select({ stateCode: companies.stateCode })
    .from(companies)
    .where(eq(companies.id, company.id));
  const interState = isInterState(companyRow?.stateCode ?? '', data.placeOfSupply.trim());

  const billingInput: VariationBillingInput = {
    variationIds: rawIds,
    partyId: data.partyId ?? null,
    incomeLedgerId: data.incomeLedgerId.trim(),
    taxRate: data.taxRate,
    invoiceDate: data.invoiceDate.trim(),
    dueDate: data.dueDate.trim(),
    placeOfSupply: data.placeOfSupply.trim(),
    narration: data.narration.trim(),
    ...(data.siteId !== undefined ? { siteId: data.siteId } : {}),
    retentionRateBp: data.retentionRateBp,
    retentionReleaseDate: data.retentionReleaseDate?.trim() || null,
  };

  const validation = validateVariationBilling(
    variations,
    billingInput,
    { id: freshProject.id, clientId: freshProject.clientId },
    { interState },
  );

  if (validation.conflictMessage) {
    throw new VariationError(409, {
      code: 'CONFLICT',
      message: validation.conflictMessage,
      fieldErrors: validation.fieldErrors,
    });
  }
  if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
    throw invalid(validation.fieldErrors);
  }

  try {
    await checkInvoiceReferences(tx, validation.invoiceInput);
  } catch (error) {
    if (error instanceof InvoiceError) {
      throw new VariationError(error.status, error.body);
    }
    throw error;
  }

  const invoiceId = await insertDraftInvoice(
    tx,
    company.id,
    validation.invoiceInput,
    actor.id,
    undefined,
    {
      billingMode: 'variation',
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      markupPaise: 0,
    },
  );

  const now = new Date();
  const locked = await tx
    .update(projectVariations)
    .set({ status: 'billed', billedInvoiceId: invoiceId, updatedAt: now })
    .where(
      and(
        inArray(projectVariations.id, uniqueIds),
        eq(projectVariations.projectId, project.id),
        eq(projectVariations.status, 'approved'),
        isNull(projectVariations.billedInvoiceId),
      ),
    )
    .returning({ id: projectVariations.id });

  if (locked.length !== uniqueIds.length) {
    throw new VariationError(409, {
      code: 'CONFLICT',
      message: 'One or more variations are no longer approved or were already billed.',
    });
  }

  const created = (await loadInvoice(tx, invoiceId))!;
  const noun = uniqueIds.length === 1 ? 'variation' : 'variations';

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'create',
    actor,
    changes: diffRecords(null, invoiceAuditView(created), INVOICE_AUDIT_FIELDS),
    summary: `Variation invoice ${created.invoiceNumber} created from ${uniqueIds.length} approved ${noun} (${formatPaise(created.subtotalPaise)})`,
  });

  await recordAudit(tx, {
    companyId: company.id,
    entityType: 'project',
    entityId: project.id,
    action: 'edit',
    actor,
    summary: `Billed ${uniqueIds.length} approved ${noun} on variation invoice ${created.invoiceNumber} (${formatPaise(created.subtotalPaise)}).`,
  });

  return created;
}
