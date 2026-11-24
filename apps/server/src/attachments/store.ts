import type { FastifyReply } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { attachments, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  MAX_DOCUMENT_BYTES,
  resolveDocumentMimeType,
  validateDocumentUpload,
  type DocumentCategory,
  type DocumentContent,
  type StoredDocument,
} from '@ledgerworks/domain';
import type { FileStore } from '../services';
import type { Transaction } from '../companies/context';

export type AttachmentEntity = (typeof attachments.$inferSelect)['entityType'];

/** Base64 grows files by a third, plus room for the other fields. */
export const UPLOAD_BODY_LIMIT = Math.ceil((MAX_DOCUMENT_BYTES * 4) / 3) + 64 * 1024;

const uploadBody = z.object({
  category: z.string().max(30).default(''),
  fileName: z.string().max(1000).default(''),
  contentType: z.string().max(200).default(''),
  dataBase64: z.string().default(''),
});

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const CONTENT_TYPE = /^[\w.+-]+\/[\w.+-]+$/;

export interface DecodedUpload {
  category: DocumentCategory;
  fileName: string;
  contentType: string;
  content: Buffer;
}

/** Parses and checks an upload body; sends a 400 and returns null when it is not acceptable. */
export function decodeUpload(
  body: unknown,
  reply: FastifyReply,
  defaultCategory?: DocumentCategory,
): DecodedUpload | null {
  const parsed = uploadBody.safeParse(body);
  const input = parsed.success
    ? parsed.data
    : { category: '', fileName: '', contentType: '', dataBase64: '' };
  const category = input.category || defaultCategory || '';
  const fileName = input.fileName.trim();
  const content = BASE64.test(input.dataBase64) ? Buffer.from(input.dataBase64, 'base64') : null;
  const fieldErrors: Record<string, string> = content
    ? validateDocumentUpload({ category, fileName, sizeBytes: content.length })
    : { file: 'The file could not be read.' };
  if (Object.keys(fieldErrors).length > 0 || !content) {
    void reply.code(400).send({
      code: 'VALIDATION_FAILED',
      message: fieldErrors.file ?? fieldErrors.category ?? 'Check the highlighted fields.',
      fieldErrors,
    } satisfies ApiErrorBody);
    return null;
  }
  const normalizedType = input.contentType.trim().toLowerCase();
  const resolvedMime = resolveDocumentMimeType({ contentType: normalizedType, fileName });
  return {
    category: category as DocumentCategory,
    fileName,
    contentType:
      CONTENT_TYPE.test(normalizedType) && normalizedType !== 'application/octet-stream'
        ? normalizedType
        : (resolvedMime ??
          (CONTENT_TYPE.test(normalizedType) ? normalizedType : 'application/octet-stream')),
    content,
  };
}

const columns = {
  id: attachments.id,
  category: attachments.category,
  fileName: attachments.fileName,
  contentType: attachments.contentType,
  sizeBytes: attachments.sizeBytes,
  uploadedBy: users.displayName,
  createdAt: attachments.createdAt,
};

export async function listAttachments(
  tx: Transaction,
  entityType: AttachmentEntity,
  entityId: string,
  attachmentId?: string,
): Promise<StoredDocument[]> {
  const rows = await tx
    .select(columns)
    .from(attachments)
    .innerJoin(users, eq(users.id, attachments.uploadedById))
    .where(
      and(
        eq(attachments.entityType, entityType),
        eq(attachments.entityId, entityId),
        attachmentId ? eq(attachments.id, attachmentId) : undefined,
      ),
    )
    .orderBy(desc(attachments.createdAt));
  return rows.map((row) => ({
    id: row.id,
    category: row.category as DocumentCategory,
    fileName: row.fileName,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    uploadedBy: row.uploadedBy,
    uploadedAt: row.createdAt.toISOString(),
  }));
}

/** Writes the file to storage and records it; call inside the company transaction. */
export async function storeAttachment(
  tx: Transaction,
  files: FileStore,
  target: {
    id?: string;
    companyId: string;
    entityType: AttachmentEntity;
    entityId: string;
    actor: AuthUser;
  },
  upload: DecodedUpload,
): Promise<StoredDocument> {
  const id = target.id ?? uuidv7();
  const storageKey = `companies/${target.companyId}/${target.entityType}/${target.entityId}/${id}`;
  await files.put(storageKey, upload.content, upload.contentType);
  await tx.insert(attachments).values({
    id,
    companyId: target.companyId,
    entityType: target.entityType,
    entityId: target.entityId,
    category: upload.category,
    fileName: upload.fileName,
    contentType: upload.contentType,
    sizeBytes: upload.content.length,
    storageKey,
    uploadedById: target.actor.id,
  });
  const [stored] = await listAttachments(tx, target.entityType, target.entityId, id);
  return stored!;
}

export async function readAttachment(
  tx: Transaction,
  files: FileStore,
  entityType: AttachmentEntity,
  entityId: string,
  attachmentId: string,
): Promise<DocumentContent | null> {
  const [row] = await tx
    .select()
    .from(attachments)
    .where(
      and(
        eq(attachments.id, attachmentId),
        eq(attachments.entityType, entityType),
        eq(attachments.entityId, entityId),
      ),
    );
  if (!row) return null;
  const content = await files.get(row.storageKey);
  return {
    fileName: row.fileName,
    contentType: row.contentType,
    dataBase64: content.toString('base64'),
  };
}

export async function deleteAttachment(
  tx: Transaction,
  files: FileStore,
  entityType: AttachmentEntity,
  entityId: string,
  attachmentId: string,
): Promise<StoredDocument | null> {
  const [stored] = await listAttachments(tx, entityType, entityId, attachmentId);
  if (!stored) return null;
  const [row] = await tx
    .select({ storageKey: attachments.storageKey })
    .from(attachments)
    .where(
      and(
        eq(attachments.id, attachmentId),
        eq(attachments.entityType, entityType),
        eq(attachments.entityId, entityId),
      ),
    );
  if (!row) return null;
  await tx
    .delete(attachments)
    .where(
      and(
        eq(attachments.id, attachmentId),
        eq(attachments.entityType, entityType),
        eq(attachments.entityId, entityId),
      ),
    );
  await files.delete?.(row.storageKey);
  return stored;
}
