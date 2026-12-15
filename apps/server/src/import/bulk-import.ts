import { inflateRawSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ledgerGroups,
  ledgers,
  openingBalances,
  parties,
  partyCompanySettings,
  projectBudgets,
  projectMembers,
  projects,
  taxCodes,
  tdsSections,
  uuidv7,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  BULK_IMPORT_KIND_LABELS,
  DIMENSIONS,
  PARTY_FIELD_LABELS,
  PROJECT_AUDIT_FIELDS,
  PROJECT_COST_CATEGORIES,
  SpreadsheetError,
  buildBulkImportTemplate,
  can,
  diffRecords,
  forbiddenMessage,
  formatPaise,
  formatPartyField,
  isBulkImportKind,
  natureLabel,
  parseAndValidateBulkImport,
  parseSpreadsheet,
  projectCostCategoryLabel,
  taxCodeLabel,
  toProjectAuditView,
  voucherTotals,
  type AuditedPartyField,
  type BulkImportCommitResult,
  type BulkImportKind,
  type BulkImportNormalizedLedger,
  type BulkImportNormalizedOpeningBalance,
  type BulkImportNormalizedParty,
  type BulkImportNormalizedProject,
  type BulkImportPreviewResult,
  type BulkImportValidationContext,
  type Displayable,
  type PermissionAction,
  type PermissionArea,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { UPLOAD_BODY_LIMIT } from '../attachments/store';
import { recordAudit } from '../audit/audit';
import { withCompany, type Transaction } from '../companies/context';
import { loadOpeningBalances, openingYear } from '../opening-balances/routes';
import { generatePartyCodeInTx } from '../parties/routes';
import { companyPeople, generateUniqueProjectCodeInTx } from '../projects/routes';

export interface BulkImportRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const templateQuery = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
  delivery: z.enum(['binary', 'base64']).default('binary'),
});

const importPayloadBody = z.object({
  fileName: z.string().max(255).default('import.csv'),
  format: z.enum(['csv', 'xlsx']).optional(),
  contentBase64: z.string().optional(),
  fileBase64: z.string().optional(),
  csvText: z.string().optional(),
});

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

function decodeBase64Bytes(raw: string): Uint8Array | null {
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned) return new Uint8Array(0);
  if (!BASE64_PATTERN.test(cleaned)) return null;
  return Uint8Array.from(Buffer.from(cleaned, 'base64'));
}

function parseKindParam(rawParams: unknown, reply: FastifyReply): BulkImportKind | null {
  const kind = (rawParams as { kind?: unknown } | undefined)?.kind;
  if (!isBulkImportKind(kind)) {
    void reply.code(404).send({
      code: 'NOT_FOUND',
      message: 'Unknown bulk import type.',
    } satisfies ApiErrorBody);
    return null;
  }
  return kind;
}

function requiredPermissionFor(
  kind: BulkImportKind,
  mode: 'template' | 'import',
): { area: PermissionArea; action: PermissionAction } {
  const area: PermissionArea = kind === 'projects' ? 'projects' : 'accounting';
  if (mode === 'template') return { area, action: 'view' };
  return { area, action: kind === 'opening_balances' ? 'post' : 'create' };
}

function checkKindPermission(
  role: Parameters<typeof can>[0],
  kind: BulkImportKind,
  mode: 'template' | 'import',
  reply: FastifyReply,
): boolean {
  const { area, action } = requiredPermissionFor(kind, mode);
  if (can(role, area, action)) return true;
  void reply.code(403).send({
    code: 'FORBIDDEN',
    message: forbiddenMessage(role!, area, action),
  } satisfies ApiErrorBody);
  return false;
}

function parseUploadedMatrix(
  rawBody: unknown,
  reply: FastifyReply,
): { fileName: string; rows: string[][] } | null {
  const parsedBody = importPayloadBody.safeParse(rawBody);
  if (!parsedBody.success) {
    void reply.code(400).send({
      code: 'VALIDATION_FAILED',
      message: 'Invalid import upload payload.',
    } satisfies ApiErrorBody);
    return null;
  }

  const data = parsedBody.data;
  const rawBase64 = data.contentBase64 ?? data.fileBase64;
  let bytes: Uint8Array | undefined;
  if (rawBase64 !== undefined) {
    const decoded = decodeBase64Bytes(rawBase64);
    if (!decoded) {
      void reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'The uploaded file is not valid base64 data.',
      } satisfies ApiErrorBody);
      return null;
    }
    bytes = decoded;
  }

  if (data.csvText === undefined && bytes === undefined) {
    void reply.code(400).send({
      code: 'VALIDATION_FAILED',
      message: 'Choose a CSV or Excel (.xlsx) file to upload.',
    } satisfies ApiErrorBody);
    return null;
  }

  const defaultName = data.format === 'xlsx' ? 'import.xlsx' : 'import.csv';
  let fileName = data.fileName.trim() || defaultName;
  if (data.format === 'xlsx' && !fileName.toLowerCase().endsWith('.xlsx')) {
    fileName = `${fileName}.xlsx`;
  }

  try {
    const parsed = parseSpreadsheet({
      fileName,
      text: data.csvText,
      bytes,
      inflateRaw: inflateRawSync,
    });
    return { fileName, rows: parsed.rows };
  } catch (error) {
    const message =
      error instanceof SpreadsheetError
        ? error.message
        : 'Could not read the uploaded spreadsheet file.';
    void reply.code(400).send({
      code: 'VALIDATION_FAILED',
      message,
    } satisfies ApiErrorBody);
    return null;
  }
}

async function loadBulkImportContextInTx(
  tx: Transaction,
  companyId: string,
  kind: BulkImportKind,
): Promise<BulkImportValidationContext> {
  if (kind === 'parties') {
    const [partyRows, taxRows, tdsRows] = await Promise.all([
      tx.select({ code: parties.code }).from(parties),
      tx
        .select({
          id: taxCodes.id,
          code: taxCodes.code,
          name: taxCodes.name,
          active: taxCodes.active,
        })
        .from(taxCodes),
      tx
        .select({ section: tdsSections.section, active: tdsSections.active })
        .from(tdsSections),
    ]);
    return {
      kind: 'parties',
      existingPartyCodes: partyRows.map((r) => r.code),
      taxCodes: taxRows,
      tdsSections: tdsRows,
    };
  }

  if (kind === 'ledgers') {
    const [ledgerRows, groupRows, taxRows] = await Promise.all([
      tx.select({ name: ledgers.name }).from(ledgers),
      tx
        .select({
          id: ledgerGroups.id,
          name: ledgerGroups.name,
          nature: ledgerGroups.nature,
          isPrimary: ledgerGroups.isPrimary,
        })
        .from(ledgerGroups),
      tx
        .select({
          id: taxCodes.id,
          code: taxCodes.code,
          name: taxCodes.name,
          active: taxCodes.active,
        })
        .from(taxCodes),
    ]);
    return {
      kind: 'ledgers',
      existingLedgerNames: ledgerRows.map((r) => r.name),
      ledgerGroups: groupRows,
      taxCodes: taxRows,
    };
  }

  if (kind === 'opening_balances') {
    const [year, ledgerRows, projectRows] = await Promise.all([
      openingYear(tx),
      tx
        .select({
          id: ledgers.id,
          name: ledgers.name,
          requiredDimensions: ledgers.requiredDimensions,
        })
        .from(ledgers)
        .orderBy(asc(ledgers.name)),
      tx
        .select({
          id: projects.id,
          code: projects.code,
          name: projects.name,
        })
        .from(projects)
        .orderBy(asc(projects.code)),
    ]);
    return {
      kind: 'opening_balances',
      openingYear: year
        ? { id: year.id, label: year.label, startDate: year.startDate, status: year.status }
        : null,
      ledgers: ledgerRows.map((l) => ({
        id: l.id,
        name: l.name,
        requiredDimensions: DIMENSIONS.map((d) => d.value).filter((k) =>
          l.requiredDimensions.includes(k),
        ),
      })),
      projects: projectRows,
    };
  }

  const [projectRows, partyRows, people] = await Promise.all([
    tx.select({ code: projects.code }).from(projects),
    tx
      .select({
        id: parties.id,
        code: parties.code,
        name: parties.name,
        type: parties.type,
        active: parties.active,
      })
      .from(parties),
    companyPeople(tx, companyId),
  ]);
  return {
    kind: 'projects',
    existingProjectCodes: projectRows.map((p) => p.code),
    parties: partyRows,
    companyPeople: people.map((p) => ({
      userId: p.userId,
      email: p.email,
      displayName: p.displayName,
    })),
  };
}

export async function commitPartiesInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rows: readonly BulkImportNormalizedParty[],
): Promise<string[]> {
  const taxCodeRows = await tx
    .select({ id: taxCodes.id, code: taxCodes.code, name: taxCodes.name })
    .from(taxCodes);
  const taxCodeLabels = new Map(taxCodeRows.map((tc) => [tc.id, taxCodeLabel(tc)]));

  const createdIds: string[] = [];
  for (const item of rows) {
    const id = uuidv7();
    const resolvedCode = item.input.code || (await generatePartyCodeInTx(tx, item.input.type));
    await tx.insert(parties).values({
      id,
      companyId,
      code: resolvedCode,
      name: item.input.name,
      type: item.input.type,
      contactName: item.input.contactName,
      phone: item.input.phone,
      email: item.input.email,
      address: item.input.address,
      stateCode: item.input.stateCode,
      pincode: item.input.pincode,
      pan: item.input.pan,
      gstin: item.input.gstin,
      paymentTermsDays: item.input.paymentTermsDays,
      creditLimitPaise: item.input.creditLimitPaise,
      gradeId: null,
      defaultTaxCodeId: item.input.defaultTaxCodeId ?? null,
      defaultTdsSection: item.input.defaultTdsSection ?? null,
      active: item.active,
    });
    if (item.input.defaultTaxCodeId) {
      await tx.insert(partyCompanySettings).values({
        companyId,
        partyId: id,
        gradeId: null,
        defaultTaxCodeId: item.input.defaultTaxCodeId,
      });
    }
    const changes = diffRecords(
      null,
      item.input,
      PARTY_FIELD_LABELS,
      (field: AuditedPartyField, value: Displayable) => {
        if (field === 'defaultTaxCodeId') {
          if (!value) return null;
          return taxCodeLabels.get(String(value)) ?? String(value);
        }
        return formatPartyField(field, value);
      },
    );
    await recordAudit(tx, {
      companyId,
      entityType: 'party',
      entityId: id,
      action: 'create',
      actor,
      changes,
      summary: `Bulk imported party ${item.input.name}`,
    });
    createdIds.push(id);
  }
  return createdIds;
}

export async function commitLedgersInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rows: readonly BulkImportNormalizedLedger[],
): Promise<string[]> {
  const taxCodeRows = await tx
    .select({ id: taxCodes.id, code: taxCodes.code, name: taxCodes.name })
    .from(taxCodes);
  const taxCodeLabels = new Map(taxCodeRows.map((tc) => [tc.id, taxCodeLabel(tc)]));

  const LEDGER_FIELDS = {
    name: 'Ledger name',
    group: 'Group',
    nature: 'Nature',
    required: 'Required dimensions',
    costCategory: 'Project cost category',
    defaultTaxCode: 'Default tax code',
  } as const;

  const createdIds: string[] = [];
  for (const item of rows) {
    const id = uuidv7();
    await tx.insert(ledgers).values({
      id,
      companyId,
      name: item.name,
      groupId: item.groupId,
      nature: item.nature,
      requiredDimensions: item.requiredDimensions,
      costCategory: item.costCategory,
      defaultTaxCodeId: item.defaultTaxCodeId,
    });
    const requiredText = DIMENSIONS.filter((d) => item.requiredDimensions.includes(d.value))
      .map((d) => d.label)
      .join(', ');
    await recordAudit(tx, {
      companyId,
      entityType: 'ledger',
      entityId: id,
      action: 'create',
      actor,
      changes: diffRecords(
        null,
        {
          name: item.name,
          group: item.groupName,
          nature: natureLabel(item.nature),
          required: requiredText,
          costCategory: item.costCategory ? projectCostCategoryLabel(item.costCategory) : '',
          defaultTaxCode: item.defaultTaxCodeId
            ? (taxCodeLabels.get(item.defaultTaxCodeId) ?? '')
            : '',
        },
        LEDGER_FIELDS,
      ),
      summary: `Bulk imported ledger ${item.name}`,
    });
    createdIds.push(id);
  }
  return createdIds;
}

export async function commitOpeningBalancesInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rows: readonly BulkImportNormalizedOpeningBalance[],
): Promise<{ createdIds: string[]; entityId: string }> {
  const year = await openingYear(tx);
  if (!year || year.status === 'closed') {
    throw new Error('Opening financial year is missing or closed.');
  }
  const before = await loadOpeningBalances(tx);
  await tx.delete(openingBalances).where(eq(openingBalances.financialYearId, year.id));

  const createdIds = rows.map(() => uuidv7());
  await tx.insert(openingBalances).values(
    rows.map((row, index) => ({
      id: createdIds[index]!,
      companyId,
      financialYearId: year.id,
      ledgerId: row.ledgerId,
      projectId: row.projectId,
      lineNo: index + 1,
      debitPaise: row.debitPaise,
      creditPaise: row.creditPaise,
    })),
  );

  const describe = (set: readonly { debitPaise: number; creditPaise: number }[]) =>
    set.length === 0
      ? null
      : `${set.length} ${set.length === 1 ? 'row' : 'rows'}, ${formatPaise(voucherTotals([...set]).debit)} each side`;

  await recordAudit(tx, {
    companyId,
    entityType: 'opening_balances',
    entityId: year.id,
    action: before.lines.length === 0 ? 'create' : 'edit',
    actor,
    summary: `Bulk imported opening balances as at ${year.startDate}`,
    changes: [
      {
        field: 'lines',
        label: 'Opening balances',
        before: describe(before.lines),
        after: describe(rows),
      },
    ],
  });

  return { createdIds, entityId: year.id };
}

export async function commitProjectsInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  rows: readonly BulkImportNormalizedProject[],
): Promise<string[]> {
  const [partyRows, people] = await Promise.all([
    tx.select({ id: parties.id, code: parties.code, name: parties.name }).from(parties),
    companyPeople(tx, companyId),
  ]);
  const clientLabels = new Map(partyRows.map((p) => [p.id, p.name]));
  const managerLabels = new Map(people.map((p) => [p.userId, p.displayName]));

  const createdIds: string[] = [];
  for (const item of rows) {
    const projectId = uuidv7();
    const code = item.code || (await generateUniqueProjectCodeInTx(tx));
    await tx.insert(projects).values({
      id: projectId,
      companyId,
      code,
      name: item.name,
      status: item.status,
      clientId: item.clientId,
      location: item.location,
      managerUserId: item.managerUserId,
      contractValuePaise: item.contractValuePaise,
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      billingMarkupFixedPaise: 0,
      startDate: item.startDate,
      endDate: item.endDate,
      notes: item.notes,
    });

    for (const { value: category } of PROJECT_COST_CATEGORIES) {
      const budgetPaise = item.budgets[category] ?? 0;
      if (budgetPaise > 0) {
        await tx.insert(projectBudgets).values({
          id: uuidv7(),
          companyId,
          projectId,
          category,
          budgetPaise,
        });
      }
    }

    if (item.managerUserId) {
      await tx
        .insert(projectMembers)
        .values({ projectId, userId: item.managerUserId, companyId })
        .onConflictDoNothing();
    }

    const auditView = toProjectAuditView({
      name: item.name,
      status: item.status,
      clientName: item.clientId ? (clientLabels.get(item.clientId) ?? null) : null,
      location: item.location,
      managerName: item.managerUserId ? (managerLabels.get(item.managerUserId) ?? null) : null,
      contractValuePaise: item.contractValuePaise,
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      billingMarkupFixedPaise: 0,
      startDate: item.startDate,
      endDate: item.endDate,
      notes: item.notes,
      budgets: item.budgets,
    });

    await recordAudit(tx, {
      companyId,
      entityType: 'project',
      entityId: projectId,
      action: 'create',
      actor,
      changes: diffRecords(null, auditView, PROJECT_AUDIT_FIELDS),
      summary: `Bulk imported project ${item.name}`,
    });
    createdIds.push(projectId);
  }
  return createdIds;
}

export function registerBulkImportRoutes(app: FastifyInstance, options: BulkImportRouteOptions) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/import/:kind/template',
    { preHandler: companyAccess },
    async (request, reply) => {
      const kind = parseKindParam(request.params, reply);
      if (!kind) return reply;
      if (!checkKindPermission(request.company!.role, kind, 'template', reply)) return reply;

      const parsedQuery = templateQuery.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify format=csv or format=xlsx.',
        } satisfies ApiErrorBody);
      }

      const { format, delivery } = parsedQuery.data;
      const file = buildBulkImportTemplate(kind, format, { companyCode: request.company!.code });
      if (delivery === 'base64') {
        return {
          filename: file.filename,
          contentType: file.contentType,
          contentBase64: Buffer.from(file.bytes).toString('base64'),
        };
      }
      return reply
        .header('content-type', file.contentType)
        .header('content-disposition', `attachment; filename="${file.filename}"`)
        .header('cache-control', 'no-store')
        .send(Buffer.from(file.bytes));
    },
  );

  app.post(
    '/c/:companyId/import/:kind/preview',
    { preHandler: companyAccess, bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const kind = parseKindParam(request.params, reply);
      if (!kind) return reply;
      if (!checkKindPermission(request.company!.role, kind, 'import', reply)) return reply;

      const uploaded = parseUploadedMatrix(request.body, reply);
      if (!uploaded) return reply;

      const companyId = request.company!.id;
      const preview = await withCompany(db, companyId, async (tx) => {
        const context = await loadBulkImportContextInTx(tx, companyId, kind);
        return parseAndValidateBulkImport(
          kind,
          uploaded.rows,
          context as Extract<BulkImportValidationContext, { kind: typeof kind }>,
        );
      });

      return preview;
    },
  );

  app.post(
    '/c/:companyId/import/:kind/commit',
    { preHandler: companyAccess, bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const kind = parseKindParam(request.params, reply);
      if (!kind) return reply;
      if (!checkKindPermission(request.company!.role, kind, 'import', reply)) return reply;

      const uploaded = parseUploadedMatrix(request.body, reply);
      if (!uploaded) return reply;

      const companyId = request.company!.id;
      const actor = request.auth!.user;

      type CommitOutcome =
        | { ok: false; preview: BulkImportPreviewResult }
        | { ok: true; result: BulkImportCommitResult };

      try {
        const outcome: CommitOutcome = await withCompany(db, companyId, async (tx) => {
          // Serialize concurrent bulk imports of the same kind for this company.
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`${companyId}:${kind}`}))`,
          );

          const context = await loadBulkImportContextInTx(tx, companyId, kind);
          const preview = parseAndValidateBulkImport(
            kind,
            uploaded.rows,
            context as Extract<BulkImportValidationContext, { kind: typeof kind }>,
          );

          if (!preview.valid || preview.rows.length === 0) {
            return { ok: false, preview };
          }

          let createdIds: string[];
          let auditEntityId = uuidv7();

          if (kind === 'parties') {
            const items = preview.rows.map(
              (r) => r.normalized as BulkImportNormalizedParty,
            );
            createdIds = await commitPartiesInTx(tx, companyId, actor, items);
          } else if (kind === 'ledgers') {
            const items = preview.rows.map(
              (r) => r.normalized as BulkImportNormalizedLedger,
            );
            createdIds = await commitLedgersInTx(tx, companyId, actor, items);
          } else if (kind === 'opening_balances') {
            const items = preview.rows.map(
              (r) => r.normalized as BulkImportNormalizedOpeningBalance,
            );
            const ob = await commitOpeningBalancesInTx(tx, companyId, actor, items);
            createdIds = ob.createdIds;
            auditEntityId = ob.entityId;
          } else {
            const items = preview.rows.map(
              (r) => r.normalized as BulkImportNormalizedProject,
            );
            createdIds = await commitProjectsInTx(tx, companyId, actor, items);
          }

          const label = BULK_IMPORT_KIND_LABELS[kind];
          await recordAudit(tx, {
            companyId,
            entityType: 'bulk_import',
            entityId: auditEntityId,
            action: 'create',
            actor,
            summary: `Bulk imported ${createdIds.length} ${label.toLowerCase()} from ${uploaded.fileName}`,
            changes: [
              { field: 'kind', label: 'Import type', before: null, after: label },
              { field: 'fileName', label: 'File', before: null, after: uploaded.fileName },
              {
                field: 'importedCount',
                label: 'Records imported',
                before: null,
                after: String(createdIds.length),
              },
            ],
          });

          return {
            ok: true,
            result: {
              kind,
              importedCount: createdIds.length,
              createdIds,
              message: `Imported ${createdIds.length} ${label.toLowerCase()} record${createdIds.length === 1 ? '' : 's'}.`,
            },
          };
        });

        if (!outcome.ok) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: 'Import aborted: fix all row errors before importing.',
            preview: outcome.preview,
          } satisfies ApiErrorBody & { preview: BulkImportPreviewResult });
        }

        return reply.code(201).send(outcome.result);
      } catch (error) {
        if ((error as { cause?: { code?: string } }).cause?.code === '23505') {
          return reply.code(409).send({
            code: 'CONFLICT',
            message:
              'Import aborted because one or more records already exist. Re-validate and try again.',
          } satisfies ApiErrorBody);
        }
        throw error;
      }
    },
  );
}
