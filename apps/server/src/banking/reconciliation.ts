import { inflateRawSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  bankAccounts,
  bankStatementImports,
  bankStatementLines,
  ledgers,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, ApiErrorCode } from '@ledgerworks/core';
import {
  BANK_STATEMENT_FORMAT_LABELS,
  BankStatementParseError,
  MAX_LINE_PAISE,
  buildBankAdjustmentLines,
  buildBankReconciliationReport,
  formatPaise,
  isBankStatementFormat,
  parseBankStatement,
  suggestBankMatches,
  voucherTypeLabel,
  type BankReconciliationView,
  type BankStatementFormat,
  type BankStatementImportSummary,
  type BankStatementLineStatus,
  type BankStatementLineView,
  type PermissionAction,
  type ReconciliationBookLine,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { UPLOAD_BODY_LIMIT } from '../attachments/store';
import { recordAudit } from '../audit/audit';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { insertLines, postDraft, PostingError } from '../vouchers/routes';
import { loadBankAccountInTx, loadLinkedVoucherMeta } from './accounts';

export interface BankReconciliationRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const accountParams = z.object({ accountId: z.uuid() });
const lineParams = z.object({ accountId: z.uuid(), lineId: z.uuid() });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const listQuery = z.object({
  importId: z.uuid().optional(),
  status: z.enum(['unmatched', 'matched', 'adjusted']).optional(),
});

const importBody = z.object({
  format: z.string().max(30).default('generic'),
  fileName: z.string().max(255).default('statement.csv'),
  csvText: z.string().optional(),
  fileBase64: z.string().optional(),
  closingBalancePaise: z.number().nullable().optional(),
});

const matchBody = z.object({
  voucherLineId: z.string().max(100).default(''),
  notes: z.string().max(500).optional(),
});

const adjustBody = z.object({
  contraLedgerId: z.string().max(100).default(''),
  entryDate: isoDate.optional(),
  narration: z.string().max(500).optional(),
});

const ACCOUNT_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Cash or bank account not found.',
};

const LINE_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Statement line not found.',
};

class ReconciliationError extends Error {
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
) => new ReconciliationError(status, { code, message, ...(fieldErrors ? { fieldErrors } : {}) });

const matchedVoucherAlias = alias(vouchers, 'rec_matched_voucher');
const adjustmentVoucherAlias = alias(vouchers, 'rec_adjustment_voucher');

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function decodeBase64Bytes(raw: string): Uint8Array | null {
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned || !BASE64_PATTERN.test(cleaned)) return null;
  return Uint8Array.from(Buffer.from(cleaned, 'base64'));
}

export async function loadBankReconciliationViewInTx(
  tx: Transaction,
  accountId: string,
  options?: { importId?: string; status?: BankStatementLineStatus },
): Promise<BankReconciliationView | null> {
  const account = await loadBankAccountInTx(tx, accountId);
  if (!account) return null;

  const [importRows, statusCountsRows, matchedLineRows, postedBookRows] = await Promise.all([
    tx
      .select()
      .from(bankStatementImports)
      .where(eq(bankStatementImports.bankAccountId, accountId))
      .orderBy(desc(bankStatementImports.importedAt), desc(bankStatementImports.id)),
    tx
      .select({
        importId: bankStatementLines.importId,
        status: bankStatementLines.status,
        count: sql<number>`count(*)::int`,
      })
      .from(bankStatementLines)
      .where(eq(bankStatementLines.bankAccountId, accountId))
      .groupBy(bankStatementLines.importId, bankStatementLines.status),
    tx
      .select({ voucherLineId: bankStatementLines.matchedVoucherLineId })
      .from(bankStatementLines)
      .where(
        and(
          eq(bankStatementLines.bankAccountId, accountId),
          isNotNull(bankStatementLines.matchedVoucherLineId),
        ),
      ),
    tx
      .select({
        voucherLineId: voucherLines.id,
        voucherId: vouchers.id,
        voucherNumber: vouchers.number,
        voucherType: vouchers.type,
        voucherDate: vouchers.voucherDate,
        narration: vouchers.narration,
        debitPaise: voucherLines.debitPaise,
        creditPaise: voucherLines.creditPaise,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .where(and(eq(voucherLines.ledgerId, account.ledgerId), eq(vouchers.status, 'posted')))
      .orderBy(
        desc(vouchers.voucherDate),
        desc(vouchers.postedAt),
        desc(vouchers.createdAt),
        asc(voucherLines.lineNo),
      ),
  ]);

  const countsByImport = new Map<
    string,
    { matched: number; unmatched: number; adjusted: number }
  >();
  for (const row of statusCountsRows) {
    const bucket = countsByImport.get(row.importId) ?? {
      matched: 0,
      unmatched: 0,
      adjusted: 0,
    };
    if (row.status === 'matched') bucket.matched = row.count;
    else if (row.status === 'adjusted') bucket.adjusted = row.count;
    else bucket.unmatched = row.count;
    countsByImport.set(row.importId, bucket);
  }

  const imports: BankStatementImportSummary[] = importRows.map((row) => {
    const counts = countsByImport.get(row.id) ?? { matched: 0, unmatched: 0, adjusted: 0 };
    return {
      id: row.id,
      bankAccountId: row.bankAccountId,
      format: row.format,
      fileName: row.fileName,
      statementFrom: row.statementFrom,
      statementTo: row.statementTo,
      closingBalancePaise: row.closingBalancePaise,
      lineCount: row.lineCount,
      matchedCount: counts.matched,
      unmatchedCount: counts.unmatched,
      adjustedCount: counts.adjusted,
      importedAt: row.importedAt.toISOString(),
    };
  });

  const activeImport = options?.importId
    ? (imports.find((imp) => imp.id === options.importId) ?? null)
    : (imports[0] ?? null);

  if (options?.importId && !activeImport) {
    throw sendError(404, 'NOT_FOUND', 'Statement import not found.');
  }

  const matchedVoucherLineIds = new Set(
    matchedLineRows
      .map((row) => row.voucherLineId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );

  const meta = await loadLinkedVoucherMeta(
    tx,
    [...new Set(postedBookRows.map((row) => row.voucherId))],
    account.ledgerId,
  );

  const unreconciledBookLines: ReconciliationBookLine[] = [];
  for (const row of postedBookRows) {
    if (matchedVoucherLineIds.has(row.voucherLineId)) continue;
    const linked = meta.get(row.voucherId);
    unreconciledBookLines.push({
      voucherLineId: row.voucherLineId,
      voucherId: row.voucherId,
      voucherNumber: row.voucherNumber,
      voucherType: row.voucherType,
      voucherDate: row.voucherDate,
      transactionKind: linked?.transactionKind || voucherTypeLabel(row.voucherType),
      partyName: linked?.partyName ?? '',
      mode: linked?.mode ?? null,
      reference: linked?.reference ?? '',
      bankReference: linked?.bankReference ?? '',
      chequeDate: linked?.chequeDate ?? null,
      narration: row.narration,
      debitPaise: row.debitPaise,
      creditPaise: row.creditPaise,
    });
  }

  const rawLines = activeImport
    ? await tx
        .select({
          line: bankStatementLines,
          matchedVoucherNumber: matchedVoucherAlias.number,
          matchedVoucherDate: matchedVoucherAlias.voucherDate,
          matchedVoucherNarration: matchedVoucherAlias.narration,
          adjustmentVoucherNumber: adjustmentVoucherAlias.number,
        })
        .from(bankStatementLines)
        .leftJoin(
          matchedVoucherAlias,
          eq(matchedVoucherAlias.id, bankStatementLines.matchedVoucherId),
        )
        .leftJoin(
          adjustmentVoucherAlias,
          eq(adjustmentVoucherAlias.id, bankStatementLines.adjustmentVoucherId),
        )
        .where(eq(bankStatementLines.importId, activeImport.id))
        .orderBy(asc(bankStatementLines.lineNo))
    : [];

  const allLines: BankStatementLineView[] = rawLines.map((row) => {
    const line = row.line;
    const suggestions =
      line.status === 'unmatched'
        ? suggestBankMatches(
            {
              id: line.id,
              txnDate: line.txnDate,
              description: line.description,
              reference: line.reference,
              debitPaise: line.debitPaise,
              creditPaise: line.creditPaise,
            },
            unreconciledBookLines,
            matchedVoucherLineIds,
          )
        : [];
    return {
      id: line.id,
      importId: line.importId,
      lineNo: line.lineNo,
      txnDate: line.txnDate,
      description: line.description,
      reference: line.reference,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
      balancePaise: line.balancePaise,
      status: line.status,
      matchedVoucherId: line.matchedVoucherId,
      matchedVoucherNumber: row.matchedVoucherNumber ?? null,
      matchedVoucherDate: row.matchedVoucherDate ?? null,
      matchedVoucherNarration: row.matchedVoucherNarration ?? null,
      matchedVoucherLineId: line.matchedVoucherLineId,
      adjustmentVoucherId: line.adjustmentVoucherId,
      adjustmentVoucherNumber: row.adjustmentVoucherNumber ?? null,
      matchedAt: line.matchedAt ? line.matchedAt.toISOString() : null,
      notes: line.notes,
      suggestions,
    };
  });

  const report = buildBankReconciliationReport({
    bookBalancePaise: account.currentBalancePaise,
    statementClosingBalancePaise: activeImport?.closingBalancePaise ?? null,
    statementLines: allLines,
    unreconciledBookLines,
  });

  const filteredLines = options?.status
    ? allLines.filter((line) => line.status === options.status)
    : allLines;

  return {
    account,
    imports,
    activeImport,
    lines: filteredLines,
    unreconciledBookLines,
    report,
  };
}

export function registerBankReconciliationRoutes(
  app: FastifyInstance,
  options: BankReconciliationRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/bank-accounts/:accountId/reconciliation';

  const fail = (reply: FastifyReply, error: unknown, attemptedVoucherNumber = '') => {
    if (error instanceof ReconciliationError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    if ((error as { cause?: { code?: string; constraint?: string } }).cause?.code === '23505') {
      const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint ?? '';
      if (constraint === 'bank_statement_lines_matched_voucher_line_key') {
        return reply.code(409).send({
          code: 'CONFLICT',
          message: 'This book voucher entry is already matched to another statement line.',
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

  app.get(base, allowed('view'), async (request, reply) => {
    const params = accountParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(ACCOUNT_NOT_FOUND);
    const query = listQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Invalid reconciliation query parameters.',
      } satisfies ApiErrorBody);
    }

    try {
      const view = await withCompany(db, request.company!.id, (tx) =>
        loadBankReconciliationViewInTx(tx, params.data.accountId, {
          importId: query.data.importId,
          status: query.data.status,
        }),
      );
      return view ?? reply.code(404).send(ACCOUNT_NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(
    `${base}/import`,
    { ...allowed('create'), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = accountParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(ACCOUNT_NOT_FOUND);
      const parsedBody = importBody.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the statement upload details.',
        } satisfies ApiErrorBody);
      }

      const formatRaw = parsedBody.data.format.trim().toLowerCase();
      if (!isBankStatementFormat(formatRaw)) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose a valid bank statement format.',
          fieldErrors: { format: 'Choose Generic, HDFC Bank, ICICI Bank, or SBI.' },
        } satisfies ApiErrorBody);
      }
      const format: BankStatementFormat = formatRaw;
      const fileName = parsedBody.data.fileName.trim() || 'statement.csv';

      let fileBytes: Uint8Array | undefined;
      if (parsedBody.data.fileBase64 !== undefined) {
        const decoded = decodeBase64Bytes(parsedBody.data.fileBase64);
        if (!decoded) {
          return reply.code(400).send({
            code: 'VALIDATION_FAILED',
            message: 'The uploaded statement file is not valid base64 data.',
            fieldErrors: { file: 'Re-select the CSV or Excel (.xlsx) statement file.' },
          } satisfies ApiErrorBody);
        }
        fileBytes = decoded;
      }

      if (parsedBody.data.csvText === undefined && fileBytes === undefined) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Choose a CSV or Excel (.xlsx) bank statement file to import.',
          fieldErrors: { file: 'Choose a CSV or Excel (.xlsx) file.' },
        } satisfies ApiErrorBody);
      }

      const explicitClosing = parsedBody.data.closingBalancePaise;
      if (
        explicitClosing !== undefined &&
        explicitClosing !== null &&
        (!Number.isSafeInteger(explicitClosing) || Math.abs(explicitClosing) > MAX_LINE_PAISE)
      ) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Enter a valid closing balance.',
          fieldErrors: { closingBalancePaise: 'Enter a valid closing balance.' },
        } satisfies ApiErrorBody);
      }

      let statement;
      try {
        statement = parseBankStatement({
          format,
          fileName,
          csvText: parsedBody.data.csvText,
          fileBytes,
          inflateRaw: inflateRawSync,
        });
      } catch (error) {
        const message =
          error instanceof BankStatementParseError
            ? error.message
            : 'Could not read the statement file.';
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { file: message },
        } satisfies ApiErrorBody);
      }

      const closingBalancePaise =
        explicitClosing !== undefined && explicitClosing !== null
          ? explicitClosing
          : statement.derivedClosingBalancePaise;

      const companyId = request.company!.id;
      const actor = request.auth!.user;

      try {
        const view = await withCompany(db, companyId, async (tx) => {
          const [account] = await tx
            .select()
            .from(bankAccounts)
            .where(eq(bankAccounts.id, params.data.accountId))
            .for('update');
          if (!account) return null;

          const importId = uuidv7();
          await tx.insert(bankStatementImports).values({
            id: importId,
            companyId,
            bankAccountId: account.id,
            format,
            fileName: statement.fileName,
            statementFrom: statement.statementFrom,
            statementTo: statement.statementTo,
            closingBalancePaise,
            lineCount: statement.lines.length,
            importedBy: actor.id,
          });

          await tx.insert(bankStatementLines).values(
            statement.lines.map((line) => ({
              id: uuidv7(),
              companyId,
              importId,
              bankAccountId: account.id,
              lineNo: line.lineNo,
              txnDate: line.txnDate,
              description: line.description,
              reference: line.reference,
              debitPaise: line.debitPaise,
              creditPaise: line.creditPaise,
              balancePaise: line.balancePaise,
              status: 'unmatched' as const,
            })),
          );

          await recordAudit(tx, {
            companyId,
            entityType: 'bank_reconciliation',
            entityId: importId,
            action: 'upload',
            actor,
            summary: `Imported ${statement.lines.length} ${BANK_STATEMENT_FORMAT_LABELS[format]} statement line(s) for ${account.name} (${statement.fileName})`,
          });

          return loadBankReconciliationViewInTx(tx, account.id, { importId });
        });

        return view ? reply.code(201).send(view) : reply.code(404).send(ACCOUNT_NOT_FOUND);
      } catch (error) {
        return fail(reply, error);
      }
    },
  );

  app.post(`${base}/lines/:lineId/match`, allowed('edit'), async (request, reply) => {
    const params = lineParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(LINE_NOT_FOUND);
    const parsedBody = matchBody.safeParse(request.body);
    if (!parsedBody.success || !z.uuid().safeParse(parsedBody.data.voucherLineId).success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a posted voucher line to match.',
        fieldErrors: { voucherLineId: 'Choose a posted voucher line to match.' },
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const { accountId, lineId } = params.data;
    const { voucherLineId, notes } = parsedBody.data;

    try {
      const view = await withCompany(db, companyId, async (tx) => {
        const [account] = await tx
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.id, accountId));
        if (!account) return null;

        const [stmtLine] = await tx
          .select()
          .from(bankStatementLines)
          .where(
            and(
              eq(bankStatementLines.id, lineId),
              eq(bankStatementLines.bankAccountId, accountId),
            ),
          )
          .for('update');
        if (!stmtLine) throw sendError(404, 'NOT_FOUND', LINE_NOT_FOUND.message);
        if (stmtLine.status === 'adjusted') {
          throw sendError(
            409,
            'CONFLICT',
            'This statement line already has a posted adjustment voucher.',
          );
        }
        if (stmtLine.status === 'matched') {
          throw sendError(409, 'CONFLICT', 'This statement line is already matched.');
        }

        const [targetLine] = await tx
          .select()
          .from(voucherLines)
          .where(eq(voucherLines.id, voucherLineId))
          .for('update');
        if (!targetLine) {
          throw sendError(404, 'NOT_FOUND', 'Selected book voucher entry was not found.');
        }

        const [targetVoucher] = await tx
          .select()
          .from(vouchers)
          .where(eq(vouchers.id, targetLine.voucherId));
        if (!targetVoucher || targetVoucher.status !== 'posted') {
          throw sendError(409, 'CONFLICT', 'Only posted voucher entries can be matched.');
        }

        if (targetLine.ledgerId !== account.ledgerId) {
          throw sendError(
            400,
            'VALIDATION_FAILED',
            'Selected voucher entry does not belong to this bank account ledger.',
            { voucherLineId: 'Choose a voucher entry on this bank account ledger.' },
          );
        }

        const [alreadyMatched] = await tx
          .select({ id: bankStatementLines.id })
          .from(bankStatementLines)
          .where(eq(bankStatementLines.matchedVoucherLineId, voucherLineId))
          .limit(1);
        if (alreadyMatched) {
          throw sendError(
            409,
            'CONFLICT',
            'This book voucher entry is already matched to another statement line.',
          );
        }

        if (stmtLine.debitPaise > 0) {
          if (targetLine.creditPaise !== stmtLine.debitPaise || targetLine.debitPaise !== 0) {
            throw sendError(
              400,
              'VALIDATION_FAILED',
              `Statement withdrawal (${formatPaise(stmtLine.debitPaise)}) must match a book credit entry of the exact same amount.`,
              { voucherLineId: 'Choose a payment/credit entry matching the exact withdrawal amount.' },
            );
          }
        } else if (targetLine.debitPaise !== stmtLine.creditPaise || targetLine.creditPaise !== 0) {
          throw sendError(
            400,
            'VALIDATION_FAILED',
            `Statement deposit (${formatPaise(stmtLine.creditPaise)}) must match a book debit entry of the exact same amount.`,
            { voucherLineId: 'Choose a receipt/debit entry matching the exact deposit amount.' },
          );
        }

        await tx
          .update(bankStatementLines)
          .set({
            status: 'matched',
            matchedVoucherId: targetVoucher.id,
            matchedVoucherLineId: targetLine.id,
            matchedBy: actor.id,
            matchedAt: new Date(),
            notes: notes?.trim() ?? stmtLine.notes,
          })
          .where(eq(bankStatementLines.id, stmtLine.id));

        const amount = stmtLine.debitPaise > 0 ? stmtLine.debitPaise : stmtLine.creditPaise;
        await recordAudit(tx, {
          companyId,
          entityType: 'bank_reconciliation',
          entityId: stmtLine.importId,
          action: 'edit',
          actor,
          summary: `Matched statement line #${stmtLine.lineNo} (${formatPaise(amount)}) to voucher ${targetVoucher.number ?? targetVoucher.id}`,
        });

        return loadBankReconciliationViewInTx(tx, account.id, { importId: stmtLine.importId });
      });

      return view ?? reply.code(404).send(ACCOUNT_NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(`${base}/lines/:lineId/unmatch`, allowed('edit'), async (request, reply) => {
    const params = lineParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(LINE_NOT_FOUND);

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const { accountId, lineId } = params.data;

    try {
      const view = await withCompany(db, companyId, async (tx) => {
        const [account] = await tx
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.id, accountId));
        if (!account) return null;

        const [stmtLine] = await tx
          .select()
          .from(bankStatementLines)
          .where(
            and(
              eq(bankStatementLines.id, lineId),
              eq(bankStatementLines.bankAccountId, accountId),
            ),
          )
          .for('update');
        if (!stmtLine) throw sendError(404, 'NOT_FOUND', LINE_NOT_FOUND.message);
        if (stmtLine.status === 'adjusted') {
          throw sendError(
            409,
            'CONFLICT',
            'Adjusted lines have a posted adjustment voucher and cannot be unmatched.',
          );
        }
        if (stmtLine.status !== 'matched') {
          throw sendError(409, 'CONFLICT', 'This statement line is not currently matched.');
        }

        await tx
          .update(bankStatementLines)
          .set({
            status: 'unmatched',
            matchedVoucherId: null,
            matchedVoucherLineId: null,
            matchedBy: null,
            matchedAt: null,
          })
          .where(eq(bankStatementLines.id, stmtLine.id));

        await recordAudit(tx, {
          companyId,
          entityType: 'bank_reconciliation',
          entityId: stmtLine.importId,
          action: 'edit',
          actor,
          summary: `Unmatched statement line #${stmtLine.lineNo} (${stmtLine.description || stmtLine.txnDate})`,
        });

        return loadBankReconciliationViewInTx(tx, account.id, { importId: stmtLine.importId });
      });

      return view ?? reply.code(404).send(ACCOUNT_NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(`${base}/lines/:lineId/adjust`, allowed('create'), async (request, reply) => {
    const params = lineParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(LINE_NOT_FOUND);
    const parsedBody = adjustBody.safeParse(request.body);
    if (!parsedBody.success || !z.uuid().safeParse(parsedBody.data.contraLedgerId).success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a contra ledger for the adjustment entry.',
        fieldErrors: { contraLedgerId: 'Choose a contra ledger.' },
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const { accountId, lineId } = params.data;
    const attempt = { number: '' };

    try {
      const view = await withCompany(db, companyId, async (tx) => {
        const [account] = await tx
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.id, accountId));
        if (!account) return null;

        const [stmtLine] = await tx
          .select()
          .from(bankStatementLines)
          .where(
            and(
              eq(bankStatementLines.id, lineId),
              eq(bankStatementLines.bankAccountId, accountId),
            ),
          )
          .for('update');
        if (!stmtLine) throw sendError(404, 'NOT_FOUND', LINE_NOT_FOUND.message);
        if (stmtLine.status !== 'unmatched') {
          throw sendError(409, 'CONFLICT', 'Only unmatched statement lines can be adjusted.');
        }

        const [contraLedger] = await tx
          .select()
          .from(ledgers)
          .where(eq(ledgers.id, parsedBody.data.contraLedgerId));
        if (!contraLedger) {
          throw sendError(400, 'VALIDATION_FAILED', 'Choose a valid ledger from this company.', {
            contraLedgerId: 'Choose a valid ledger from this company.',
          });
        }
        if (contraLedger.id === account.ledgerId) {
          throw sendError(
            400,
            'VALIDATION_FAILED',
            'Contra ledger must be different from this bank account ledger.',
            { contraLedgerId: 'Choose a contra ledger different from this bank account ledger.' },
          );
        }

        const entryDate = parsedBody.data.entryDate?.trim() || stmtLine.txnDate;
        const narration =
          parsedBody.data.narration?.trim() ||
          [
            'Bank reconciliation adjustment',
            stmtLine.description,
            stmtLine.reference ? `Ref ${stmtLine.reference}` : '',
          ]
            .filter(Boolean)
            .join(' · ');

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'adjustment',
          status: 'draft',
          voucherDate: entryDate,
          narration,
          createdBy: actor.id,
        });

        const posting = buildBankAdjustmentLines({
          bankLedgerId: account.ledgerId,
          contraLedgerId: contraLedger.id,
          debitPaise: stmtLine.debitPaise,
          creditPaise: stmtLine.creditPaise,
        });
        await insertLines(tx, companyId, voucherId, posting.lines);

        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const voucherNumber = await postDraft(tx, draft!, actor, attempt);

        const [bankVoucherLine] = await tx
          .select({ id: voucherLines.id })
          .from(voucherLines)
          .where(
            and(
              eq(voucherLines.voucherId, voucherId),
              eq(voucherLines.lineNo, posting.bankLineNo),
            ),
          );
        if (!bankVoucherLine) {
          throw new Error('Adjustment voucher bank line missing after insert.');
        }

        await tx
          .update(bankStatementLines)
          .set({
            status: 'adjusted',
            adjustmentVoucherId: voucherId,
            matchedVoucherId: voucherId,
            matchedVoucherLineId: bankVoucherLine.id,
            matchedBy: actor.id,
            matchedAt: new Date(),
          })
          .where(eq(bankStatementLines.id, stmtLine.id));

        const amount = stmtLine.debitPaise > 0 ? stmtLine.debitPaise : stmtLine.creditPaise;
        await recordAudit(tx, {
          companyId,
          entityType: 'bank_reconciliation',
          entityId: stmtLine.importId,
          action: 'adjust',
          actor,
          summary: `Posted adjustment ${voucherNumber} (${formatPaise(amount)} via ${contraLedger.name}) for statement line #${stmtLine.lineNo}`,
        });

        return loadBankReconciliationViewInTx(tx, account.id, { importId: stmtLine.importId });
      });

      return view ? reply.code(201).send(view) : reply.code(404).send(ACCOUNT_NOT_FOUND);
    } catch (error) {
      return fail(reply, error, attempt.number);
    }
  });
}
