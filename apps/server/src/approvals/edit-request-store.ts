import { and, desc, eq, or, sql } from 'drizzle-orm';
import {
  bills,
  editRequests,
  expenseClaims,
  invoices,
  officeExpenses,
  partyNettings,
  vouchers,
} from '@ledgerworks/db';
import type {
  ApprovalDocumentType,
  EditRequest,
  EditRequestSnapshot,
  EditRequestStatus,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export function toEditRequestDto(row: typeof editRequests.$inferSelect): EditRequest {
  return {
    id: row.id,
    companyId: row.companyId,
    documentType: row.documentType,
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
    documentType?: ApprovalDocumentType;
    documentId?: string;
  },
): Promise<EditRequest[]> {
  const conditions = [];
  if (filters?.status) conditions.push(eq(editRequests.status, filters.status));
  if (filters?.documentType) conditions.push(eq(editRequests.documentType, filters.documentType));
  if (filters?.documentId) conditions.push(eq(editRequests.documentId, filters.documentId));

  const rows = await tx
    .select()
    .from(editRequests)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(editRequests.requestedAt), desc(editRequests.id));
  return rows.map(toEditRequestDto);
}

export function listPendingEditRequestsInTx(tx: Transaction): Promise<EditRequest[]> {
  return listEditRequestsInTx(tx, { status: 'pending' });
}

/**
 * Marks any approved edit request for this document as completed once the Accountant
 * resubmits the unlocked document for approval.
 */
export async function completeApprovedEditRequestInTx(
  tx: Transaction,
  documentType: ApprovalDocumentType,
  documentId: string,
): Promise<void> {
  const now = new Date();
  await tx
    .update(editRequests)
    .set({ status: 'completed', completedAt: now, updatedAt: now })
    .where(
      and(
        eq(editRequests.documentType, documentType),
        eq(editRequests.documentId, documentId),
        eq(editRequests.status, 'approved'),
      ),
    );
}

/**
 * Finds an active Owner-approved edit request authorizing a single reversal of a posted
 * voucher (either directly as a `journal` entry or via `originalSnapshot.voucherId` from a
 * posted bill, invoice, expense, claim, or netting).
 */
export async function findApprovedEditRequestForVoucherInTx(
  tx: Transaction,
  voucherId: string,
): Promise<EditRequest | null> {
  const [row] = await tx
    .select()
    .from(editRequests)
    .where(
      and(
        eq(editRequests.status, 'approved'),
        or(
          and(eq(editRequests.documentType, 'journal'), eq(editRequests.documentId, voucherId)),
          sql`${editRequests.originalSnapshot}->>'voucherId' = ${voucherId}`,
        ),
      ),
    )
    .for('update')
    .limit(1);
  return row ? toEditRequestDto(row) : null;
}

export async function completeEditRequestByIdInTx(
  tx: Transaction,
  editRequestId: string,
): Promise<void> {
  const now = new Date();
  await tx
    .update(editRequests)
    .set({ status: 'completed', completedAt: now, updatedAt: now })
    .where(eq(editRequests.id, editRequestId));
}

/** Unlocks an approved accounting document back to `draft` after Owner approves an edit request. */
export async function unlockApprovedDocumentToDraftInTx(
  tx: Transaction,
  documentType: ApprovalDocumentType,
  documentId: string,
): Promise<void> {
  const now = new Date();
  switch (documentType) {
    case 'journal':
      await tx.update(vouchers).set({ status: 'draft', updatedAt: now }).where(eq(vouchers.id, documentId));
      return;
    case 'bill':
      await tx.update(bills).set({ status: 'draft', updatedAt: now }).where(eq(bills.id, documentId));
      return;
    case 'invoice':
      await tx.update(invoices).set({ status: 'draft', updatedAt: now }).where(eq(invoices.id, documentId));
      return;
    case 'expense':
      await tx
        .update(officeExpenses)
        .set({ status: 'draft', updatedAt: now })
        .where(eq(officeExpenses.id, documentId));
      return;
    case 'claim':
      await tx
        .update(expenseClaims)
        .set({ status: 'draft', updatedAt: now })
        .where(eq(expenseClaims.id, documentId));
      return;
    case 'netting':
      await tx
        .update(partyNettings)
        .set({ status: 'draft', updatedAt: now })
        .where(eq(partyNettings.id, documentId));
      return;
  }
}
