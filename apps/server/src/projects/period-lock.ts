import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  creditNotes,
  customerReceipts,
  debitNotes,
  expenseClaims,
  invoicePeriodPayments,
  invoices,
  officeExpenses,
  partyNettings,
  payableRetentionReleases,
  pettyCashEntries,
  retentionReleases,
  supplierPayments,
  users,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import type {
  LinkedPeriodBillLock,
  PeriodEditLockInfo,
  PeriodEditLockStatus,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const requestUnlockBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Enter at least 5 characters explaining why this bill needs editing.')
    .max(500, 'Keep the reason under 500 characters.'),
});

const decisionNoteBodySchema = z.object({
  note: z.string().trim().max(500, 'Keep the note under 500 characters.').optional(),
});

export class PeriodBillLockError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function lockDenied(invoiceNumber: string, actionLabel: string): PeriodBillLockError {
  return new PeriodBillLockError(403, {
    code: 'PERIOD_BILL_LOCKED',
    message: `Locked by period bill ${invoiceNumber}. You cannot ${actionLabel} without owner permission. Request an unlock from the owner to make changes.`,
  });
}

function pickPreferredLock(rows: LinkedPeriodBillLock[]): LinkedPeriodBillLock | null {
  if (rows.length === 0) return null;
  const locked = rows.find((row) => row.status === 'locked');
  if (locked) return locked;
  const requested = rows.find((row) => row.status === 'unlock_requested');
  if (requested) return requested;
  return rows[0]!;
}

/**
 * Loads the Period Bill edit-lock summary for any set of invoice IDs.
 * Only invoices with `billing_mode = 'project_period'` carry a period edit lock.
 * Prefers locked -> unlock_requested -> unlocked when multiple IDs are linked.
 */
export async function findPeriodBillLockForInvoiceIdsInTx(
  tx: Transaction,
  invoiceIds: readonly (string | null | undefined)[],
): Promise<LinkedPeriodBillLock | null> {
  const uniqueIds = [
    ...new Set(invoiceIds.filter((id): id is string => Boolean(id) && UUID_RE.test(id!))),
  ];
  if (uniqueIds.length === 0) return null;
  const rows = await tx
    .select({
      invoiceId: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      status: invoices.periodEditLockStatus,
    })
    .from(invoices)
    .where(and(inArray(invoices.id, uniqueIds), eq(invoices.billingMode, 'project_period')));
  return pickPreferredLock(
    rows.map((row) => ({
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoiceNumber,
      status: row.status as PeriodEditLockStatus,
    })),
  );
}

/**
 * Throws 403 PERIOD_BILL_LOCKED if a non-owner attempts to mutate a locked
 * (or unlock-requested) project period bill.
 */
export async function assertInvoiceNotPeriodLockedInTx(
  tx: Transaction,
  actor: AuthUser,
  invoiceId: string,
  actionLabel: string,
): Promise<void> {
  if (actor.isOwner) return;
  const lock = await findPeriodBillLockForInvoiceIdsInTx(tx, [invoiceId]);
  if (lock && lock.status !== 'unlocked') {
    throw lockDenied(lock.invoiceNumber, actionLabel);
  }
}

/**
 * Throws 403 PERIOD_BILL_LOCKED if a non-owner attempts to mutate any record
 * linked via `billedInvoiceId` to a locked project period bill.
 */
export async function assertBilledInvoiceNotPeriodLockedInTx(
  tx: Transaction,
  actor: AuthUser,
  invoiceIds: readonly (string | null | undefined)[],
  actionLabel: string,
): Promise<void> {
  if (actor.isOwner) return;
  const lock = await findPeriodBillLockForInvoiceIdsInTx(tx, invoiceIds);
  if (lock && lock.status !== 'unlocked') {
    throw lockDenied(lock.invoiceNumber, actionLabel);
  }
}

export async function findBillPeriodLockInTx(
  tx: Transaction,
  billId: string,
): Promise<LinkedPeriodBillLock | null> {
  if (!UUID_RE.test(billId)) return null;
  const rows = await tx
    .select({ billedInvoiceId: billLines.billedInvoiceId })
    .from(billLines)
    .where(and(eq(billLines.billId, billId), isNotNull(billLines.billedInvoiceId)));
  return findPeriodBillLockForInvoiceIdsInTx(
    tx,
    rows.map((row) => row.billedInvoiceId),
  );
}

export async function assertBillNotPeriodLockedInTx(
  tx: Transaction,
  actor: AuthUser,
  billId: string,
  actionLabel: string,
): Promise<void> {
  if (actor.isOwner) return;
  const lock = await findBillPeriodLockInTx(tx, billId);
  if (lock && lock.status !== 'unlocked') {
    throw lockDenied(lock.invoiceNumber, actionLabel);
  }
}

export async function findReceiptPeriodLockInTx(
  tx: Transaction,
  receiptId: string,
): Promise<LinkedPeriodBillLock | null> {
  if (!UUID_RE.test(receiptId)) return null;
  const rows = await tx
    .select({
      invoiceId: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      status: invoices.periodEditLockStatus,
    })
    .from(invoicePeriodPayments)
    .innerJoin(invoices, eq(invoices.id, invoicePeriodPayments.invoiceId))
    .where(
      and(
        eq(invoicePeriodPayments.receiptId, receiptId),
        eq(invoices.billingMode, 'project_period'),
      ),
    );
  return pickPreferredLock(
    rows.map((row) => ({
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoiceNumber,
      status: row.status as PeriodEditLockStatus,
    })),
  );
}

export async function assertReceiptNotPeriodLockedInTx(
  tx: Transaction,
  actor: AuthUser,
  receiptId: string,
  actionLabel: string,
): Promise<void> {
  if (actor.isOwner) return;
  const lock = await findReceiptPeriodLockInTx(tx, receiptId);
  if (lock && lock.status !== 'unlocked') {
    throw lockDenied(lock.invoiceNumber, actionLabel);
  }
}

/**
 * Checks whether a voucher belongs to a project period bill or any record
 * linked to a project period bill across all accounting tables.
 */
export async function findVoucherPeriodLockInTx(
  tx: Transaction,
  voucherId: string,
): Promise<LinkedPeriodBillLock | null> {
  if (!UUID_RE.test(voucherId)) return null;

  const [
    invoiceRows,
    creditNoteRows,
    retentionRows,
    billRows,
    debitNoteRows,
    payableRetentionRows,
    expenseRows,
    claimRows,
    pettyRows,
    receiptRows,
    nettingRows,
    paymentRows,
  ] = await Promise.all([
    tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.voucherId, voucherId), eq(invoices.billingMode, 'project_period'))),
    tx
      .select({ invoiceId: creditNotes.invoiceId })
      .from(creditNotes)
      .where(eq(creditNotes.voucherId, voucherId)),
    tx
      .select({ invoiceId: retentionReleases.invoiceId })
      .from(retentionReleases)
      .where(eq(retentionReleases.voucherId, voucherId)),
    tx.select({ id: bills.id }).from(bills).where(eq(bills.voucherId, voucherId)),
    tx
      .select({ billId: debitNotes.billId })
      .from(debitNotes)
      .where(eq(debitNotes.voucherId, voucherId)),
    tx
      .select({ billId: payableRetentionReleases.billId })
      .from(payableRetentionReleases)
      .where(eq(payableRetentionReleases.voucherId, voucherId)),
    tx
      .select({ billedInvoiceId: officeExpenses.billedInvoiceId })
      .from(officeExpenses)
      .where(
        and(eq(officeExpenses.voucherId, voucherId), isNotNull(officeExpenses.billedInvoiceId)),
      ),
    tx
      .select({ billedInvoiceId: expenseClaims.billedInvoiceId })
      .from(expenseClaims)
      .where(and(eq(expenseClaims.voucherId, voucherId), isNotNull(expenseClaims.billedInvoiceId))),
    tx
      .select({ billedInvoiceId: pettyCashEntries.billedInvoiceId })
      .from(pettyCashEntries)
      .where(
        and(eq(pettyCashEntries.voucherId, voucherId), isNotNull(pettyCashEntries.billedInvoiceId)),
      ),
    tx
      .select({ id: customerReceipts.id })
      .from(customerReceipts)
      .where(eq(customerReceipts.voucherId, voucherId)),
    tx
      .select({ invoiceId: partyNettings.invoiceId, billId: partyNettings.billId })
      .from(partyNettings)
      .where(eq(partyNettings.voucherId, voucherId)),
    tx
      .select({ billedInvoiceId: supplierPayments.billedInvoiceId })
      .from(supplierPayments)
      .where(
        and(eq(supplierPayments.voucherId, voucherId), isNotNull(supplierPayments.billedInvoiceId)),
      ),
  ]);

  const candidateInvoiceIds: string[] = [
    ...invoiceRows.map((r) => r.id),
    ...creditNoteRows.map((r) => r.invoiceId),
    ...retentionRows.map((r) => r.invoiceId),
    ...expenseRows.map((r) => r.billedInvoiceId!).filter(Boolean),
    ...claimRows.map((r) => r.billedInvoiceId!).filter(Boolean),
    ...pettyRows.map((r) => r.billedInvoiceId!).filter(Boolean),
    ...nettingRows.map((r) => r.invoiceId).filter((id): id is string => Boolean(id)),
    ...paymentRows.map((r) => r.billedInvoiceId!).filter(Boolean),
  ];

  const candidateBillIds = [
    ...new Set([
      ...billRows.map((r) => r.id),
      ...debitNoteRows.map((r) => r.billId),
      ...payableRetentionRows.map((r) => r.billId),
      ...nettingRows.map((r) => r.billId).filter((id): id is string => Boolean(id)),
    ]),
  ];

  if (candidateBillIds.length > 0) {
    const linkedBillLineInvoices = await tx
      .select({ billedInvoiceId: billLines.billedInvoiceId })
      .from(billLines)
      .where(
        and(inArray(billLines.billId, candidateBillIds), isNotNull(billLines.billedInvoiceId)),
      );
    for (const row of linkedBillLineInvoices) {
      if (row.billedInvoiceId) candidateInvoiceIds.push(row.billedInvoiceId);
    }
  }

  const candidateReceiptIds = [...new Set(receiptRows.map((r) => r.id))];
  if (candidateReceiptIds.length > 0) {
    const linkedPeriodPayments = await tx
      .select({ invoiceId: invoicePeriodPayments.invoiceId })
      .from(invoicePeriodPayments)
      .where(inArray(invoicePeriodPayments.receiptId, candidateReceiptIds));
    for (const row of linkedPeriodPayments) {
      candidateInvoiceIds.push(row.invoiceId);
    }
  }

  return findPeriodBillLockForInvoiceIdsInTx(tx, candidateInvoiceIds);
}

export async function assertVoucherNotPeriodLockedInTx(
  tx: Transaction,
  actor: AuthUser,
  voucherId: string,
  actionLabel: string,
): Promise<void> {
  if (actor.isOwner) return;
  const lock = await findVoucherPeriodLockInTx(tx, voucherId);
  if (lock && lock.status !== 'unlocked') {
    throw lockDenied(lock.invoiceNumber, actionLabel);
  }
}

export async function assertAttendanceNotPeriodLockedInTx(
  tx: Transaction,
  actor: AuthUser,
  attendanceRow: {
    billedBillId: string | null;
    billedBillLineId: string | null;
    billedOtBillLineId: string | null;
  },
  actionLabel: string,
): Promise<void> {
  if (actor.isOwner) return;
  const lineIds = [attendanceRow.billedBillLineId, attendanceRow.billedOtBillLineId].filter(
    (id): id is string => Boolean(id),
  );
  if (lineIds.length > 0) {
    const rows = await tx
      .select({ billedInvoiceId: billLines.billedInvoiceId })
      .from(billLines)
      .where(and(inArray(billLines.id, lineIds), isNotNull(billLines.billedInvoiceId)));
    await assertBilledInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      rows.map((r) => r.billedInvoiceId),
      actionLabel,
    );
    return;
  }
  if (attendanceRow.billedBillId) {
    await assertBillNotPeriodLockedInTx(tx, actor, attendanceRow.billedBillId, actionLabel);
  }
}

/**
 * Loads `PeriodEditLockInfo` for an invoice row, resolving display names for the
 * requester and owner who unlocked it.
 */
export async function loadPeriodEditLockInfoInTx(
  tx: Transaction,
  row: {
    periodEditLockStatus: string;
    periodUnlockRequestedBy: string | null;
    periodUnlockRequestedAt: Date | null;
    periodUnlockRequestReason: string;
    periodUnlockedBy: string | null;
    periodUnlockedAt: Date | null;
    periodUnlockDecisionNote: string;
  },
): Promise<PeriodEditLockInfo> {
  const userIds = [
    ...new Set(
      [row.periodUnlockRequestedBy, row.periodUnlockedBy].filter((id): id is string => Boolean(id)),
    ),
  ];
  const userMap = new Map<string, string>();
  if (userIds.length > 0) {
    const userRows = await tx
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const u of userRows) userMap.set(u.id, u.displayName);
  }

  return {
    status: (row.periodEditLockStatus as PeriodEditLockStatus) || 'locked',
    requestedById: row.periodUnlockRequestedBy,
    requestedByName: row.periodUnlockRequestedBy
      ? (userMap.get(row.periodUnlockRequestedBy) ?? null)
      : null,
    requestedAt: row.periodUnlockRequestedAt ? row.periodUnlockRequestedAt.toISOString() : null,
    requestReason: row.periodUnlockRequestReason ?? '',
    unlockedById: row.periodUnlockedBy,
    unlockedByName: row.periodUnlockedBy ? (userMap.get(row.periodUnlockedBy) ?? null) : null,
    unlockedAt: row.periodUnlockedAt ? row.periodUnlockedAt.toISOString() : null,
    decisionNote: row.periodUnlockDecisionNote ?? '',
  };
}

async function lockPeriodInvoiceRow(tx: Transaction, invoiceId: string) {
  if (!UUID_RE.test(invoiceId)) {
    throw new PeriodBillLockError(404, { code: 'NOT_FOUND', message: 'Invoice not found.' });
  }
  const [row] = await tx
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      projectId: invoices.projectId,
      billingMode: invoices.billingMode,
      periodEditLockStatus: invoices.periodEditLockStatus,
    })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .for('update');
  if (!row) {
    throw new PeriodBillLockError(404, { code: 'NOT_FOUND', message: 'Invoice not found.' });
  }
  if (row.billingMode !== 'project_period') {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: 'Edit lock approvals only apply to project period bills.',
    });
  }
  return row;
}

function requireOwnerForLockDecision(actor: AuthUser) {
  if (!actor.isOwner) {
    throw new PeriodBillLockError(403, {
      code: 'FORBIDDEN',
      message: 'Only the owner can approve, reject, or re-lock a period bill.',
    });
  }
}

export async function requestPeriodBillUnlockInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<void> {
  if (actor.isOwner) {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: 'As owner, you can unlock this period bill directly.',
    });
  }
  const parsed = requestUnlockBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Enter a reason for requesting an unlock.';
    throw new PeriodBillLockError(400, {
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: { reason: message },
    });
  }
  const row = await lockPeriodInvoiceRow(tx, invoiceId);
  if (row.periodEditLockStatus === 'unlocked') {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: `Period bill ${row.invoiceNumber} is already unlocked for editing.`,
    });
  }
  if (row.periodEditLockStatus === 'unlock_requested') {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: `An unlock request is already pending for period bill ${row.invoiceNumber}.`,
    });
  }
  const now = new Date();
  await tx
    .update(invoices)
    .set({
      periodEditLockStatus: 'unlock_requested',
      periodUnlockRequestedBy: actor.id,
      periodUnlockRequestedAt: now,
      periodUnlockRequestReason: parsed.data.reason,
      periodUnlockDecisionNote: '',
      updatedAt: now,
    })
    .where(eq(invoices.id, row.id));

  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: row.id,
    action: 'submit',
    actor,
    summary: `Requested owner unlock for period bill ${row.invoiceNumber}: ${parsed.data.reason}`,
  });
  if (row.projectId) {
    await recordAudit(tx, {
      companyId,
      entityType: 'project',
      entityId: row.projectId,
      action: 'submit',
      actor,
      summary: `Requested owner unlock for period bill ${row.invoiceNumber}: ${parsed.data.reason}`,
    });
  }
}

export async function approvePeriodBillUnlockInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<void> {
  requireOwnerForLockDecision(actor);
  const parsed = decisionNoteBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Invalid decision note.';
    throw new PeriodBillLockError(400, {
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: { note: message },
    });
  }
  const row = await lockPeriodInvoiceRow(tx, invoiceId);
  if (row.periodEditLockStatus === 'unlocked') {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: `Period bill ${row.invoiceNumber} is already unlocked.`,
    });
  }
  const wasRequested = row.periodEditLockStatus === 'unlock_requested';
  const note = parsed.data.note ?? '';
  const now = new Date();

  await tx
    .update(invoices)
    .set({
      periodEditLockStatus: 'unlocked',
      periodUnlockedBy: actor.id,
      periodUnlockedAt: now,
      periodUnlockDecisionNote: note,
      updatedAt: now,
    })
    .where(eq(invoices.id, row.id));

  const action = wasRequested ? 'approve' : 'reopen';
  const summary = wasRequested
    ? `Approved unlock request for period bill ${row.invoiceNumber}${note ? `: ${note}` : ''}`
    : `Unlocked period bill ${row.invoiceNumber} for editing${note ? `: ${note}` : ''}`;

  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: row.id,
    action,
    actor,
    summary,
  });
  if (row.projectId) {
    await recordAudit(tx, {
      companyId,
      entityType: 'project',
      entityId: row.projectId,
      action,
      actor,
      summary,
    });
  }
}

export async function rejectPeriodBillUnlockInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<void> {
  requireOwnerForLockDecision(actor);
  const parsed = decisionNoteBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Invalid decision note.';
    throw new PeriodBillLockError(400, {
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: { note: message },
    });
  }
  const row = await lockPeriodInvoiceRow(tx, invoiceId);
  if (row.periodEditLockStatus !== 'unlock_requested') {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: `Period bill ${row.invoiceNumber} does not have a pending unlock request.`,
    });
  }
  const note = parsed.data.note ?? '';
  const now = new Date();

  await tx
    .update(invoices)
    .set({
      periodEditLockStatus: 'locked',
      periodUnlockedBy: null,
      periodUnlockedAt: null,
      periodUnlockDecisionNote: note,
      updatedAt: now,
    })
    .where(eq(invoices.id, row.id));

  const summary = `Rejected unlock request for period bill ${row.invoiceNumber}${note ? `: ${note}` : ''}`;

  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: row.id,
    action: 'reject',
    actor,
    summary,
  });
  if (row.projectId) {
    await recordAudit(tx, {
      companyId,
      entityType: 'project',
      entityId: row.projectId,
      action: 'reject',
      actor,
      summary,
    });
  }
}

export async function relockPeriodBillInTx(
  tx: Transaction,
  companyId: string,
  invoiceId: string,
  actor: AuthUser,
  rawBody: unknown,
): Promise<void> {
  requireOwnerForLockDecision(actor);
  const parsed = decisionNoteBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Invalid decision note.';
    throw new PeriodBillLockError(400, {
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: { note: message },
    });
  }
  const row = await lockPeriodInvoiceRow(tx, invoiceId);
  if (row.periodEditLockStatus !== 'unlocked') {
    throw new PeriodBillLockError(409, {
      code: 'CONFLICT',
      message: `Period bill ${row.invoiceNumber} is already locked.`,
    });
  }
  const note = parsed.data.note ?? '';
  const now = new Date();

  await tx
    .update(invoices)
    .set({
      periodEditLockStatus: 'locked',
      periodUnlockRequestedBy: null,
      periodUnlockRequestedAt: null,
      periodUnlockRequestReason: '',
      periodUnlockedBy: null,
      periodUnlockedAt: null,
      periodUnlockDecisionNote: note,
      updatedAt: now,
    })
    .where(eq(invoices.id, row.id));

  const summary = `Re-locked period bill ${row.invoiceNumber}${note ? `: ${note}` : ''}`;

  await recordAudit(tx, {
    companyId,
    entityType: 'invoice',
    entityId: row.id,
    action: 'close',
    actor,
    summary,
  });
  if (row.projectId) {
    await recordAudit(tx, {
      companyId,
      entityType: 'project',
      entityId: row.projectId,
      action: 'close',
      actor,
      summary,
    });
  }
}
