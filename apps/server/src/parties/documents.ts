import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { parties } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import { documentCategoryLabel, type PermissionAction } from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import {
  decodeUpload,
  listAttachments,
  deleteAttachment,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';

export interface PartyDocumentRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files: FileStore;
}

const partyParams = z.object({ partyId: z.uuid() });
const documentParams = partyParams.extend({ documentId: z.uuid() });

const PARTY_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Party not found.' };
const DOCUMENT_NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Document not found.' };

async function partyExists(tx: Transaction, partyId: string) {
  const [row] = await tx.select({ id: parties.id }).from(parties).where(eq(parties.id, partyId));
  return Boolean(row);
}

export function registerPartyDocumentRoutes(
  app: FastifyInstance,
  options: PartyDocumentRouteOptions,
) {
  const { db, companyAccess, files } = options;
  const allowed = (action: PermissionAction) => [
    ...companyAccess,
    requirePermission('accounting', 'view'),
    requirePermission('documents', action),
  ];

  app.get(
    '/c/:companyId/parties/:partyId/documents',
    { preHandler: allowed('view') },
    async (request, reply) => {
      const params = partyParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(PARTY_NOT_FOUND);
      const documents = await withCompany(db, request.company!.id, async (tx) =>
        (await partyExists(tx, params.data.partyId))
          ? listAttachments(tx, 'party', params.data.partyId)
          : null,
      );
      return documents ?? reply.code(404).send(PARTY_NOT_FOUND);
    },
  );

  app.post(
    '/c/:companyId/parties/:partyId/documents',
    { preHandler: allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = partyParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(PARTY_NOT_FOUND);
      const upload = decodeUpload(request.body, reply);
      if (!upload) return reply;
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const partyId = params.data.partyId;
      const document = await withCompany(db, companyId, async (tx) => {
        if (!(await partyExists(tx, partyId))) return null;
        const stored = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'party', entityId: partyId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: partyId,
          action: 'upload',
          actor,
          // Party history is visible without document permission, so it omits the file name.
          summary: `${documentCategoryLabel(upload.category)} document added`,
        });
        return stored;
      });
      return document ? reply.code(201).send(document) : reply.code(404).send(PARTY_NOT_FOUND);
    },
  );

  app.get(
    '/c/:companyId/parties/:partyId/documents/:documentId/content',
    { preHandler: allowed('view') },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(DOCUMENT_NOT_FOUND);
      const content = await withCompany(db, request.company!.id, (tx) =>
        readAttachment(tx, files, 'party', params.data.partyId, params.data.documentId),
      );
      if (!content) return reply.code(404).send(DOCUMENT_NOT_FOUND);
      return reply.header('cache-control', 'no-store').send(content);
    },
  );

  app.delete(
    '/c/:companyId/parties/:partyId/documents/:documentId',
    { preHandler: allowed('edit') },
    async (request, reply) => {
      const params = documentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(DOCUMENT_NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const removed = await withCompany(db, companyId, async (tx) => {
        if (!(await partyExists(tx, params.data.partyId))) return null;
        const deleted = await deleteAttachment(
          tx,
          files,
          'party',
          params.data.partyId,
          params.data.documentId,
        );
        if (!deleted) return null;
        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: params.data.partyId,
          action: 'delete',
          actor,
          summary: `Removed party document ${deleted.fileName}`,
        });
        return deleted;
      });
      if (!removed) return reply.code(404).send(DOCUMENT_NOT_FOUND);
      return { deleted: true, id: removed.id };
    },
  );
}
