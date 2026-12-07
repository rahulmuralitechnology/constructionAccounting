/** Owner permission is only asked for data already on a client's bill. */
export type EditRequestDocumentType = 'client_bill';

export type EditRequestStatus = 'pending' | 'approved' | 'rejected' | 'completed';

export const EDIT_REQUEST_STATUS_LABELS: Record<EditRequestStatus, string> = {
  pending: 'Pending Approval',
  approved: 'Approved — Ready to Edit',
  rejected: 'Rejected',
  completed: 'Completed',
};

export interface EditRequestSnapshotLine {
  description: string;
  accountOrCategory: string;
  amountPaise: number;
  debitPaise?: number;
  creditPaise?: number;
}

export interface EditRequestSnapshot {
  documentNumber?: string | null;
  documentDate?: string | null;
  amountPaise: number;
  status: string;
  partyName?: string | null;
  narration?: string | null;
  voucherId?: string | null;
  partyId?: string | null;
  projectId?: string | null;
  lines: EditRequestSnapshotLine[];
}

export interface EditRequest {
  id: string;
  companyId: string;
  companyCode?: string;
  companyName?: string;
  documentType: EditRequestDocumentType;
  documentId: string;
  documentTitle: string;
  originalSnapshot: EditRequestSnapshot;
  requestedChanges: string;
  reason: string;
  status: EditRequestStatus;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  decidedById: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionComment: string;
  completedAt: string | null;
}

export interface CreateEditRequestInput {
  documentType: EditRequestDocumentType;
  documentId: string;
  requestedChanges: string;
  reason: string;
}

export type EditRequestDecision = 'approve' | 'reject';

/** Validates an Accountant's edit request payload; returns field errors keyed by field name. */
export function validateCreateEditRequest(input: {
  requestedChanges: string;
  reason: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const changes = input.requestedChanges.trim();
  const reason = input.reason.trim();
  if (!changes) errors.requestedChanges = 'Describe the changes you need to make.';
  else if (changes.length > 2000) errors.requestedChanges = 'Use at most 2000 characters.';
  if (!reason) errors.reason = 'Explain why this bill needs to be edited.';
  else if (reason.length > 1000) errors.reason = 'Use at most 1000 characters.';
  return errors;
}

/** Validates an Owner's approve/reject decision on an edit request. */
export function validateEditRequestDecision(
  decision: EditRequestDecision,
  comment: string,
): string | null {
  if (comment.length > 1000) return 'Use at most 1000 characters.';
  if (decision === 'reject' && !comment.trim()) {
    return 'Explain why the edit request is rejected.';
  }
  return null;
}
