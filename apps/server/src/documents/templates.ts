import { deflateSync, inflateSync } from 'node:zlib';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { bankAccounts, companies, documentTemplates, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildLogoDataUrl,
  defaultDocumentTemplate,
  diffRecords,
  DOCUMENT_TEMPLATE_AUDIT_FIELDS,
  DOCUMENT_TEMPLATE_TYPES,
  documentTemplateAuditView,
  documentTemplateLabel,
  isDocumentTemplateType,
  mergeDocumentTemplateFields,
  normalizeDocumentTemplateInput,
  sampleDocumentPdf,
  validateDocumentTemplateInput,
  validateLogoUpload,
  type DocumentTemplate,
  type DocumentTemplateType,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { listAudit, recordAudit } from '../audit/audit';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { toCompany } from '../companies/routes';

export interface DocumentTemplateRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const templateFieldsBody = z
  .object({
    showGstin: z.boolean().optional(),
    showPan: z.boolean().optional(),
    showPlaceOfSupply: z.boolean().optional(),
    showProject: z.boolean().optional(),
    showSite: z.boolean().optional(),
    showNarration: z.boolean().optional(),
    showReference: z.boolean().optional(),
    showDueDate: z.boolean().optional(),
    showBankDetails: z.boolean().optional(),
  })
  .optional();

const updateTemplateBody = z.object({
  title: z.string().max(300).default(''),
  headerNote: z.string().max(1000).default(''),
  fields: templateFieldsBody,
  termsAndConditions: z.string().max(5000).default(''),
  footerNote: z.string().max(500).default(''),
  logoFileName: z.string().max(300).optional(),
  logoContentType: z.string().max(100).optional(),
  logoBase64: z.string().max(900_000).optional(),
  clearLogo: z.boolean().optional(),
});

const previewQuery = z.object({
  delivery: z.enum(['binary', 'base64']).default('binary'),
});

const UNKNOWN_TYPE: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Unknown document template type.',
};

type TemplateRow = typeof documentTemplates.$inferSelect;

export function toDocumentTemplate(
  companyId: string,
  documentType: DocumentTemplateType,
  row?: TemplateRow | null,
): DocumentTemplate {
  const defaults = defaultDocumentTemplate(documentType, companyId);
  if (!row) return defaults;
  return {
    id: row.id,
    companyId: row.companyId,
    documentType: row.documentType,
    label: documentTemplateLabel(row.documentType),
    configured: true,
    title: row.title,
    headerNote: row.headerNote,
    logoFileName: row.logoFileName,
    logoContentType: row.logoContentType,
    logoDataUrl: buildLogoDataUrl(row.logoContentType, row.logoBase64),
    fields: mergeDocumentTemplateFields(row.documentType, row.fields),
    termsAndConditions: row.termsAndConditions,
    footerNote: row.footerNote,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDocumentTemplatesInTx(
  tx: Transaction,
  companyId: string,
): Promise<DocumentTemplate[]> {
  const rows = await tx.select().from(documentTemplates);
  const byType = new Map(rows.map((row) => [row.documentType, row]));
  return DOCUMENT_TEMPLATE_TYPES.map((type) =>
    toDocumentTemplate(companyId, type, byType.get(type) ?? null),
  );
}

export async function loadDocumentTemplateInTx(
  tx: Transaction,
  companyId: string,
  documentType: DocumentTemplateType,
): Promise<DocumentTemplate> {
  const [row] = await tx
    .select()
    .from(documentTemplates)
    .where(eq(documentTemplates.documentType, documentType));
  return toDocumentTemplate(companyId, documentType, row ?? null);
}

export async function loadPrimaryBankDetailsInTx(tx: Transaction): Promise<string[]> {
  const accounts = await tx
    .select({
      name: bankAccounts.name,
      bankName: bankAccounts.bankName,
      accountNumber: bankAccounts.accountNumber,
      ifsc: bankAccounts.ifsc,
      branch: bankAccounts.branch,
      accountType: bankAccounts.accountType,
      active: bankAccounts.active,
    })
    .from(bankAccounts)
    .orderBy(asc(bankAccounts.name));

  const primary = accounts.find((acc) => acc.accountType === 'bank' && acc.active);
  if (!primary) return [];
  const parts = [
    primary.bankName || primary.name,
    primary.accountNumber ? `A/C: ${primary.accountNumber}` : '',
    primary.ifsc ? `IFSC: ${primary.ifsc}` : '',
    primary.branch ? `Branch: ${primary.branch}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? [parts.join(' | ')] : [];
}

export function registerDocumentTemplateRoutes(
  app: FastifyInstance,
  options: DocumentTemplateRouteOptions,
) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/document-templates',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request) =>
      withCompany(db, request.company!.id, (tx) =>
        listDocumentTemplatesInTx(tx, request.company!.id),
      ),
  );

  app.get(
    '/c/:companyId/document-templates/:documentType',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const { documentType } = request.params as { documentType: string };
      if (!isDocumentTemplateType(documentType)) {
        return reply.code(404).send(UNKNOWN_TYPE);
      }
      return withCompany(db, request.company!.id, (tx) =>
        loadDocumentTemplateInTx(tx, request.company!.id, documentType),
      );
    },
  );

  app.get(
    '/c/:companyId/document-templates/:documentType/history',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const { documentType } = request.params as { documentType: string };
      if (!isDocumentTemplateType(documentType)) {
        return reply.code(404).send(UNKNOWN_TYPE);
      }
      return withCompany(db, request.company!.id, async (tx) => {
        const [row] = await tx
          .select({ id: documentTemplates.id })
          .from(documentTemplates)
          .where(eq(documentTemplates.documentType, documentType));
        if (!row) return [];
        return listAudit(tx, 'document_template', row.id);
      });
    },
  );

  app.get(
    '/c/:companyId/document-templates/:documentType/preview-pdf',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request, reply) => {
      const { documentType } = request.params as { documentType: string };
      if (!isDocumentTemplateType(documentType)) {
        return reply.code(404).send(UNKNOWN_TYPE);
      }
      const parsedQuery = previewQuery.safeParse(request.query);
      const delivery = parsedQuery.success ? parsedQuery.data.delivery : 'binary';
      const companyId = request.company!.id;

      const file = await withCompany(db, companyId, async (tx) => {
        const [compRow] = await tx.select().from(companies).where(eq(companies.id, companyId));
        if (!compRow) return null;
        const [template, bankDetails] = await Promise.all([
          loadDocumentTemplateInTx(tx, companyId, documentType),
          loadPrimaryBankDetailsInTx(tx),
        ]);
        return sampleDocumentPdf(
          documentType,
          { ...toCompany(compRow), bankDetails },
          template,
          { inflateZlib: inflateSync, deflateZlib: deflateSync },
        );
      });

      if (!file) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Company not found.',
        } satisfies ApiErrorBody);
      }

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

  app.put(
    '/c/:companyId/document-templates/:documentType',
    {
      preHandler: [...companyAccess, requirePermission('accounting', 'edit')],
      bodyLimit: 2 * 1024 * 1024,
    },
    async (request, reply) => {
      const { documentType } = request.params as { documentType: string };
      if (!isDocumentTemplateType(documentType)) {
        return reply.code(404).send(UNKNOWN_TYPE);
      }

      const parsed = updateTemplateBody.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the template settings.',
        } satisfies ApiErrorBody);
      }

      const input = normalizeDocumentTemplateInput(documentType, parsed.data);
      const fieldErrors = validateDocumentTemplateInput(documentType, input);
      if (Object.keys(fieldErrors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: fieldErrors.title ?? fieldErrors.logo ?? 'Check the highlighted fields.',
          fieldErrors,
        } satisfies ApiErrorBody);
      }

      let validatedLogo: {
        fileName: string;
        contentType: string;
        base64: string;
      } | null = null;

      if (!input.clearLogo && input.logoBase64) {
        const logoResult = validateLogoUpload({
          fileName: input.logoFileName ?? '',
          contentType: input.logoContentType,
          dataBase64: input.logoBase64,
        });
        if (!logoResult.ok) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: logoResult.error,
            fieldErrors: { logo: logoResult.error },
          } satisfies ApiErrorBody);
        }
        validatedLogo = {
          fileName: logoResult.fileName,
          contentType: logoResult.image.contentType,
          base64: logoResult.image.base64,
        };
      }

      const companyId = request.company!.id;
      const actor = request.auth!.user;

      return withCompany(db, companyId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(documentTemplates)
          .where(eq(documentTemplates.documentType, documentType))
          .for('update');

        const before = toDocumentTemplate(companyId, documentType, existing ?? null);

        const nextLogoFileName = input.clearLogo
          ? ''
          : validatedLogo
            ? validatedLogo.fileName
            : (existing?.logoFileName ?? '');
        const nextLogoContentType = input.clearLogo
          ? ''
          : validatedLogo
            ? validatedLogo.contentType
            : (existing?.logoContentType ?? '');
        const nextLogoBase64 = input.clearLogo
          ? ''
          : validatedLogo
            ? validatedLogo.base64
            : (existing?.logoBase64 ?? '');

        const id = existing?.id ?? uuidv7();
        const now = new Date();
        let savedRow: TemplateRow;

        if (existing) {
          const [updated] = await tx
            .update(documentTemplates)
            .set({
              title: input.title,
              headerNote: input.headerNote,
              logoFileName: nextLogoFileName,
              logoContentType: nextLogoContentType,
              logoBase64: nextLogoBase64,
              fields: input.fields,
              termsAndConditions: input.termsAndConditions,
              footerNote: input.footerNote,
              updatedBy: actor.id,
              updatedAt: now,
            })
            .where(eq(documentTemplates.id, id))
            .returning();
          savedRow = updated!;
        } else {
          const [created] = await tx
            .insert(documentTemplates)
            .values({
              id,
              companyId,
              documentType,
              title: input.title,
              headerNote: input.headerNote,
              logoFileName: nextLogoFileName,
              logoContentType: nextLogoContentType,
              logoBase64: nextLogoBase64,
              fields: input.fields,
              termsAndConditions: input.termsAndConditions,
              footerNote: input.footerNote,
              updatedBy: actor.id,
            })
            .returning();
          savedRow = created!;
        }

        const after = toDocumentTemplate(companyId, documentType, savedRow);
        const changes = diffRecords(
          documentTemplateAuditView(before),
          documentTemplateAuditView(after),
          DOCUMENT_TEMPLATE_AUDIT_FIELDS,
        );

        await recordAudit(tx, {
          companyId,
          entityType: 'document_template',
          entityId: id,
          action: 'edit',
          actor,
          changes,
          summary: `Updated ${documentTemplateLabel(documentType)} template (${after.title})`,
        });

        return after;
      });
    },
  );
}
