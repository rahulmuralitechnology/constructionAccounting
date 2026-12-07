import { and, eq, gte, inArray, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { bills, clientBills, customerReceipts, editRequests, projects, vouchers } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import type { CompanyRole } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

const lockedBody = (number: string): ApiErrorBody => ({
  code: 'CONFLICT',
  message: `This is already on client bill ${number}. Request edit on that bill; once the Owner approves, you can change it.`,
});

/** Bills the Owner has approved an edit for are unlocked until the bill is updated. */
const notUnlocked = (tx: Transaction) =>
  notExists(
    tx
      .select({ one: sql`1` })
      .from(editRequests)
      .where(
        and(
          eq(editRequests.documentType, 'client_bill'),
          eq(editRequests.documentId, clientBills.id),
          eq(editRequests.status, 'approved'),
        ),
      ),
  );

const covers = (date: string) =>
  and(lte(clientBills.periodFrom, date), gte(clientBills.periodTo, date));

/** Why site work on this date may not be added, changed or removed (null if it may). */
export async function findWorkBillLockInTx(
  tx: Transaction,
  role: CompanyRole | null,
  projectId: string,
  date: string,
): Promise<ApiErrorBody | null> {
  if (role === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [bill] = await tx
    .select({ number: clientBills.number })
    .from(clientBills)
    .innerJoin(projects, eq(projects.id, projectId))
    .where(
      and(
        or(
          eq(clientBills.projectId, projectId),
          and(isNull(clientBills.projectId), eq(clientBills.partyId, projects.clientId)),
        ),
        covers(date),
        notUnlocked(tx),
      ),
    )
    .limit(1);
  return bill ? lockedBody(bill.number) : null;
}

/** The same for money received from a client. */
export async function findReceiptBillLockInTx(
  tx: Transaction,
  role: CompanyRole | null,
  receipt: { partyId: string; projectId: string | null; date: string },
): Promise<ApiErrorBody | null> {
  if (role === null) return null;
  const [bill] = await tx
    .select({ number: clientBills.number })
    .from(clientBills)
    .where(
      and(
        eq(clientBills.partyId, receipt.partyId),
        receipt.projectId
          ? or(isNull(clientBills.projectId), eq(clientBills.projectId, receipt.projectId))
          : isNull(clientBills.projectId),
        covers(receipt.date),
        notUnlocked(tx),
      ),
    )
    .limit(1);
  return bill ? lockedBody(bill.number) : null;
}

/** Reversing a receipt's voucher takes the receipt off the client's bill. */
export async function findVoucherBillLockInTx(
  tx: Transaction,
  role: CompanyRole | null,
  voucherId: string,
): Promise<ApiErrorBody | null> {
  if (role === null) return null;
  const [receipt] = await tx
    .select()
    .from(customerReceipts)
    .where(eq(customerReceipts.voucherId, voucherId));
  return receipt
    ? findReceiptBillLockInTx(tx, role, {
        partyId: receipt.partyId,
        projectId: receipt.projectId,
        date: receipt.receiptDate,
      })
    : null;
}

/**
 * Work already credited to a contractor must match that bill, so the bill has to be cancelled or
 * reversed before the work entry changes.
 */
export async function findCreditedBillBlockInTx(
  tx: Transaction,
  billId: string | null,
): Promise<ApiErrorBody | null> {
  if (!billId) return null;
  const [bill] = await tx
    .select({ number: bills.supplierInvoiceNumber, status: bills.status, voucherId: bills.voucherId })
    .from(bills)
    .where(eq(bills.id, billId));
  if (!bill || bill.status === 'rejected') return null;
  if (bill.voucherId) {
    const [reversal] = await tx
      .select({ id: vouchers.id })
      .from(vouchers)
      .where(and(eq(vouchers.reversalOfId, bill.voucherId), inArray(vouchers.status, ['posted'])));
    if (reversal) return null;
  }
  return {
    code: 'CONFLICT',
    message: `This is credited on contractor bill ${bill.number}. Cancel or reverse that bill first.`,
  };
}
