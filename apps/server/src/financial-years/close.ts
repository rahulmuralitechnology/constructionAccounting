import { and, asc, between, count, eq, gt, inArray, lt, lte, sql } from 'drizzle-orm';
import {
  accountingPeriods,
  financialYears,
  ledgers,
  openingBalances,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import {
  formatPaise,
  RETAINED_EARNINGS,
  reversalLines,
  type VoucherLineInput,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { findPrimaryGroup } from '../chart/chart';
import { rowDimensions } from '../dimensions/columns';
import { insertLines, postDraft, PostingError } from '../vouchers/routes';
import { createFinancialYear } from './years';

type YearRow = typeof financialYears.$inferSelect;

export async function lockYear(tx: Transaction, yearId: string) {
  const [year] = await tx
    .select()
    .from(financialYears)
    .where(eq(financialYears.id, yearId))
    .for('update');
  if (!year) throw new PostingError(404, 'NOT_FOUND', 'Financial year not found.');
  return year;
}

/** The equity ledger profits are closed into, created on first use. */
async function retainedEarnings(tx: Transaction, companyId: string) {
  const [existing] = await tx
    .select({ id: ledgers.id })
    .from(ledgers)
    .where(and(eq(ledgers.name, RETAINED_EARNINGS), eq(ledgers.nature, 'equity')));
  if (existing) return existing.id;
  const group = await findPrimaryGroup(tx, 'equity');
  const id = uuidv7();
  await tx
    .insert(ledgers)
    .values({ id, companyId, name: RETAINED_EARNINGS, groupId: group!.id, nature: 'equity' });
  return id;
}

/** Signed income and expense balances (debits positive) as at the end of the year. */
async function profitAndLossBalances(tx: Transaction, year: YearRow) {
  const posted = await tx
    .select({
      ledgerId: voucherLines.ledgerId,
      amount: sql<string>`sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise})`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
    .where(
      and(
        eq(vouchers.status, 'posted'),
        lte(vouchers.voucherDate, year.endDate),
        inArray(ledgers.nature, ['income', 'expense']),
      ),
    )
    .groupBy(voucherLines.ledgerId);
  const opening = await tx
    .select({
      ledgerId: openingBalances.ledgerId,
      amount: sql<string>`sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise})`,
    })
    .from(openingBalances)
    .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
    .innerJoin(ledgers, eq(ledgers.id, openingBalances.ledgerId))
    .where(
      and(
        lte(financialYears.startDate, year.startDate),
        inArray(ledgers.nature, ['income', 'expense']),
      ),
    )
    .groupBy(openingBalances.ledgerId);
  const balances = new Map<string, number>();
  for (const row of [...opening, ...posted]) {
    balances.set(row.ledgerId, (balances.get(row.ledgerId) ?? 0) + Number(row.amount));
  }
  return [...balances].filter(([, amount]) => amount !== 0).sort(([a], [b]) => a.localeCompare(b));
}

/** Inserts a journal into a closed month and posts it as a system entry. */
async function postSystemJournal(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  input: { date: string; narration: string; lines: VoucherLineInput[]; reversalOfId?: string },
) {
  const id = uuidv7();
  const now = new Date();
  await tx.insert(vouchers).values({
    id,
    companyId,
    type: 'journal',
    status: 'draft',
    voucherDate: input.date,
    narration: input.narration,
    createdBy: actor.id,
    reversalOfId: input.reversalOfId ?? null,
    lateEntryReason: input.narration,
    lateEntryRequestedBy: actor.displayName,
    lateEntryRequestedById: actor.id,
    lateEntryRequestedAt: now,
    lateEntryApprovedBy: actor.displayName,
    lateEntryApprovedAt: now,
  });
  await insertLines(tx, companyId, id, input.lines);
  await recordAudit(tx, {
    companyId,
    entityType: 'voucher',
    entityId: id,
    action: 'create',
    actor,
    summary: input.narration,
  });
  const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, id));
  const number = await postDraft(tx, draft!, actor, { number: '' }, { system: true });
  return { id, number };
}

export interface YearCloseResult {
  profitPaise: number;
  closingVoucherNumber: string | null;
}

/**
 * Hard close: moves the year's profit or loss into retained earnings, locks every month and
 * makes sure the next year exists. Balances carry forward because each year opens with
 * everything posted before it.
 */
export async function closeYear(
  tx: Transaction,
  year: YearRow,
  actor: AuthUser,
  startMonth: number,
): Promise<YearCloseResult> {
  const companyId = year.companyId;
  if (year.status === 'closed') {
    throw new PostingError(409, 'YEAR_CLOSED', `${year.label} is already closed.`);
  }
  const [earlier] = await tx
    .select({ label: financialYears.label })
    .from(financialYears)
    .where(and(lt(financialYears.startDate, year.startDate), eq(financialYears.status, 'open')))
    .orderBy(asc(financialYears.startDate));
  if (earlier) {
    throw new PostingError(409, 'YEAR_NOT_CLOSED', `Close ${earlier.label} first.`);
  }
  const [drafts] = await tx
    .select({ total: count() })
    .from(vouchers)
    .where(
      and(
        inArray(vouchers.status, ['draft', 'submitted', 'approved']),
        between(vouchers.voucherDate, year.startDate, year.endDate),
      ),
    );
  const draftCount = drafts?.total ?? 0;
  if (draftCount > 0) {
    throw new PostingError(
      409,
      'DRAFTS_PENDING',
      `${draftCount} draft ${draftCount === 1 ? 'voucher is' : 'vouchers are'} dated in ${year.label}. Post or delete ${draftCount === 1 ? 'it' : 'them'} before closing the year.`,
    );
  }

  const balances = await profitAndLossBalances(tx, year);
  // Debit balances (losses) are positive, so profit is the negative of their sum.
  const profitPaise = -balances.reduce((total, [, amount]) => total + amount, 0);
  let closing: { id: string; number: string } | null = null;
  if (balances.length > 0) {
    const retained = await retainedEarnings(tx, companyId);
    const lines: VoucherLineInput[] = balances.map(([ledgerId, amount]) => ({
      ledgerId,
      debitPaise: amount < 0 ? -amount : 0,
      creditPaise: amount > 0 ? amount : 0,
    }));
    if (profitPaise !== 0) {
      lines.push({
        ledgerId: retained,
        debitPaise: profitPaise < 0 ? -profitPaise : 0,
        creditPaise: profitPaise > 0 ? profitPaise : 0,
      });
    }
    closing = await postSystemJournal(tx, companyId, actor, {
      date: year.endDate,
      narration: `Year-end close of ${year.label}: ${profitPaise < 0 ? 'loss' : 'profit'} transferred to ${RETAINED_EARNINGS}`,
      lines,
    });
  }

  const now = new Date();
  await tx
    .update(accountingPeriods)
    .set({ status: 'closed', closedBy: actor.displayName, closedAt: now })
    .where(eq(accountingPeriods.financialYearId, year.id));
  await tx
    .update(financialYears)
    .set({
      status: 'closed',
      closedBy: actor.displayName,
      closedAt: now,
      closingVoucherId: closing?.id ?? null,
    })
    .where(eq(financialYears.id, year.id));
  const [next] = await tx
    .select({ id: financialYears.id })
    .from(financialYears)
    .where(gt(financialYears.startDate, year.endDate));
  if (!next) {
    await createFinancialYear(tx, companyId, Number(year.startDate.slice(0, 4)) + 1, startMonth);
  }

  const result = profitPaise < 0 ? 'Loss' : 'Profit';
  await recordAudit(tx, {
    companyId,
    entityType: 'financial_year',
    entityId: year.id,
    action: 'close',
    actor,
    summary: closing
      ? `${result} of ${formatPaise(Math.abs(profitPaise))} transferred to ${RETAINED_EARNINGS} by ${closing.number}`
      : 'No income or expenses to transfer',
    changes: [{ field: 'status', label: 'Status', before: 'Open', after: 'Closed' }],
  });
  return { profitPaise, closingVoucherNumber: closing?.number ?? null };
}

/** Undoes a hard close: reverses the closing journal and leaves the months soft closed. */
export async function reopenYear(tx: Transaction, year: YearRow, actor: AuthUser, reason: string) {
  if (year.status !== 'closed') {
    throw new PostingError(409, 'YEAR_NOT_CLOSED', `${year.label} is not closed.`);
  }
  const [later] = await tx
    .select({ label: financialYears.label })
    .from(financialYears)
    .where(and(gt(financialYears.startDate, year.endDate), eq(financialYears.status, 'closed')));
  if (later) {
    throw new PostingError(409, 'YEAR_CLOSED', `Reopen ${later.label} first.`);
  }
  await tx
    .update(accountingPeriods)
    .set({ status: 'soft_closed' })
    .where(eq(accountingPeriods.financialYearId, year.id));

  let reversalNumber: string | null = null;
  if (year.closingVoucherId) {
    const [closing] = await tx
      .select({ number: vouchers.number })
      .from(vouchers)
      .where(eq(vouchers.id, year.closingVoucherId));
    const lines = await tx
      .select()
      .from(voucherLines)
      .where(eq(voucherLines.voucherId, year.closingVoucherId))
      .orderBy(asc(voucherLines.lineNo));
    const reversal = await postSystemJournal(tx, year.companyId, actor, {
      date: year.endDate,
      narration: `Reversal of ${closing?.number}: ${year.label} reopened`,
      lines: reversalLines(lines.map((line) => ({ ...line, dimensions: rowDimensions(line) }))),
      reversalOfId: year.closingVoucherId,
    });
    reversalNumber = reversal.number;
    await recordAudit(tx, {
      companyId: year.companyId,
      entityType: 'voucher',
      entityId: year.closingVoucherId,
      action: 'reverse',
      actor,
      summary: `Reversed by ${reversal.number}`,
    });
  }
  await tx
    .update(financialYears)
    .set({ status: 'open', closedBy: null, closedAt: null, closingVoucherId: null })
    .where(eq(financialYears.id, year.id));
  await recordAudit(tx, {
    companyId: year.companyId,
    entityType: 'financial_year',
    entityId: year.id,
    action: 'reopen',
    actor,
    summary: `Reason: ${reason}${reversalNumber ? ` (closing journal reversed by ${reversalNumber})` : ''}`,
    changes: [{ field: 'status', label: 'Status', before: 'Closed', after: 'Open' }],
  });
}
