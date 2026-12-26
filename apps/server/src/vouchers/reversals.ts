import { and, eq, gte, lte, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { accountingPeriods, bankStatementLines, vouchers } from '@ledgerworks/db';
import type { Transaction } from '../companies/context';

/**
 * True when a document's linked voucher has NOT been reversed by a posted reversal voucher.
 * Safe for nullable voucher_id columns (drafts pass).
 */
export function isNotReversedVoucher(voucherIdCol: SQLWrapper): SQL {
  return sql`(${voucherIdCol} is null or not exists (select 1 from vouchers rv where rv.reversal_of_id = ${voucherIdCol} and rv.status = 'posted'))`;
}

/** Boolean select expression: true when the linked voucher has a posted reversal. */
export function isReversedVoucherExpr(voucherIdCol: SQLWrapper) {
  return sql<boolean>`(${voucherIdCol} is not null and exists (select 1 from vouchers rv where rv.reversal_of_id = ${voucherIdCol} and rv.status = 'posted'))`;
}

export class LinkedVoucherDeleteError extends Error {
  constructor(
    readonly status: number,
    readonly code: 'CONFLICT' | 'PERIOD_CLOSED' | 'YEAR_CLOSED',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Verifies a linked posted voucher is in an open period and not reconciled in any bank statement,
 * then enables transaction-local posted voucher mutation and deletes the voucher cleanly.
 * Must be called AFTER deleting the referencing parent sub-ledger row.
 */
export async function assertLinkedVoucherDeletableInTx(
  tx: Transaction,
  voucherId: string,
): Promise<{ id: string; number: string | null; voucherDate: string }> {
  const [v] = await tx
    .select({
      id: vouchers.id,
      number: vouchers.number,
      voucherDate: vouchers.voucherDate,
      status: vouchers.status,
    })
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!v) {
    throw new LinkedVoucherDeleteError(409, 'CONFLICT', 'Linked accounting voucher not found.');
  }
  const [period] = await tx
    .select({ label: accountingPeriods.label, status: accountingPeriods.status })
    .from(accountingPeriods)
    .where(
      and(
        lte(accountingPeriods.startDate, v.voucherDate),
        gte(accountingPeriods.endDate, v.voucherDate),
      ),
    );
  if (period?.status === 'closed') {
    throw new LinkedVoucherDeleteError(
      409,
      'YEAR_CLOSED',
      `Cannot delete an entry in closed period ${period.label}. Reopen the period first.`,
    );
  }
  if (period && period.status !== 'open') {
    throw new LinkedVoucherDeleteError(
      409,
      'PERIOD_CLOSED',
      `Cannot delete an entry in locked period ${period.label}. Reopen the period first.`,
    );
  }
  const [matched] = await tx
    .select({ id: bankStatementLines.id })
    .from(bankStatementLines)
    .where(
      or(
        eq(bankStatementLines.matchedVoucherId, v.id),
        eq(bankStatementLines.adjustmentVoucherId, v.id),
      ),
    )
    .limit(1);
  if (matched) {
    throw new LinkedVoucherDeleteError(
      409,
      'CONFLICT',
      'This entry is matched in Bank Reconciliation. Unmatch it in Bank Reconciliation before deleting.',
    );
  }
  return { id: v.id, number: v.number, voucherDate: v.voucherDate };
}

export async function assertLinkedVoucherEditableInTx(
  tx: Transaction,
  voucherId: string,
  newVoucherDate: string,
): Promise<{ id: string; number: string | null; voucherDate: string }> {
  const [v] = await tx
    .select({
      id: vouchers.id,
      number: vouchers.number,
      voucherDate: vouchers.voucherDate,
      status: vouchers.status,
      reversalOfId: vouchers.reversalOfId,
    })
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!v) {
    throw new LinkedVoucherDeleteError(409, 'CONFLICT', 'Linked accounting voucher not found.');
  }
  if (v.reversalOfId) {
    throw new LinkedVoucherDeleteError(
      409,
      'CONFLICT',
      'Reversal vouchers cannot be edited directly.',
    );
  }
  const [reversedBy] = await tx
    .select({ id: vouchers.id, number: vouchers.number })
    .from(vouchers)
    .where(and(eq(vouchers.reversalOfId, v.id), eq(vouchers.status, 'posted')))
    .limit(1);
  if (reversedBy) {
    throw new LinkedVoucherDeleteError(
      409,
      'CONFLICT',
      `This entry was reversed by ${reversedBy.number ?? reversedBy.id} and cannot be edited. Delete it permanently instead or create a new entry.`,
    );
  }

  for (const dateToCheck of new Set([v.voucherDate, newVoucherDate])) {
    const [period] = await tx
      .select({ label: accountingPeriods.label, status: accountingPeriods.status })
      .from(accountingPeriods)
      .where(
        and(
          lte(accountingPeriods.startDate, dateToCheck),
          gte(accountingPeriods.endDate, dateToCheck),
        ),
      );
    if (period?.status === 'closed') {
      throw new LinkedVoucherDeleteError(
        409,
        'YEAR_CLOSED',
        `Cannot edit an entry in closed period ${period.label}. Reopen the period first.`,
      );
    }
    if (period && period.status !== 'open') {
      throw new LinkedVoucherDeleteError(
        409,
        'PERIOD_CLOSED',
        `Cannot edit an entry in locked period ${period.label}. Reopen the period first.`,
      );
    }
  }

  const [matched] = await tx
    .select({ id: bankStatementLines.id })
    .from(bankStatementLines)
    .where(
      or(
        eq(bankStatementLines.matchedVoucherId, v.id),
        eq(bankStatementLines.adjustmentVoucherId, v.id),
      ),
    )
    .limit(1);
  if (matched) {
    throw new LinkedVoucherDeleteError(
      409,
      'CONFLICT',
      'This entry is matched in Bank Reconciliation. Unmatch it in Bank Reconciliation before editing.',
    );
  }
  return { id: v.id, number: v.number, voucherDate: v.voucherDate };
}

export async function deleteLinkedVoucherInTx(tx: Transaction, voucherId: string): Promise<void> {
  const reversalRows = await tx
    .select({ id: vouchers.id })
    .from(vouchers)
    .where(eq(vouchers.reversalOfId, voucherId));
  for (const rev of reversalRows) {
    await assertLinkedVoucherDeletableInTx(tx, rev.id);
  }
  await tx.execute(sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`);
  if (reversalRows.length > 0) {
    await tx.delete(vouchers).where(eq(vouchers.reversalOfId, voucherId));
  }
  await tx.delete(vouchers).where(eq(vouchers.id, voucherId));
}
