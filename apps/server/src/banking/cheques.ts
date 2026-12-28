import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  accountTransfers,
  advanceReturns,
  advanceSettlements,
  attachments,
  bankAccounts,
  customerReceipts,
  employeeAdvances,
  expenseClaims,
  ledgers,
  parties,
  pettyCashEntries,
  pettyCashFunds,
  reimbursementPayments,
  supplierPayments,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildChequeRegister,
  findDuplicateCheques,
  formatDuplicateChequeWarning,
  normalizeChequeNumber,
  partyLabel,
  type ChequeCheckResponse,
  type ChequeDirection,
  type ChequeEntryInput,
  type ChequeRegisterFilter,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { isNotReversedVoucher } from '../vouchers/reversals';
import { requirePermission, withCompany, type Transaction } from '../companies/context';

export interface ChequeRegisterRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const checkQuery = z.object({
  ledgerId: z.string().max(100).default(''),
  chequeNumber: z.string().max(200).default(''),
  direction: z.enum(['issued', 'received']).default('issued'),
  excludeId: z.string().max(100).optional(),
});

const registerQuery = z.object({
  direction: z.enum(['all', 'issued', 'received']).optional(),
  accountId: z.string().max(100).optional(),
  ledgerId: z.string().max(100).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  search: z.string().max(200).optional(),
  duplicatesOnly: z.enum(['true', 'false']).optional(),
});

const fromAccountAlias = alias(bankAccounts, 'chq_trf_from_acc');
const toAccountAlias = alias(bankAccounts, 'chq_trf_to_acc');

/**
 * Loads all cheque-mode instruments across payments, receipts, transfers, employee advances,
 * advance returns, reimbursements, directly settled expense claims, and petty cash entries.
 */
export async function loadCompanyChequeEntriesInTx(
  tx: Transaction,
  companyId: string,
): Promise<ChequeEntryInput[]> {
  const [
    accountRows,
    ledgerRows,
    attachmentRows,
    paymentRows,
    receiptRows,
    transferRows,
    advanceRows,
    advanceReturnRows,
    reimbursementRows,
    claimRows,
    pettyCashRows,
  ] = await Promise.all([
    tx
      .select({
        id: bankAccounts.id,
        ledgerId: bankAccounts.ledgerId,
        name: bankAccounts.name,
      })
      .from(bankAccounts),
    tx.select({ id: ledgers.id, name: ledgers.name }).from(ledgers),
    tx
      .select({
        entityType: attachments.entityType,
        entityId: attachments.entityId,
      })
      .from(attachments)
      .where(inArray(attachments.entityType, ['payment', 'receipt', 'petty_cash'])),
    tx
      .select({
        payment: supplierPayments,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(supplierPayments)
      .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
      .innerJoin(vouchers, eq(vouchers.id, supplierPayments.voucherId))
      .where(
        and(eq(supplierPayments.mode, 'cheque'), isNotReversedVoucher(supplierPayments.voucherId)),
      ),
    tx
      .select({
        receipt: customerReceipts,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(customerReceipts)
      .innerJoin(parties, eq(parties.id, customerReceipts.partyId))
      .innerJoin(vouchers, eq(vouchers.id, customerReceipts.voucherId))
      .where(
        and(eq(customerReceipts.mode, 'cheque'), isNotReversedVoucher(customerReceipts.voucherId)),
      ),
    tx
      .select({
        transfer: accountTransfers,
        fromLedgerId: fromAccountAlias.ledgerId,
        fromAccountName: fromAccountAlias.name,
        toAccountName: toAccountAlias.name,
        voucherNumber: vouchers.number,
      })
      .from(accountTransfers)
      .innerJoin(fromAccountAlias, eq(fromAccountAlias.id, accountTransfers.fromAccountId))
      .innerJoin(toAccountAlias, eq(toAccountAlias.id, accountTransfers.toAccountId))
      .innerJoin(vouchers, eq(vouchers.id, accountTransfers.voucherId))
      .where(
        and(eq(accountTransfers.mode, 'cheque'), isNotReversedVoucher(accountTransfers.voucherId)),
      ),
    tx
      .select({
        advance: employeeAdvances,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(employeeAdvances)
      .innerJoin(parties, eq(parties.id, employeeAdvances.employeeId))
      .innerJoin(vouchers, eq(vouchers.id, employeeAdvances.voucherId))
      .where(eq(employeeAdvances.mode, 'cheque')),
    tx
      .select({
        ret: advanceReturns,
        advanceNumber: employeeAdvances.advanceNumber,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(advanceReturns)
      .innerJoin(employeeAdvances, eq(employeeAdvances.id, advanceReturns.advanceId))
      .innerJoin(parties, eq(parties.id, advanceReturns.employeeId))
      .innerJoin(vouchers, eq(vouchers.id, advanceReturns.voucherId))
      .where(eq(advanceReturns.mode, 'cheque')),
    tx
      .select({
        reimbursement: reimbursementPayments,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(reimbursementPayments)
      .innerJoin(parties, eq(parties.id, reimbursementPayments.employeeId))
      .innerJoin(vouchers, eq(vouchers.id, reimbursementPayments.voucherId))
      .where(eq(reimbursementPayments.mode, 'cheque')),
    tx
      .select({
        claim: expenseClaims,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(expenseClaims)
      .innerJoin(parties, eq(parties.id, expenseClaims.employeeId))
      .leftJoin(vouchers, eq(vouchers.id, expenseClaims.settlementVoucherId))
      .where(
        and(
          eq(expenseClaims.settlementMode, 'cheque'),
          isNotNull(expenseClaims.settledFromLedgerId),
        ),
      ),
    tx
      .select({
        entry: pettyCashEntries,
        fundName: pettyCashFunds.name,
        fundLedgerId: pettyCashFunds.ledgerId,
        partyCode: parties.code,
        partyName: parties.name,
        voucherNumber: vouchers.number,
      })
      .from(pettyCashEntries)
      .innerJoin(pettyCashFunds, eq(pettyCashFunds.id, pettyCashEntries.fundId))
      .leftJoin(parties, eq(parties.id, pettyCashEntries.partyId))
      .innerJoin(vouchers, eq(vouchers.id, pettyCashEntries.voucherId))
      .where(eq(pettyCashEntries.mode, 'cheque')),
  ]);

  const accountByLedger = new Map(
    accountRows.map((row) => [row.ledgerId, { id: row.id, name: row.name }]),
  );
  const ledgerNameById = new Map(ledgerRows.map((row) => [row.id, row.name]));
  const attachmentCountByKey = new Map<string, number>();
  for (const row of attachmentRows) {
    const key = `${row.entityType}:${row.entityId}`;
    attachmentCountByKey.set(key, (attachmentCountByKey.get(key) ?? 0) + 1);
  }

  const reimbursementVoucherIds = new Set(reimbursementRows.map((r) => r.reimbursement.voucherId));
  const claimIds = claimRows.map((r) => r.claim.id);
  const appliedRows =
    claimIds.length > 0
      ? await tx
          .select({
            claimId: advanceSettlements.claimId,
            appliedPaise: advanceSettlements.appliedPaise,
          })
          .from(advanceSettlements)
          .where(inArray(advanceSettlements.claimId, claimIds))
      : [];
  const appliedByClaim = new Map(appliedRows.map((row) => [row.claimId, row.appliedPaise]));

  const entries: ChequeEntryInput[] = [];

  for (const row of paymentRows) {
    const ledgerId = row.payment.paidFromLedgerId;
    const account = accountByLedger.get(ledgerId);
    entries.push({
      id: row.payment.id,
      sourceType: 'supplier_payment',
      direction: 'issued',
      chequeNumber: row.payment.reference,
      paymentDate: row.payment.paymentDate,
      chequeDate: row.payment.chequeDate,
      bankReference: row.payment.bankReference,
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.payment.partyId,
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      documentNumber: row.voucherNumber ?? row.payment.id,
      documentId: row.payment.id,
      documentPath: `/c/${companyId}/payments/${row.payment.id}`,
      voucherId: row.payment.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.payment.amountPaise,
      attachmentCount: attachmentCountByKey.get(`payment:${row.payment.id}`) ?? 0,
      narration: row.payment.narration,
    });
  }

  for (const row of receiptRows) {
    const ledgerId = row.receipt.receivedIntoLedgerId;
    const account = accountByLedger.get(ledgerId);
    entries.push({
      id: row.receipt.id,
      sourceType: 'customer_receipt',
      direction: 'received',
      chequeNumber: row.receipt.reference,
      paymentDate: row.receipt.receiptDate,
      chequeDate: row.receipt.chequeDate,
      bankReference: row.receipt.bankReference,
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.receipt.partyId,
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      documentNumber: row.voucherNumber ?? row.receipt.id,
      documentId: row.receipt.id,
      documentPath: `/c/${companyId}/receipts/${row.receipt.id}`,
      voucherId: row.receipt.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.receipt.amountPaise,
      attachmentCount: attachmentCountByKey.get(`receipt:${row.receipt.id}`) ?? 0,
      narration: row.receipt.narration,
    });
  }

  for (const row of transferRows) {
    const ledgerId = row.fromLedgerId;
    entries.push({
      id: row.transfer.id,
      sourceType: 'account_transfer',
      direction: 'issued',
      chequeNumber: row.transfer.reference,
      paymentDate: row.transfer.transferDate,
      chequeDate: row.transfer.chequeDate,
      bankReference: row.transfer.bankReference,
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? row.fromAccountName,
      accountId: row.transfer.fromAccountId,
      accountName: row.fromAccountName,
      partyId: null,
      partyName: `To ${row.toAccountName}`,
      documentNumber: row.transfer.transferNumber,
      documentId: row.transfer.id,
      documentPath: `/c/${companyId}/vouchers/${row.transfer.voucherId}`,
      voucherId: row.transfer.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.transfer.amountPaise,
      attachmentCount: 0,
      narration: row.transfer.narration,
    });
  }

  for (const row of advanceRows) {
    const ledgerId = row.advance.paidFromLedgerId;
    const account = accountByLedger.get(ledgerId);
    entries.push({
      id: row.advance.id,
      sourceType: 'employee_advance',
      direction: 'issued',
      chequeNumber: row.advance.reference,
      paymentDate: row.advance.advanceDate,
      chequeDate: null,
      bankReference: '',
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.advance.employeeId,
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      documentNumber: row.advance.advanceNumber,
      documentId: row.advance.id,
      documentPath: `/c/${companyId}/employee-advances/${row.advance.id}`,
      voucherId: row.advance.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.advance.amountPaise,
      attachmentCount: 0,
      narration: row.advance.narration || row.advance.purpose,
    });
  }

  for (const row of advanceReturnRows) {
    const ledgerId = row.ret.depositedToLedgerId;
    const account = accountByLedger.get(ledgerId);
    entries.push({
      id: row.ret.id,
      sourceType: 'advance_return',
      direction: 'received',
      chequeNumber: row.ret.reference,
      paymentDate: row.ret.returnDate,
      chequeDate: null,
      bankReference: '',
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.ret.employeeId,
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      documentNumber: `${row.advanceNumber} return`,
      documentId: row.ret.advanceId,
      documentPath: `/c/${companyId}/employee-advances/${row.ret.advanceId}`,
      voucherId: row.ret.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.ret.amountPaise,
      attachmentCount: 0,
      narration: row.ret.narration,
    });
  }

  for (const row of reimbursementRows) {
    const ledgerId = row.reimbursement.paidFromLedgerId;
    const account = accountByLedger.get(ledgerId);
    entries.push({
      id: row.reimbursement.id,
      sourceType: 'reimbursement_payment',
      direction: 'issued',
      chequeNumber: row.reimbursement.reference,
      paymentDate: row.reimbursement.paymentDate,
      chequeDate: null,
      bankReference: '',
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.reimbursement.employeeId,
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      documentNumber: row.reimbursement.reimbursementNumber,
      documentId: row.reimbursement.id,
      documentPath: `/c/${companyId}/reimbursements/${row.reimbursement.id}`,
      voucherId: row.reimbursement.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.reimbursement.amountPaise,
      attachmentCount: 0,
      narration: row.reimbursement.narration,
    });
  }

  for (const row of claimRows) {
    const ledgerId = row.claim.settledFromLedgerId;
    if (!ledgerId) continue;
    // Skip claims already represented by a reimbursement_payments row for the same settlement voucher.
    if (
      row.claim.settlementVoucherId &&
      reimbursementVoucherIds.has(row.claim.settlementVoucherId)
    ) {
      continue;
    }
    const account = accountByLedger.get(ledgerId);
    const amountPaise = Math.max(0, row.claim.totalPaise - (appliedByClaim.get(row.claim.id) ?? 0));
    if (amountPaise <= 0) continue;
    entries.push({
      id: row.claim.id,
      sourceType: 'expense_claim',
      direction: 'issued',
      chequeNumber: row.claim.settlementReference,
      paymentDate: row.claim.settlementDate ?? row.claim.toDate,
      chequeDate: null,
      bankReference: '',
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.claim.employeeId,
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      documentNumber: row.claim.claimNumber,
      documentId: row.claim.id,
      documentPath: `/c/${companyId}/claims/${row.claim.id}`,
      voucherId: row.claim.settlementVoucherId ?? row.claim.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise,
      attachmentCount: 0,
      narration: row.claim.narration || row.claim.purpose,
    });
  }

  for (const row of pettyCashRows) {
    const ledgerId =
      row.entry.entryType === 'expense'
        ? row.fundLedgerId
        : (row.entry.sourceLedgerId ?? row.fundLedgerId);
    const account = accountByLedger.get(ledgerId);
    const partyName =
      row.partyCode && row.partyName
        ? partyLabel({ code: row.partyCode, name: row.partyName })
        : row.entry.payeeName || row.fundName;
    entries.push({
      id: row.entry.id,
      sourceType: 'petty_cash',
      direction: 'issued',
      chequeNumber: row.entry.reference,
      paymentDate: row.entry.entryDate,
      chequeDate: null,
      bankReference: '',
      ledgerId,
      ledgerName: ledgerNameById.get(ledgerId) ?? '',
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
      partyId: row.entry.partyId ?? null,
      partyName,
      documentNumber: row.entry.entryNumber,
      documentId: row.entry.fundId,
      documentPath: `/c/${companyId}/petty-cash/${row.entry.fundId}`,
      voucherId: row.entry.voucherId,
      voucherNumber: row.voucherNumber,
      amountPaise: row.entry.amountPaise,
      attachmentCount: attachmentCountByKey.get(`petty_cash:${row.entry.id}`) ?? 0,
      narration: row.entry.narration || row.entry.description,
    });
  }

  return entries;
}

export async function checkDuplicateChequeInTx(
  tx: Transaction,
  companyId: string,
  params: {
    ledgerId: string;
    chequeNumber: string;
    direction: ChequeDirection;
    excludeId?: string;
  },
): Promise<ChequeCheckResponse> {
  const normalizedChequeNumber = normalizeChequeNumber(params.chequeNumber);
  if (!normalizedChequeNumber || !params.ledgerId) {
    return { duplicate: false, normalizedChequeNumber, matches: [] };
  }
  const entries = await loadCompanyChequeEntriesInTx(tx, companyId);
  const matches = findDuplicateCheques(params, entries);
  return {
    duplicate: matches.length > 0,
    normalizedChequeNumber,
    matches,
  };
}

export async function duplicateChequeWarningsInTx(
  tx: Transaction,
  companyId: string,
  params: {
    ledgerId: string;
    chequeNumber: string;
    direction: ChequeDirection;
    excludeId?: string;
  },
): Promise<string[]> {
  const result = await checkDuplicateChequeInTx(tx, companyId, params);
  if (!result.duplicate) return [];
  const warning = formatDuplicateChequeWarning(params.chequeNumber, result.matches);
  return warning ? [warning] : [];
}

export function registerChequeRegisterRoutes(
  app: FastifyInstance,
  options: ChequeRegisterRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/banking/cheques/check', allowed('view'), async (request, reply) => {
    const parsed = checkQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the cheque lookup parameters.',
      } satisfies ApiErrorBody);
    }
    const uuid = z.uuid();
    const ledgerId = parsed.data.ledgerId.trim();
    const chequeNumber = parsed.data.chequeNumber;
    const excludeId = parsed.data.excludeId?.trim() || undefined;
    if (!ledgerId || !normalizeChequeNumber(chequeNumber)) {
      return {
        duplicate: false,
        normalizedChequeNumber: normalizeChequeNumber(chequeNumber),
        matches: [],
      } satisfies ChequeCheckResponse;
    }
    if (!uuid.safeParse(ledgerId).success || (excludeId && !uuid.safeParse(excludeId).success)) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Invalid ledger or record identifier.',
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, (tx) =>
      checkDuplicateChequeInTx(tx, request.company!.id, {
        ledgerId,
        chequeNumber,
        direction: parsed.data.direction,
        excludeId,
      }),
    );
  });

  app.get('/c/:companyId/banking/cheques', allowed('view'), async (request, reply) => {
    const parsed = registerQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the cheque register filter parameters.',
      } satisfies ApiErrorBody);
    }
    const uuid = z.uuid();
    const accountId = parsed.data.accountId?.trim() || null;
    const ledgerId = parsed.data.ledgerId?.trim() || null;
    if (
      (accountId && !uuid.safeParse(accountId).success) ||
      (ledgerId && !uuid.safeParse(ledgerId).success)
    ) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Invalid account or ledger filter.',
      } satisfies ApiErrorBody);
    }
    const filter: ChequeRegisterFilter = {
      direction: parsed.data.direction ?? 'all',
      accountId,
      ledgerId,
      fromDate: parsed.data.fromDate ?? null,
      toDate: parsed.data.toDate ?? null,
      search: parsed.data.search ?? null,
      duplicatesOnly: parsed.data.duplicatesOnly === 'true',
    };
    return withCompany(db, request.company!.id, async (tx) => {
      const entries = await loadCompanyChequeEntriesInTx(tx, request.company!.id);
      return buildChequeRegister(entries, filter);
    });
  });
}
