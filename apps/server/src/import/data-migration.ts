import { inflateRawSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  ledgerGroups,
  ledgers,
  migrationBatches,
  parties,
  projects,
  taxCodes,
  tdsSections,
  uuidv7,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildMigrationReconciliation,
  buildMigrationTemplate,
  can,
  currentPeriod,
  exportMigrationReconciliation,
  forbiddenMessage,
  isMigrationSourceFormat,
  parseAndValidateDataMigration,
  todayInIndia,
  type BulkImportNormalizedLedger,
  type BulkImportNormalizedOpeningBalance,
  type BulkImportNormalizedParty,
  type BulkImportNormalizedProject,
  type MigrationBatchSummary,
  type MigrationCompanyContext,
  type MigrationReconciliationReport,
  type MigrationSourceFormat,
  type MigrationSourceSummary,
  type VoucherLineInput,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { UPLOAD_BODY_LIMIT } from '../attachments/store';
import { recordAudit } from '../audit/audit';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listFinancialYears } from '../financial-years/years';
import { openingYear } from '../opening-balances/routes';
import { companyPeople } from '../projects/routes';
import { loadTrialBalanceInTx } from '../reports/trial-balance';
import { insertLines, postDraft, PostingError } from '../vouchers/routes';
import {
  commitLedgersInTx,
  commitOpeningBalancesInTx,
  commitPartiesInTx,
  commitProjectsInTx,
} from './bulk-import';

export interface DataMigrationRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const templateQuery = z.object({
  format: z.enum(['excel_workbook', 'tally_xml']).default('excel_workbook'),
  delivery: z.enum(['binary', 'base64']).default('binary'),
});

const uploadBody = z.object({
  format: z.enum(['excel_workbook', 'tally_xml']),
  fileName: z.string().max(255).default('migration.xlsx'),
  financialYearId: z.uuid().optional(),
  contentBase64: z.string().optional(),
  fileBase64: z.string().optional(),
  textContent: z.string().optional(),
});

const batchParams = z.object({
  batchId: z.uuid(),
});

const exportQuery = z.object({
  format: z.enum(['csv', 'xlsx']).default('xlsx'),
  delivery: z.enum(['binary', 'base64']).default('binary'),
});

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

function decodeUploadBytes(
  body: z.infer<typeof uploadBody>,
  reply: FastifyReply,
): Uint8Array | null {
  const rawBase64 = body.contentBase64 ?? body.fileBase64;
  if (rawBase64 !== undefined) {
    const cleaned = rawBase64.replace(/\s+/g, '');
    if (!BASE64_PATTERN.test(cleaned)) {
      void reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Uploaded migration file is not valid base64.',
      } satisfies ApiErrorBody);
      return null;
    }
    return Uint8Array.from(Buffer.from(cleaned, 'base64'));
  }
  if (body.textContent !== undefined) {
    return Uint8Array.from(Buffer.from(body.textContent, 'utf8'));
  }
  void reply.code(400).send({
    code: 'VALIDATION_FAILED',
    message: 'Attach a migration file before previewing or importing.',
  } satisfies ApiErrorBody);
  return null;
}

const xlsxDecompressOptions = {
  inflateRaw: (bytes: Uint8Array) => Uint8Array.from(inflateRawSync(bytes)),
};

function middleDateOfPeriod(startDate: string, endDate: string): string {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return startDate;
  const mid = new Date(Math.floor((s + e) / 2));
  return mid.toISOString().slice(0, 10);
}

async function loadMigrationContextInTx(
  tx: Transaction,
  companyId: string,
  financialYearId?: string,
): Promise<MigrationCompanyContext> {
  const [years, groupRows, ledgerRows, partyRows, projectRows, taxRows, tdsRows, people] =
    await Promise.all([
      listFinancialYears(tx),
      tx
        .select({
          id: ledgerGroups.id,
          name: ledgerGroups.name,
          nature: ledgerGroups.nature,
          isPrimary: ledgerGroups.isPrimary,
        })
        .from(ledgerGroups)
        .orderBy(asc(ledgerGroups.name)),
      tx
        .select({
          id: ledgers.id,
          name: ledgers.name,
          nature: ledgers.nature,
          groupName: ledgerGroups.name,
        })
        .from(ledgers)
        .innerJoin(ledgerGroups, eq(ledgerGroups.id, ledgers.groupId))
        .orderBy(asc(ledgers.name)),
      tx
        .select({
          id: parties.id,
          code: parties.code,
          name: parties.name,
          type: parties.type,
        })
        .from(parties)
        .orderBy(asc(parties.code)),
      tx
        .select({
          id: projects.id,
          code: projects.code,
          name: projects.name,
        })
        .from(projects)
        .orderBy(asc(projects.code)),
      tx
        .select({
          id: taxCodes.id,
          code: taxCodes.code,
          name: taxCodes.name,
          active: taxCodes.active,
        })
        .from(taxCodes),
      tx.select({ section: tdsSections.section, active: tdsSections.active }).from(tdsSections),
      companyPeople(tx, companyId),
    ]);

  const activeYear = financialYearId
    ? (years.find((y) => y.id === financialYearId) ?? null)
    : (currentPeriod(years, todayInIndia())?.year ?? years[0] ?? null);

  return {
    financialYear: activeYear
      ? {
          id: activeYear.id,
          label: activeYear.label,
          startDate: activeYear.startDate,
          endDate: activeYear.endDate,
          status: activeYear.status,
        }
      : null,
    openPeriods: activeYear
      ? activeYear.periods.map((p) => ({
          id: p.id,
          startDate: p.startDate,
          endDate: p.endDate,
          status: p.status,
        }))
      : [],
    ledgerGroups: groupRows,
    existingLedgers: ledgerRows,
    existingParties: partyRows,
    existingProjects: projectRows,
    taxCodes: taxRows,
    tdsSections: tdsRows,
    companyPeople: people.map((p) => ({
      userId: p.userId,
      email: p.email,
      displayName: p.displayName,
    })),
  };
}

function toBatchSummary(
  row: typeof migrationBatches.$inferSelect,
  financialYearLabel: string,
): MigrationBatchSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    financialYearId: row.financialYearId,
    financialYearLabel,
    sourceFormat: row.sourceFormat,
    sourceFileName: row.sourceFileName,
    importedLedgersCount: row.importedLedgersCount,
    importedPartiesCount: row.importedPartiesCount,
    importedProjectsCount: row.importedProjectsCount,
    importedOpeningRowsCount: row.importedOpeningRowsCount,
    importedVouchersCount: row.importedVouchersCount,
    reconciled: row.reconciled,
    createdAt: row.createdAt.toISOString(),
  };
}

export function registerDataMigrationRoutes(
  app: FastifyInstance,
  options: DataMigrationRouteOptions,
) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/migration/template',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsedQuery = templateQuery.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify format=excel_workbook or format=tally_xml.',
        } satisfies ApiErrorBody);
      }
      const { format, delivery } = parsedQuery.data;
      if (!isMigrationSourceFormat(format)) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Unsupported migration format.',
        } satisfies ApiErrorBody);
      }

      const companyId = request.company!.id;
      const voucherDate = await withCompany(db, companyId, async (tx) => {
        const years = await listFinancialYears(tx);
        const fy = currentPeriod(years, todayInIndia())?.year ?? years[0];
        const openPeriod = fy?.periods.find((p) => p.status === 'open') ?? fy?.periods[0];
        if (!openPeriod) return todayInIndia();
        return middleDateOfPeriod(openPeriod.startDate, openPeriod.endDate);
      });

      const file = buildMigrationTemplate(format, {
        companyCode: request.company!.code,
        voucherDate,
        includeProjects: can(request.company!.role, 'projects', 'create'),
      });

      if (delivery === 'base64') {
        return {
          filename: file.filename,
          mimeType: file.contentType,
          contentBase64: Buffer.from(file.bytes).toString('base64'),
        };
      }

      return reply
        .header('Content-Type', file.contentType)
        .header('Content-Disposition', `attachment; filename="${file.filename}"`)
        .send(Buffer.from(file.bytes));
    },
  );

  app.post(
    '/c/:companyId/migration/preview',
    {
      preHandler: [
        ...companyAccess,
        requirePermission('accounting', 'create'),
        requirePermission('accounting', 'post'),
      ],
      bodyLimit: UPLOAD_BODY_LIMIT,
    },
    async (request, reply) => {
      const parsedBody = uploadBody.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Invalid migration upload payload.',
        } satisfies ApiErrorBody);
      }
      const bytes = decodeUploadBytes(parsedBody.data, reply);
      if (!bytes) return reply;

      const companyId = request.company!.id;
      return withCompany(db, companyId, async (tx) => {
        const context = await loadMigrationContextInTx(
          tx,
          companyId,
          parsedBody.data.financialYearId,
        );
        context.canCreateProjects = can(request.company!.role, 'projects', 'create');
        return parseAndValidateDataMigration({
          format: parsedBody.data.format,
          fileName: parsedBody.data.fileName,
          bytes,
          context,
          xlsxOptions: xlsxDecompressOptions,
        });
      });
    },
  );

  app.post(
    '/c/:companyId/migration/commit',
    {
      preHandler: [
        ...companyAccess,
        requirePermission('accounting', 'create'),
        requirePermission('accounting', 'post'),
      ],
      bodyLimit: UPLOAD_BODY_LIMIT,
    },
    async (request, reply) => {
      const parsedBody = uploadBody.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Invalid migration upload payload.',
        } satisfies ApiErrorBody);
      }
      const bytes = decodeUploadBytes(parsedBody.data, reply);
      if (!bytes) return reply;

      const role = request.company!.role;
      const actor = request.auth!.user;
      const companyId = request.company!.id;

      try {
        const outcome = await withCompany(db, companyId, async (tx) => {
          const context = await loadMigrationContextInTx(
            tx,
            companyId,
            parsedBody.data.financialYearId,
          );
          const preview = parseAndValidateDataMigration({
            format: parsedBody.data.format,
            fileName: parsedBody.data.fileName,
            bytes,
            context,
            xlsxOptions: xlsxDecompressOptions,
          });
          if (!preview.valid || !context.financialYear) {
            return { ok: false as const, preview };
          }

          if (
            preview.projects.some((p) => !p.existingProjectId) &&
            !can(role, 'projects', 'create')
          ) {
            throw new PostingError(403, 'FORBIDDEN', forbiddenMessage(role!, 'projects', 'create'));
          }

          // 1. Insert new Ledgers
          const newLedgerSpecs = preview.ledgers.filter((l) => !l.existingLedgerId);
          const ledgerByNormName = new Map<string, string>(
            context.existingLedgers.map((l) => [
              l.name.trim().replace(/\s+/g, ' ').toLowerCase(),
              l.id,
            ]),
          );
          if (newLedgerSpecs.length > 0) {
            const payload: BulkImportNormalizedLedger[] = newLedgerSpecs.map((l) => ({
              name: l.name,
              groupId: l.groupId,
              groupName: l.groupName,
              nature: l.nature,
              requiredDimensions: [],
              costCategory: null,
              defaultTaxCodeId: l.defaultTaxCodeId,
            }));
            const ids = await commitLedgersInTx(tx, companyId, actor, payload);
            newLedgerSpecs.forEach((l, idx) => {
              ledgerByNormName.set(l.name.trim().replace(/\s+/g, ' ').toLowerCase(), ids[idx]!);
            });
          }

          // 2. Insert new Parties
          const newPartySpecs = preview.parties.filter((p) => !p.existingPartyId);
          const partyByCode = new Map<string, string>(
            context.existingParties.map((p) => [p.code.toUpperCase(), p.id]),
          );
          if (newPartySpecs.length > 0) {
            const payload: BulkImportNormalizedParty[] = newPartySpecs.map((p) => ({
              input: p.input,
              active: p.active,
            }));
            const ids = await commitPartiesInTx(tx, companyId, actor, payload);
            newPartySpecs.forEach((p, idx) => {
              partyByCode.set(p.input.code.toUpperCase(), ids[idx]!);
            });
          }

          // 3. Insert new Projects (resolving newly-created clients)
          const newProjectSpecs = preview.projects.filter((pr) => !pr.existingProjectId);
          const projectByCode = new Map<string, string>(
            context.existingProjects.map((pr) => [pr.code.toUpperCase(), pr.id]),
          );
          if (newProjectSpecs.length > 0) {
            const payload: BulkImportNormalizedProject[] = newProjectSpecs.map((pr) => ({
              code: pr.code,
              name: pr.name,
              status: pr.status,
              clientId:
                pr.clientId ?? (pr.clientCode ? (partyByCode.get(pr.clientCode) ?? null) : null),
              location: pr.location,
              managerUserId: pr.managerUserId,
              contractValuePaise: pr.contractValuePaise,
              startDate: pr.startDate,
              endDate: pr.endDate,
              notes: pr.notes,
              budgets: pr.budgets,
            }));
            const ids = await commitProjectsInTx(tx, companyId, actor, payload);
            newProjectSpecs.forEach((pr, idx) => {
              projectByCode.set(pr.code.toUpperCase(), ids[idx]!);
            });
          }

          // 4. Opening balances (must match opening FY when provided)
          if (preview.openingBalances.length > 0) {
            const openYr = await openingYear(tx);
            if (!openYr || openYr.id !== context.financialYear.id || openYr.status === 'closed') {
              throw new PostingError(
                409,
                'YEAR_CLOSED',
                `Opening balances can only be imported into the company's open first financial year (${openYr?.label ?? 'none'}).`,
              );
            }
            const obRows: BulkImportNormalizedOpeningBalance[] = preview.openingBalances.map(
              (ob) => ({
                ledgerId:
                  ob.ledgerId ??
                  ledgerByNormName.get(ob.ledgerName.trim().replace(/\s+/g, ' ').toLowerCase())!,
                ledgerName: ob.ledgerName,
                projectId:
                  ob.projectId ??
                  (ob.projectCode
                    ? (projectByCode.get(ob.projectCode.toUpperCase()) ?? null)
                    : null),
                projectCode: ob.projectCode,
                debitPaise: ob.debitPaise,
                creditPaise: ob.creditPaise,
              }),
            );
            await commitOpeningBalancesInTx(tx, companyId, actor, obRows);
          }

          // 5. Historical vouchers
          for (const vSpec of preview.vouchers) {
            const voucherId = uuidv7();
            const narration = `[Migrated ${vSpec.voucherRef}] ${vSpec.narration}`.slice(0, 2000);
            await tx.insert(vouchers).values({
              id: voucherId,
              companyId,
              type: vSpec.type,
              status: 'draft',
              voucherDate: vSpec.voucherDate,
              narration,
              createdBy: actor.id,
            });
            const lines: VoucherLineInput[] = vSpec.lines.map((line) => {
              const ledgerId =
                line.ledgerId ??
                ledgerByNormName.get(line.ledgerName.trim().replace(/\s+/g, ' ').toLowerCase())!;
              const projectId =
                line.projectId ??
                (line.projectCode
                  ? (projectByCode.get(line.projectCode.toUpperCase()) ?? undefined)
                  : undefined);
              const partyId =
                line.partyId ??
                (line.partyCode ? (partyByCode.get(line.partyCode.toUpperCase()) ?? null) : null);
              return {
                ledgerId,
                debitPaise: line.debitPaise,
                creditPaise: line.creditPaise,
                dimensions: projectId ? { project: projectId } : {},
                partyId,
              };
            });
            await insertLines(tx, companyId, voucherId, lines);
            const [draftRow] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
            await postDraft(tx, draftRow!, actor, { number: '' }, { system: true });
          }

          // 6. Reconcile post-commit Trial Balance against source totals
          const tb = await loadTrialBalanceInTx(tx, { yearId: context.financialYear.id });
          if (!tb) {
            throw new PostingError(
              409,
              'YEAR_CLOSED',
              'Unable to load Trial Balance for reconciliation.',
            );
          }
          const batchId = uuidv7();
          const committedAt = new Date();
          const reconciliation = buildMigrationReconciliation({
            batchId,
            companyId,
            financialYearId: context.financialYear.id,
            financialYearLabel: context.financialYear.label,
            sourceFormat: preview.format,
            sourceFileName: preview.fileName,
            committedAt: committedAt.toISOString(),
            sourceSummary: preview.summary,
            trialBalance: tb,
          });

          const [savedBatch] = await tx
            .insert(migrationBatches)
            .values({
              id: batchId,
              companyId,
              financialYearId: context.financialYear.id,
              sourceFormat: preview.format,
              sourceFileName: preview.fileName,
              importedLedgersCount: newLedgerSpecs.length,
              importedPartiesCount: newPartySpecs.length,
              importedProjectsCount: newProjectSpecs.length,
              importedOpeningRowsCount: preview.openingBalances.length,
              importedVouchersCount: preview.vouchers.length,
              sourceSummary: preview.summary as unknown as Record<string, unknown>,
              reconciled: reconciliation.reconciled,
              createdBy: actor.id,
              createdAt: committedAt,
            })
            .returning();

          await recordAudit(tx, {
            companyId,
            entityType: 'opening_balances',
            entityId: batchId,
            action: 'create',
            actor,
            summary: `Migrated ${preview.fileName}: ${newLedgerSpecs.length} ledgers, ${preview.openingBalances.length} opening rows, ${preview.vouchers.length} vouchers (${reconciliation.reconciled ? 'reconciled' : 'variance'})`,
          });

          return {
            ok: true as const,
            batch: toBatchSummary(savedBatch!, context.financialYear.label),
            reconciliation,
          };
        });

        if (!outcome.ok) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: outcome.preview.issues[0]?.message ?? 'Migration validation failed.',
            preview: outcome.preview,
          } satisfies ApiErrorBody & { preview: typeof outcome.preview });
        }
        return reply.code(201).send(outcome);
      } catch (err) {
        if (err instanceof PostingError) {
          return reply.code(err.status).send({
            code: err.code,
            message: err.message,
          } satisfies ApiErrorBody);
        }
        throw err;
      }
    },
  );

  app.get(
    '/c/:companyId/migration/batches',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request) => {
      const companyId = request.company!.id;
      return withCompany(db, companyId, async (tx) => {
        const [rows, years] = await Promise.all([
          tx
            .select()
            .from(migrationBatches)
            .where(eq(migrationBatches.companyId, companyId))
            .orderBy(desc(migrationBatches.createdAt)),
          listFinancialYears(tx),
        ]);
        const yearLabels = new Map(years.map((y) => [y.id, y.label]));
        return {
          batches: rows.map((row) =>
            toBatchSummary(row, yearLabels.get(row.financialYearId) ?? ''),
          ),
        };
      });
    },
  );

  async function loadReconciliationForBatchInTx(
    tx: Transaction,
    companyId: string,
    batchId: string,
  ): Promise<MigrationReconciliationReport | null> {
    const [batch] = await tx
      .select()
      .from(migrationBatches)
      .where(eq(migrationBatches.id, batchId));
    if (!batch || batch.companyId !== companyId) return null;
    const tb = await loadTrialBalanceInTx(tx, { yearId: batch.financialYearId });
    if (!tb) return null;
    return buildMigrationReconciliation({
      batchId: batch.id,
      companyId: batch.companyId,
      financialYearId: batch.financialYearId,
      financialYearLabel: tb.year.label,
      sourceFormat: batch.sourceFormat as MigrationSourceFormat,
      sourceFileName: batch.sourceFileName,
      committedAt: batch.createdAt.toISOString(),
      sourceSummary: batch.sourceSummary as unknown as MigrationSourceSummary,
      trialBalance: tb,
    });
  }

  app.get(
    '/c/:companyId/migration/batches/:batchId/reconciliation',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsed = batchParams.safeParse(request.params);
      if (!parsed.success) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Migration batch not found.',
        } satisfies ApiErrorBody);
      }
      const report = await withCompany(db, request.company!.id, (tx) =>
        loadReconciliationForBatchInTx(tx, request.company!.id, parsed.data.batchId),
      );
      if (!report) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Migration batch not found.',
        } satisfies ApiErrorBody);
      }
      return report;
    },
  );

  app.get(
    '/c/:companyId/migration/batches/:batchId/reconciliation/export',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const parsedParams = batchParams.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Migration batch not found.',
        } satisfies ApiErrorBody);
      }
      const parsedQuery = exportQuery.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Specify format=csv or format=xlsx.',
        } satisfies ApiErrorBody);
      }
      const report = await withCompany(db, request.company!.id, (tx) =>
        loadReconciliationForBatchInTx(tx, request.company!.id, parsedParams.data.batchId),
      );
      if (!report) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Migration batch not found.',
        } satisfies ApiErrorBody);
      }
      const file = exportMigrationReconciliation(report, parsedQuery.data.format);
      if (parsedQuery.data.delivery === 'base64') {
        return {
          filename: file.filename,
          mimeType: file.contentType,
          contentBase64: Buffer.from(file.bytes).toString('base64'),
        };
      }
      return reply
        .header('Content-Type', file.contentType)
        .header('Content-Disposition', `attachment; filename="${file.filename}"`)
        .send(Buffer.from(file.bytes));
    },
  );
}
