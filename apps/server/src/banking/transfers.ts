import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { accountTransfers, bankAccounts, uuidv7, voucherLines, vouchers } from '@ledgerworks/db';
import type { ApiErrorBody, ApiErrorCode, AuthUser } from '@ledgerworks/core';
import {
  accountTransferNarration,
  accountTransferPostingLines,
  formatPaise,
  nextTransferNumber,
  normalizeAccountTransferInput,
  paymentModeLabel,
  validateAccountTransfer,
  type AccountTransfer,
  type AccountTransferInput,
  type PaymentMode,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { duplicateChequeWarningsInTx } from './cheques';
import {
  insertLines,
  postDraft,
  PostingError,
  validateLinesAndDimensionsForPosting,
  validatePeriodAndYearForPosting,
} from '../vouchers/routes';

import {
  assertLinkedVoucherDeletableInTx,
  assertLinkedVoucherEditableInTx,
  deleteLinkedVoucherInTx,
  LinkedVoucherDeleteError,
} from '../vouchers/reversals';
export interface AccountTransferRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const createTransferBody = z.object({
  transferDate: z.string().max(30).default(''),
  fromAccountId: z.string().max(100).default(''),
  toAccountId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  bankReference: z.string().max(200).default(''),
  chequeDate: z.string().max(30).nullable().optional(),
  narration: z.string().max(1000).default(''),
});

class TransferError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const sendError = (
  status: number,
  code: ApiErrorCode,
  message: string,
  fieldErrors?: Record<string, string>,
) => new TransferError(status, { code, message, ...(fieldErrors ? { fieldErrors } : {}) });

const fromAccountAlias = alias(bankAccounts, 'trf_from_account');
const toAccountAlias = alias(bankAccounts, 'trf_to_account');

const transferColumns = {
  transfer: accountTransfers,
  fromAccountName: fromAccountAlias.name,
  fromLedgerId: fromAccountAlias.ledgerId,
  toAccountName: toAccountAlias.name,
  toLedgerId: toAccountAlias.ledgerId,
  voucherNumber: vouchers.number,
};

function toAccountTransfer(row: {
  transfer: typeof accountTransfers.$inferSelect;
  fromAccountName: string;
  fromLedgerId: string;
  toAccountName: string;
  toLedgerId: string;
  voucherNumber: string | null;
}): AccountTransfer {
  return {
    id: row.transfer.id,
    companyId: row.transfer.companyId,
    transferNumber: row.transfer.transferNumber,
    transferDate: row.transfer.transferDate,
    fromAccountId: row.transfer.fromAccountId,
    fromAccountName: row.fromAccountName,
    fromLedgerId: row.fromLedgerId,
    toAccountId: row.transfer.toAccountId,
    toAccountName: row.toAccountName,
    toLedgerId: row.toLedgerId,
    amountPaise: row.transfer.amountPaise,
    mode: row.transfer.mode,
    reference: row.transfer.reference,
    bankReference: row.transfer.bankReference,
    chequeDate: row.transfer.chequeDate,
    narration: row.transfer.narration,
    voucher: { id: row.transfer.voucherId, number: row.voucherNumber },
    createdAt: row.transfer.createdAt.toISOString(),
  };
}

export async function listAccountTransfersInTx(tx: Transaction): Promise<AccountTransfer[]> {
  const rows = await tx
    .select(transferColumns)
    .from(accountTransfers)
    .innerJoin(fromAccountAlias, eq(fromAccountAlias.id, accountTransfers.fromAccountId))
    .innerJoin(toAccountAlias, eq(toAccountAlias.id, accountTransfers.toAccountId))
    .innerJoin(vouchers, eq(vouchers.id, accountTransfers.voucherId))
    .orderBy(
      desc(accountTransfers.transferDate),
      desc(accountTransfers.createdAt),
      desc(accountTransfers.transferNumber),
    );
  return rows.map(toAccountTransfer);
}

export async function loadAccountTransferInTx(
  tx: Transaction,
  transferId: string,
): Promise<AccountTransfer | null> {
  const [row] = await tx
    .select(transferColumns)
    .from(accountTransfers)
    .innerJoin(fromAccountAlias, eq(fromAccountAlias.id, accountTransfers.fromAccountId))
    .innerJoin(toAccountAlias, eq(toAccountAlias.id, accountTransfers.toAccountId))
    .innerJoin(vouchers, eq(vouchers.id, accountTransfers.voucherId))
    .where(eq(accountTransfers.id, transferId));
  return row ? toAccountTransfer(row) : null;
}

export async function deleteAccountTransferInTx(
  tx: Transaction,
  companyId: string,
  transferId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string } | null> {
  const [current] = await tx
    .select()
    .from(accountTransfers)
    .where(eq(accountTransfers.id, transferId))
    .for('update');
  if (!current) return null;
  await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  await tx.delete(accountTransfers).where(eq(accountTransfers.id, current.id));
  await deleteLinkedVoucherInTx(tx, current.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'bank_account',
    entityId: current.fromAccountId,
    action: 'delete',
    actor,
    summary: `Deleted account transfer ${current.transferNumber} (${formatPaise(current.amountPaise)})`,
  });
  return { deleted: true as const, id: current.id };
}

export function registerAccountTransferRoutes(
  app: FastifyInstance,
  options: AccountTransferRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/bank-transfers';

  const fail = (reply: FastifyReply, error: unknown, attemptedVoucherNumber = '') => {
    if (error instanceof TransferError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    if ((error as { cause?: { code?: string; constraint?: string } }).cause?.code === '23505') {
      const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint ?? '';
      if (constraint === 'account_transfers_company_number_key') {
        return reply.code(409).send({
          code: 'CONFLICT',
          message: 'Transfer number collision. Please try again.',
        } satisfies ApiErrorBody);
      }
      if (attemptedVoucherNumber) {
        return reply.code(409).send({
          code: 'DUPLICATE_VOUCHER_NUMBER',
          message: `Voucher number ${attemptedVoucherNumber} is already used. Change the next number in Voucher numbering, then try again.`,
        } satisfies ApiErrorBody);
      }
    }
    throw error;
  };

  app.get(base, allowed('view'), async (request) =>
    withCompany(db, request.company!.id, (tx) => listAccountTransfersInTx(tx)),
  );

  app.post(base, allowed('create'), async (request, reply) => {
    const parsed = createTransferBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the transfer details.',
      } satisfies ApiErrorBody);
    }

    const input = normalizeAccountTransferInput({
      transferDate: parsed.data.transferDate,
      fromAccountId: parsed.data.fromAccountId,
      toAccountId: parsed.data.toAccountId,
      amountPaise: Number.isFinite(parsed.data.amountPaise)
        ? Math.trunc(parsed.data.amountPaise)
        : Number.NaN,
      mode: parsed.data.mode as PaymentMode,
      reference: parsed.data.reference,
      bankReference: parsed.data.bankReference,
      chequeDate: parsed.data.chequeDate?.trim() || null,
      narration: parsed.data.narration,
    } satisfies AccountTransferInput);

    const fieldErrors = validateAccountTransfer({
      ...input,
      chequeDate: parsed.data.chequeDate?.trim() || null,
    });
    const uuid = z.uuid();
    if (!fieldErrors.fromAccountId && !uuid.safeParse(input.fromAccountId).success) {
      fieldErrors.fromAccountId = 'Choose a cash or bank account.';
    }
    if (!fieldErrors.toAccountId && !uuid.safeParse(input.toAccountId).success) {
      fieldErrors.toAccountId = 'Choose a cash or bank account.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      const first =
        fieldErrors.fromAccountId ??
        fieldErrors.toAccountId ??
        fieldErrors.transferDate ??
        fieldErrors.amountPaise ??
        fieldErrors.mode ??
        fieldErrors.reference ??
        Object.values(fieldErrors)[0] ??
        'Check the highlighted fields.';
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: first,
        fieldErrors,
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const attempt = { number: '' };

    try {
      const created = await withCompany(db, companyId, async (tx) => {
        const sortedIds = [input.fromAccountId, input.toAccountId].sort();
        const accountRows = await tx
          .select()
          .from(bankAccounts)
          .where(inArray(bankAccounts.id, sortedIds))
          .orderBy(asc(bankAccounts.id))
          .for('update');

        const fromAccount = accountRows.find((row) => row.id === input.fromAccountId);
        const toAccount = accountRows.find((row) => row.id === input.toAccountId);

        if (!fromAccount) {
          throw sendError(
            400,
            'VALIDATION_FAILED',
            'Choose an active source cash or bank account.',
            { fromAccountId: 'Choose an active source cash or bank account.' },
          );
        }
        if (!toAccount) {
          throw sendError(
            400,
            'VALIDATION_FAILED',
            'Choose an active destination cash or bank account.',
            { toAccountId: 'Choose an active destination cash or bank account.' },
          );
        }
        if (!fromAccount.active) {
          throw sendError(
            409,
            'CONFLICT',
            `${fromAccount.name} is inactive and cannot be used in a transfer.`,
            { fromAccountId: `${fromAccount.name} is inactive and cannot be used in a transfer.` },
          );
        }
        if (!toAccount.active) {
          throw sendError(
            409,
            'CONFLICT',
            `${toAccount.name} is inactive and cannot be used in a transfer.`,
            { toAccountId: `${toAccount.name} is inactive and cannot be used in a transfer.` },
          );
        }
        if (fromAccount.ledgerId === toAccount.ledgerId) {
          throw sendError(
            400,
            'VALIDATION_FAILED',
            'Destination account must be different from the source account.',
            { toAccountId: 'Destination account must be different from the source account.' },
          );
        }

        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`account-transfer-seq:${companyId}`}))`,
        );
        const existingNumbers = await tx
          .select({ transferNumber: accountTransfers.transferNumber })
          .from(accountTransfers);
        const transferNumber = nextTransferNumber(existingNumbers.map((row) => row.transferNumber));

        const voucherId = uuidv7();
        const voucherNarration = accountTransferNarration({
          transferNumber,
          fromAccountName: fromAccount.name,
          toAccountName: toAccount.name,
          reference: input.reference,
          narration: input.narration,
        });

        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'journal',
          status: 'draft',
          voucherDate: input.transferDate,
          narration: voucherNarration,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          accountTransferPostingLines({
            fromLedgerId: fromAccount.ledgerId,
            toLedgerId: toAccount.ledgerId,
            amountPaise: input.amountPaise,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const voucherNumber = await postDraft(tx, draft!, actor, attempt);

        const id = uuidv7();
        await tx.insert(accountTransfers).values({
          id,
          companyId,
          transferNumber,
          transferDate: input.transferDate,
          fromAccountId: fromAccount.id,
          toAccountId: toAccount.id,
          amountPaise: input.amountPaise,
          mode: input.mode,
          reference: input.reference,
          bankReference: input.bankReference ?? '',
          chequeDate: input.mode === 'cheque' ? (input.chequeDate ?? null) : null,
          narration: input.narration ?? '',
          voucherId,
          createdBy: actor.id,
        });

        const how = `${paymentModeLabel(input.mode)} · ${input.reference}${input.bankReference ? ` (bank ref ${input.bankReference})` : ''}`;
        await recordAudit(tx, {
          companyId,
          entityType: 'account_transfer',
          entityId: id,
          action: 'create',
          actor,
          summary: `Transferred ${formatPaise(input.amountPaise)} from ${fromAccount.name} to ${toAccount.name} (${transferNumber}, ${how}, voucher ${voucherNumber})`,
        });

        const loaded = (await loadAccountTransferInTx(tx, id))!;
        const warnings =
          input.mode === 'cheque'
            ? await duplicateChequeWarningsInTx(tx, companyId, {
                ledgerId: fromAccount.ledgerId,
                chequeNumber: input.reference,
                direction: 'issued',
                excludeId: id,
              })
            : [];
        return warnings.length > 0 ? { ...loaded, warnings } : loaded;
      });
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error, attempt.number);
    }
  });

  app.put(`${base}/:transferId`, allowed('edit'), async (request, reply) => {
    const { transferId } = request.params as { transferId: string };
    if (!z.uuid().safeParse(transferId).success) {
      return reply
        .code(404)
        .send({ code: 'NOT_FOUND', message: 'Transfer not found.' } satisfies ApiErrorBody);
    }
    const parsed = createTransferBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the transfer fields.',
      } satisfies ApiErrorBody);
    }
    const input = normalizeAccountTransferInput(parsed.data as AccountTransferInput);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const updated = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(accountTransfers)
          .where(eq(accountTransfers.id, transferId))
          .for('update');
        if (!current) return null;
        await assertLinkedVoucherEditableInTx(tx, current.voucherId, input.transferDate);
        const accounts = await tx
          .select()
          .from(bankAccounts)
          .where(inArray(bankAccounts.id, [input.fromAccountId, input.toAccountId]));
        const fromAcc = accounts.find((a) => a.id === input.fromAccountId);
        const toAcc = accounts.find((a) => a.id === input.toAccountId);
        const fieldErrors = validateAccountTransfer(input);
        if (accounts.length < 2) {
          fieldErrors.fromAccountId =
            fieldErrors.fromAccountId ?? 'Choose valid bank or cash accounts.';
        }
        if (Object.keys(fieldErrors).length > 0) {
          throw sendError(400, 'VALIDATION_FAILED', 'Check the highlighted fields.', fieldErrors);
        }
        await tx
          .update(accountTransfers)
          .set({
            transferDate: input.transferDate,
            fromAccountId: input.fromAccountId,
            toAccountId: input.toAccountId,
            amountPaise: input.amountPaise,
            mode: input.mode as typeof current.mode,
            reference: input.reference,
            bankReference: input.bankReference,
            chequeDate: input.chequeDate ?? null,
            narration: input.narration,
          })
          .where(eq(accountTransfers.id, current.id));
        const [voucher] = await tx
          .select()
          .from(vouchers)
          .where(eq(vouchers.id, current.voucherId));
        if (voucher && fromAcc && toAcc) {
          await validatePeriodAndYearForPosting(
            tx,
            { ...voucher, voucherDate: input.transferDate },
            { system: true },
          );
          await tx.execute(
            sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
          );
          await tx
            .update(vouchers)
            .set({
              voucherDate: input.transferDate,
              narration: accountTransferNarration({
                transferNumber: current.transferNumber,
                fromAccountName: fromAcc.name,
                toAccountName: toAcc.name,
                reference: input.reference,
                narration: input.narration,
              }),
              updatedAt: new Date(),
            })
            .where(eq(vouchers.id, voucher.id));
          await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
          await insertLines(
            tx,
            companyId,
            voucher.id,
            accountTransferPostingLines({
              fromLedgerId: fromAcc.ledgerId,
              toLedgerId: toAcc.ledgerId,
              amountPaise: input.amountPaise,
            }),
          );
          await validateLinesAndDimensionsForPosting(tx, {
            ...voucher,
            voucherDate: input.transferDate,
          });
        }
        await recordAudit(tx, {
          companyId,
          entityType: 'bank_account',
          entityId: input.fromAccountId,
          action: 'edit',
          actor,
          summary: `Edited account transfer ${current.transferNumber} (${formatPaise(input.amountPaise)})`,
        });
        const [row] = await tx
          .select(transferColumns)
          .from(accountTransfers)
          .innerJoin(fromAccountAlias, eq(fromAccountAlias.id, accountTransfers.fromAccountId))
          .innerJoin(toAccountAlias, eq(toAccountAlias.id, accountTransfers.toAccountId))
          .innerJoin(vouchers, eq(vouchers.id, accountTransfers.voucherId))
          .where(eq(accountTransfers.id, current.id));
        return row ? toAccountTransfer(row) : null;
      });
      return (
        updated ??
        reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Transfer not found.' } satisfies ApiErrorBody)
      );
    } catch (error) {
      if (error instanceof LinkedVoucherDeleteError) {
        return reply
          .code(error.status)
          .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });

  app.delete(`${base}/:transferId`, allowed('edit'), async (request, reply) => {
    const { transferId } = request.params as { transferId: string };
    if (!z.uuid().safeParse(transferId).success) {
      return reply
        .code(404)
        .send({ code: 'NOT_FOUND', message: 'Transfer not found.' } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, (tx) =>
        deleteAccountTransferInTx(tx, companyId, transferId, actor),
      );
      return (
        deleted ??
        reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Transfer not found.' } satisfies ApiErrorBody)
      );
    } catch (error) {
      if (error instanceof LinkedVoucherDeleteError) {
        return reply.code(error.status).send({
          code: error.code,
          message: error.message,
        } satisfies ApiErrorBody);
      }
      return fail(reply, error);
    }
  });
}
