import { eq, inArray, or } from 'drizzle-orm';
import {
  accountTransfers,
  advanceReturns,
  advanceSettlements,
  bankStatementLines,
  bills,
  creditNotes,
  customerReceipts,
  debitNotes,
  employeeAdvances,
  expenseClaims,
  financialYears,
  intercompanyTransactions,
  invoices,
  officeExpenses,
  partyNettings,
  payableRetentionReleases,
  pettyCashEntries,
  pettyCashReconciliations,
  reimbursementPayments,
  retentionReleases,
  supplierPayments,
  vouchers,
} from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { VoucherSourceDocument } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import {
  BillError,
  deleteBillInTx,
  deleteDebitNoteInTx,
  deletePayableRetentionReleaseInTx,
} from '../bills/routes';
import {
  deleteCreditNoteInTx,
  deleteInvoiceInTx,
  deleteRetentionReleaseInTx,
  InvoiceError,
} from '../invoices/routes';
import { deleteExpenseInTx, ExpenseError } from '../expenses/routes';
import { ClaimError, deleteClaimInTx } from '../claims/routes';
import { deleteNettingInTx } from '../netting/routes';
import { deletePaymentInTx } from '../payments/routes';
import { deleteReceiptInTx } from '../receipts/routes';
import {
  deleteAdvanceReturnInTx,
  deleteAdvanceSettlementInTx,
  deleteEmployeeAdvanceInTx,
} from '../advances/routes';
import { deleteReimbursementInTx } from '../reimbursements/routes';
import { deletePettyCashEntryInTx } from '../petty-cash/routes';
import { deleteAccountTransferInTx } from '../banking/transfers';
import { PeriodBillLockError } from '../projects/period-lock';
import {
  assertLinkedVoucherDeletableInTx,
  deleteLinkedVoucherInTx,
  LinkedVoucherDeleteError,
} from './reversals';
import { recordAudit } from '../audit/audit';
import { deleteDraftVoucherInTx, PostingError } from './routes';

/**
 * Resolves originating sub-ledger documents for a batch of voucher IDs in parallel.
 */
export async function resolveVoucherSourcesBatchInTx(
  tx: Transaction,
  companyId: string,
  voucherIds: readonly string[],
): Promise<Map<string, VoucherSourceDocument>> {
  const result = new Map<string, VoucherSourceDocument>();
  const uniqueIds = [...new Set(voucherIds.filter(Boolean))];
  if (uniqueIds.length === 0) return result;

  const base = `/c/${companyId}`;
  const [
    billRows,
    debitNoteRows,
    invoiceRows,
    creditNoteRows,
    retentionRows,
    payableRetentionRows,
    paymentRows,
    receiptRows,
    expenseRows,
    claimRows,
    advanceRows,
    advSettlementRows,
    advReturnRows,
    reimbursementRows,
    pettyEntryRows,
    pettyReconRows,
    nettingRows,
    transferRows,
    icRows,
    fyRows,
    bankReconRows,
  ] = await Promise.all([
    tx
      .select({
        id: bills.id,
        voucherId: bills.voucherId,
        number: bills.supplierInvoiceNumber,
      })
      .from(bills)
      .where(inArray(bills.voucherId, uniqueIds)),
    tx
      .select({ id: debitNotes.id, billId: debitNotes.billId, voucherId: debitNotes.voucherId })
      .from(debitNotes)
      .where(inArray(debitNotes.voucherId, uniqueIds)),
    tx
      .select({ id: invoices.id, voucherId: invoices.voucherId, number: invoices.invoiceNumber })
      .from(invoices)
      .where(inArray(invoices.voucherId, uniqueIds)),
    tx
      .select({
        id: creditNotes.id,
        invoiceId: creditNotes.invoiceId,
        voucherId: creditNotes.voucherId,
        number: creditNotes.creditNoteNumber,
      })
      .from(creditNotes)
      .where(inArray(creditNotes.voucherId, uniqueIds)),
    tx
      .select({
        id: retentionReleases.id,
        invoiceId: retentionReleases.invoiceId,
        voucherId: retentionReleases.voucherId,
        number: retentionReleases.releaseNumber,
      })
      .from(retentionReleases)
      .where(inArray(retentionReleases.voucherId, uniqueIds)),
    tx
      .select({
        id: payableRetentionReleases.id,
        billId: payableRetentionReleases.billId,
        voucherId: payableRetentionReleases.voucherId,
      })
      .from(payableRetentionReleases)
      .where(inArray(payableRetentionReleases.voucherId, uniqueIds)),
    tx
      .select({
        id: supplierPayments.id,
        voucherId: supplierPayments.voucherId,
        paymentDate: supplierPayments.paymentDate,
      })
      .from(supplierPayments)
      .where(inArray(supplierPayments.voucherId, uniqueIds)),
    tx
      .select({
        id: customerReceipts.id,
        voucherId: customerReceipts.voucherId,
        receiptDate: customerReceipts.receiptDate,
      })
      .from(customerReceipts)
      .where(inArray(customerReceipts.voucherId, uniqueIds)),
    tx
      .select({
        id: officeExpenses.id,
        voucherId: officeExpenses.voucherId,
        number: officeExpenses.expenseNumber,
      })
      .from(officeExpenses)
      .where(inArray(officeExpenses.voucherId, uniqueIds)),
    tx
      .select({
        id: expenseClaims.id,
        voucherId: expenseClaims.voucherId,
        number: expenseClaims.claimNumber,
      })
      .from(expenseClaims)
      .where(inArray(expenseClaims.voucherId, uniqueIds)),
    tx
      .select({
        id: employeeAdvances.id,
        voucherId: employeeAdvances.voucherId,
        number: employeeAdvances.advanceNumber,
      })
      .from(employeeAdvances)
      .where(inArray(employeeAdvances.voucherId, uniqueIds)),
    tx
      .select({
        id: advanceSettlements.id,
        advanceId: advanceSettlements.advanceId,
        voucherId: advanceSettlements.voucherId,
      })
      .from(advanceSettlements)
      .where(inArray(advanceSettlements.voucherId, uniqueIds)),
    tx
      .select({
        id: advanceReturns.id,
        advanceId: advanceReturns.advanceId,
        voucherId: advanceReturns.voucherId,
      })
      .from(advanceReturns)
      .where(inArray(advanceReturns.voucherId, uniqueIds)),
    tx
      .select({
        id: reimbursementPayments.id,
        voucherId: reimbursementPayments.voucherId,
        number: reimbursementPayments.reimbursementNumber,
      })
      .from(reimbursementPayments)
      .where(inArray(reimbursementPayments.voucherId, uniqueIds)),
    tx
      .select({
        id: pettyCashEntries.id,
        fundId: pettyCashEntries.fundId,
        voucherId: pettyCashEntries.voucherId,
        number: pettyCashEntries.entryNumber,
      })
      .from(pettyCashEntries)
      .where(inArray(pettyCashEntries.voucherId, uniqueIds)),
    tx
      .select({
        id: pettyCashReconciliations.id,
        fundId: pettyCashReconciliations.fundId,
        voucherId: pettyCashReconciliations.voucherId,
        number: pettyCashReconciliations.reconciliationNumber,
      })
      .from(pettyCashReconciliations)
      .where(inArray(pettyCashReconciliations.voucherId, uniqueIds)),
    tx
      .select({
        id: partyNettings.id,
        voucherId: partyNettings.voucherId,
        number: partyNettings.nettingNumber,
      })
      .from(partyNettings)
      .where(inArray(partyNettings.voucherId, uniqueIds)),
    tx
      .select({
        id: accountTransfers.id,
        fromAccountId: accountTransfers.fromAccountId,
        voucherId: accountTransfers.voucherId,
        number: accountTransfers.transferNumber,
      })
      .from(accountTransfers)
      .where(inArray(accountTransfers.voucherId, uniqueIds)),
    tx
      .select({
        id: intercompanyTransactions.id,
        sourceVoucherId: intercompanyTransactions.sourceVoucherId,
        targetVoucherId: intercompanyTransactions.targetVoucherId,
        number: intercompanyTransactions.documentNumber,
      })
      .from(intercompanyTransactions)
      .where(
        or(
          inArray(intercompanyTransactions.sourceVoucherId, uniqueIds),
          inArray(intercompanyTransactions.targetVoucherId, uniqueIds),
        ),
      ),
    tx
      .select({
        id: financialYears.id,
        label: financialYears.label,
        closingVoucherId: financialYears.closingVoucherId,
      })
      .from(financialYears)
      .where(inArray(financialYears.closingVoucherId, uniqueIds)),
    tx
      .select({
        id: bankStatementLines.id,
        adjustmentVoucherId: bankStatementLines.adjustmentVoucherId,
      })
      .from(bankStatementLines)
      .where(inArray(bankStatementLines.adjustmentVoucherId, uniqueIds)),
  ]);

  for (const r of billRows) {
    if (!r.voucherId) continue;
    result.set(r.voucherId, {
      kind: 'bill',
      id: r.id,
      label: `Purchase bill ${r.number}`,
      viewPath: `${base}/bills/${r.id}`,
      editPath: `${base}/bills/${r.id}/edit`,
      deletable: true,
    });
  }
  for (const r of debitNoteRows) {
    result.set(r.voucherId, {
      kind: 'debit_note',
      id: r.id,
      parentId: r.billId,
      label: 'Debit note',
      viewPath: `${base}/bills/${r.billId}`,
      editPath: null,
      deletable: true,
    });
  }
  for (const r of invoiceRows) {
    if (!r.voucherId) continue;
    result.set(r.voucherId, {
      kind: 'invoice',
      id: r.id,
      label: `Invoice ${r.number}`,
      viewPath: `${base}/invoices/${r.id}`,
      editPath: `${base}/invoices/${r.id}/edit`,
      deletable: true,
    });
  }
  for (const r of creditNoteRows) {
    result.set(r.voucherId, {
      kind: 'credit_note',
      id: r.id,
      parentId: r.invoiceId,
      label: `Credit note ${r.number}`,
      viewPath: `${base}/invoices/${r.invoiceId}`,
      editPath: null,
      deletable: true,
    });
  }
  for (const r of retentionRows) {
    result.set(r.voucherId, {
      kind: 'retention_release',
      id: r.id,
      parentId: r.invoiceId,
      label: `Retention release ${r.number}`,
      viewPath: `${base}/invoices/${r.invoiceId}`,
      editPath: null,
      deletable: true,
    });
  }
  for (const r of payableRetentionRows) {
    result.set(r.voucherId, {
      kind: 'payable_retention_release',
      id: r.id,
      parentId: r.billId,
      label: 'Payable retention release',
      viewPath: `${base}/bills/${r.billId}`,
      editPath: null,
      deletable: true,
    });
  }
  for (const r of paymentRows) {
    result.set(r.voucherId, {
      kind: 'payment',
      id: r.id,
      label: `Supplier payment (${r.paymentDate})`,
      viewPath: `${base}/payments/${r.id}`,
      editPath: `${base}/payments/${r.id}`,
      deletable: true,
    });
  }
  for (const r of receiptRows) {
    result.set(r.voucherId, {
      kind: 'receipt',
      id: r.id,
      label: `Customer receipt (${r.receiptDate})`,
      viewPath: `${base}/receipts/${r.id}`,
      editPath: `${base}/receipts/${r.id}`,
      deletable: true,
    });
  }
  for (const r of expenseRows) {
    if (!r.voucherId) continue;
    result.set(r.voucherId, {
      kind: 'expense',
      id: r.id,
      label: `Office expense ${r.number}`,
      viewPath: `${base}/expenses/${r.id}`,
      editPath: `${base}/expenses/${r.id}/edit`,
      deletable: true,
    });
  }
  for (const r of claimRows) {
    if (!r.voucherId) continue;
    result.set(r.voucherId, {
      kind: 'claim',
      id: r.id,
      label: `TA/DA claim ${r.number}`,
      viewPath: `${base}/claims/${r.id}`,
      editPath: `${base}/claims/${r.id}/edit`,
      deletable: true,
    });
  }
  for (const r of advanceRows) {
    result.set(r.voucherId, {
      kind: 'advance',
      id: r.id,
      label: `Employee advance ${r.number}`,
      viewPath: `${base}/employee-advances/${r.id}`,
      editPath: `${base}/employee-advances/${r.id}`,
      deletable: true,
    });
  }
  for (const r of advSettlementRows) {
    result.set(r.voucherId, {
      kind: 'advance_settlement',
      id: r.id,
      parentId: r.advanceId,
      label: 'Advance settlement',
      viewPath: `${base}/employee-advances/${r.advanceId}`,
      editPath: null,
      deletable: true,
    });
  }
  for (const r of advReturnRows) {
    result.set(r.voucherId, {
      kind: 'advance_return',
      id: r.id,
      parentId: r.advanceId,
      label: 'Advance return',
      viewPath: `${base}/employee-advances/${r.advanceId}`,
      editPath: null,
      deletable: true,
    });
  }
  for (const r of reimbursementRows) {
    result.set(r.voucherId, {
      kind: 'reimbursement',
      id: r.id,
      label: `Reimbursement ${r.number}`,
      viewPath: `${base}/reimbursements/${r.id}`,
      editPath: `${base}/reimbursements/${r.id}`,
      deletable: true,
    });
  }
  for (const r of pettyEntryRows) {
    result.set(r.voucherId, {
      kind: 'petty_cash_entry',
      id: r.id,
      parentId: r.fundId,
      label: `Petty cash ${r.number}`,
      viewPath: `${base}/petty-cash/${r.fundId}`,
      editPath: `${base}/petty-cash/${r.fundId}`,
      deletable: true,
    });
  }
  for (const r of pettyReconRows) {
    if (!r.voucherId) continue;
    result.set(r.voucherId, {
      kind: 'petty_cash_reconciliation',
      id: r.id,
      parentId: r.fundId,
      label: `Petty cash reconciliation ${r.number}`,
      viewPath: `${base}/petty-cash/${r.fundId}`,
      editPath: null,
      deletable: false,
    });
  }
  for (const r of nettingRows) {
    if (!r.voucherId) continue;
    result.set(r.voucherId, {
      kind: 'netting',
      id: r.id,
      label: `Party netting ${r.number}`,
      viewPath: `${base}/netting/${r.id}`,
      editPath: `${base}/netting/${r.id}/edit`,
      deletable: true,
    });
  }
  for (const r of transferRows) {
    result.set(r.voucherId, {
      kind: 'account_transfer',
      id: r.id,
      parentId: r.fromAccountId,
      label: `Account transfer ${r.number}`,
      viewPath: `${base}/banking/accounts/${r.fromAccountId}`,
      editPath: `${base}/banking/accounts/${r.fromAccountId}`,
      deletable: true,
    });
  }
  for (const r of icRows) {
    const doc: VoucherSourceDocument = {
      kind: 'intercompany',
      id: r.id,
      label: `Inter-company ${r.number}`,
      viewPath: '/group/inter-company',
      editPath: '/group/inter-company',
      deletable: false,
    };
    if (r.sourceVoucherId && uniqueIds.includes(r.sourceVoucherId)) {
      result.set(r.sourceVoucherId, doc);
    }
    if (r.targetVoucherId && uniqueIds.includes(r.targetVoucherId)) {
      result.set(r.targetVoucherId, doc);
    }
  }
  for (const r of fyRows) {
    if (!r.closingVoucherId) continue;
    result.set(r.closingVoucherId, {
      kind: 'year_close',
      id: r.id,
      label: `Year-end closing (${r.label})`,
      viewPath: `${base}/financial-years`,
      editPath: null,
      deletable: false,
    });
  }
  for (const r of bankReconRows) {
    if (!r.adjustmentVoucherId) continue;
    result.set(r.adjustmentVoucherId, {
      kind: 'bank_reconciliation',
      id: r.id,
      label: 'Bank reconciliation adjustment',
      viewPath: `${base}/banking/reconciliation`,
      editPath: null,
      deletable: false,
    });
  }

  return result;
}

export async function resolveVoucherSourceInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
): Promise<VoucherSourceDocument | null> {
  const map = await resolveVoucherSourcesBatchInTx(tx, companyId, [voucherId]);
  return map.get(voucherId) ?? null;
}

function rethrowAsPostingError(err: unknown): never {
  if (err instanceof BillError) {
    throw new PostingError(err.status, err.body.code, err.body.message);
  }
  if (err instanceof InvoiceError) {
    throw new PostingError(err.status, err.body.code, err.body.message);
  }
  if (err instanceof ExpenseError) {
    throw new PostingError(err.status, err.body.code, err.body.message);
  }
  if (err instanceof ClaimError) {
    throw new PostingError(err.status, err.body.code, err.body.message);
  }
  if (err instanceof PeriodBillLockError) {
    throw new PostingError(err.status, err.body.code, err.body.message);
  }
  if (err instanceof LinkedVoucherDeleteError) {
    throw new PostingError(err.status, err.code, err.message);
  }
  throw err;
}

/**
 * Dynamically deletes the originating sub-ledger document (and its voucher + any reversal)
 * for any deletable posted voucher inside the caller's transaction.
 */
export async function deleteSourceDocumentForVoucherInTx(
  tx: Transaction,
  companyId: string,
  voucherId: string,
  actor: AuthUser,
): Promise<void> {
  const [target] = await tx
    .select({ id: vouchers.id, reversalOfId: vouchers.reversalOfId })
    .from(vouchers)
    .where(eq(vouchers.id, voucherId))
    .for('update');
  if (!target) throw new PostingError(404, 'NOT_FOUND', 'Voucher not found.');

  // If this is a reversal voucher, delete the original voucher & document so both disappear atomically.
  const effectiveVoucherId = target.reversalOfId ?? target.id;
  const source = await resolveVoucherSourceInTx(tx, companyId, effectiveVoucherId);

  try {
    if (!source) {
      if (!target.reversalOfId) {
        await deleteDraftVoucherInTx(tx, companyId, target.id, actor);
        return;
      }
      await assertLinkedVoucherDeletableInTx(tx, effectiveVoucherId);
      await deleteLinkedVoucherInTx(tx, effectiveVoucherId);
      await recordAudit(tx, {
        companyId,
        entityType: 'voucher',
        entityId: effectiveVoucherId,
        action: 'delete',
        actor,
        summary: `Deleted standalone posted voucher ${effectiveVoucherId} and its reversal voucher`,
      });
      return;
    }

    switch (source.kind) {
      case 'bill':
        await deleteBillInTx(tx, companyId, source.id, actor);
        return;
      case 'debit_note':
        await deleteDebitNoteInTx(tx, companyId, source.id, actor, source.parentId ?? undefined);
        return;
      case 'payable_retention_release':
        await deletePayableRetentionReleaseInTx(
          tx,
          companyId,
          source.id,
          actor,
          source.parentId ?? undefined,
        );
        return;
      case 'invoice':
        await deleteInvoiceInTx(tx, companyId, source.id, actor);
        return;
      case 'credit_note':
        await deleteCreditNoteInTx(tx, companyId, source.id, actor, source.parentId ?? undefined);
        return;
      case 'retention_release':
        await deleteRetentionReleaseInTx(
          tx,
          companyId,
          source.id,
          actor,
          source.parentId ?? undefined,
        );
        return;
      case 'expense':
        await deleteExpenseInTx(tx, companyId, source.id, actor);
        return;
      case 'claim':
        await deleteClaimInTx(tx, companyId, source.id, actor);
        return;
      case 'netting':
        await deleteNettingInTx(tx, companyId, source.id, actor);
        return;
      case 'payment':
        await deletePaymentInTx(tx, companyId, source.id, actor);
        return;
      case 'receipt':
        await deleteReceiptInTx(tx, companyId, source.id, actor);
        return;
      case 'advance':
        await deleteEmployeeAdvanceInTx(tx, companyId, source.id, actor);
        return;
      case 'advance_settlement':
        await deleteAdvanceSettlementInTx(
          tx,
          companyId,
          source.id,
          actor,
          source.parentId ?? undefined,
        );
        return;
      case 'advance_return':
        await deleteAdvanceReturnInTx(
          tx,
          companyId,
          source.id,
          actor,
          source.parentId ?? undefined,
        );
        return;
      case 'reimbursement':
        await deleteReimbursementInTx(tx, companyId, source.id, actor);
        return;
      case 'petty_cash_entry':
        await deletePettyCashEntryInTx(
          tx,
          companyId,
          source.id,
          actor,
          source.parentId ?? undefined,
        );
        return;
      case 'account_transfer':
        await deleteAccountTransferInTx(tx, companyId, source.id, actor);
        return;
      case 'intercompany':
        throw new PostingError(
          409,
          'VOUCHER_POSTED',
          `This voucher belongs to ${source.label}. Delete it from the Inter-company page so both companies stay balanced.`,
        );
      case 'year_close':
        throw new PostingError(
          409,
          'VOUCHER_POSTED',
          'This is a year-end closing entry. Reopen the financial year from Financial Years instead.',
        );
      case 'bank_reconciliation':
        throw new PostingError(
          409,
          'VOUCHER_POSTED',
          'This adjustment was created by Bank Reconciliation. Undo it from Bank Reconciliation instead.',
        );
      case 'petty_cash_reconciliation':
        throw new PostingError(
          409,
          'VOUCHER_POSTED',
          'This entry belongs to a petty cash reconciliation and cannot be deleted directly.',
        );
    }
  } catch (err) {
    rethrowAsPostingError(err);
  }
}
