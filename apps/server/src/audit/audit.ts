import { and, desc, eq } from 'drizzle-orm';
import { auditLog, uuidv7 } from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { AuditAction, AuditChange, AuditEntityType, AuditEntry } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

/**
 * Appends a history entry. Call inside the same company transaction as the change so the
 * record and its history are committed together.
 */
export async function recordAudit(
  tx: Transaction,
  entry: {
    companyId: string;
    entityType: AuditEntityType;
    entityId: string;
    action: AuditAction;
    actor: AuthUser;
    changes?: AuditChange[];
    summary?: string;
  },
) {
  await tx.insert(auditLog).values({
    id: uuidv7(),
    companyId: entry.companyId,
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    actorId: entry.actor.id,
    actorName: entry.actor.displayName,
    changes: entry.changes ?? [],
    summary: entry.summary ?? null,
  });
}

/** Newest first. */
export async function listAudit(
  tx: Transaction,
  entityType: AuditEntityType,
  entityId: string,
): Promise<AuditEntry[]> {
  const rows = await tx
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entityType, entityType), eq(auditLog.entityId, entityId)))
    .orderBy(desc(auditLog.occurredAt), desc(auditLog.id));
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    actorName: row.actorName,
    occurredAt: row.occurredAt.toISOString(),
    changes: row.changes,
    summary: row.summary,
  }));
}
