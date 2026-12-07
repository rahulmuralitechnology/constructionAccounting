import { and, desc, eq } from 'drizzle-orm';
import { editRequests } from '@ledgerworks/db';
import type { EditRequest, EditRequestSnapshot, EditRequestStatus } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export function toEditRequestDto(row: typeof editRequests.$inferSelect): EditRequest {
  return {
    id: row.id,
    companyId: row.companyId,
    documentType: 'client_bill',
    documentId: row.documentId,
    documentTitle: row.documentTitle,
    originalSnapshot: row.originalSnapshot as unknown as EditRequestSnapshot,
    requestedChanges: row.requestedChanges,
    reason: row.reason,
    status: row.status,
    requestedById: row.requestedBy,
    requestedByName: row.requestedByName,
    requestedAt: row.requestedAt.toISOString(),
    decidedById: row.decidedBy ?? null,
    decidedByName: row.decidedByName ?? null,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionComment: row.decisionComment,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

export async function listEditRequestsInTx(
  tx: Transaction,
  filters?: {
    status?: EditRequestStatus;
    documentId?: string;
  },
): Promise<EditRequest[]> {
  const conditions = [eq(editRequests.documentType, 'client_bill')];
  if (filters?.status) conditions.push(eq(editRequests.status, filters.status));
  if (filters?.documentId) conditions.push(eq(editRequests.documentId, filters.documentId));

  const rows = await tx
    .select()
    .from(editRequests)
    .where(and(...conditions))
    .orderBy(desc(editRequests.requestedAt), desc(editRequests.id));
  return rows.map(toEditRequestDto);
}

export function listPendingEditRequestsInTx(tx: Transaction): Promise<EditRequest[]> {
  return listEditRequestsInTx(tx, { status: 'pending' });
}
