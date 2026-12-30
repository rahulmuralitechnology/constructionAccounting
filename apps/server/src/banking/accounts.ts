import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  accountTransfers,
  advanceReturns,
  bankAccounts,
  customerReceipts,
  employeeAdvances,
  expenseClaims,
  financialYears,
  ledgerGroups,
  ledgers,
  materialMovements,
  materials,
  officeExpenses,
  openingBalances,
  parties,
  pettyCashEntries,
  pettyCashFunds,
  pettyCashReconciliations,
  projects,
  reimbursementPayments,
  supplierPayments,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, ApiErrorCode } from '@ledgerworks/core';
import {
  BANK_ACCOUNT_AUDIT_FIELDS,
  bankAccountTypeLabel,
  computeBankAccountHistory,
  diffRecords,
  formatIsoDate,
  formatPaise,
  inferCashBankAccountTypeForLedger,
  normalizeBankAccountInput,
  partyLabel,
  signedBankOpeningBalancePaise,
  summarizeBankAccounts,
  uniqueBankAccountName,
  validateBankAccount,
  voucherTypeLabel,
  type BankAccount,
  type OpeningBalanceType,
  type BankAccountHistory,
  type BankAccountInput,
  type BankAccountListResponse,
  type BankAccountTransactionInputRow,
  type BankAccountType,
  type IsoDate,
  type PaymentMode,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { findPrimaryGroup } from '../chart/chart';
import { openingYear } from '../opening-balances/routes';

export interface BankAccountRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const accountParams = z.object({ accountId: z.uuid() });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const historyQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});
const listQuery = z.object({
  activeOnly: z.enum(['true', 'false']).optional(),
  accountType: z.enum(['bank', 'cash', 'petty_cash']).optional(),
});

const createAccountBody = z.object({
  accountType: z.string().max(30).default(''),
  name: z.string().max(300).default(''),
  ledgerId: z.string().max(100).nullable().optional(),
  openingBalancePaise: z.number().optional(),
  openingBalanceType: z.string().max(16).optional(),
  openingContraLedgerId: z.string().max(100).nullable().optional(),
  bankName: z.string().max(300).default(''),
  accountNumber: z.string().max(100).default(''),
  ifsc: z.string().max(40).default(''),
  branch: z.string().max(300).default(''),
  notes: z.string().max(1000).default(''),
  active: z.boolean().optional(),
});

const updateAccountBody = z.object({
  accountType: z.string().max(30).optional(),
  name: z.string().max(300).optional(),
  openingBalancePaise: z.number().optional(),
  openingBalanceType: z.string().max(16).optional(),
  openingContraLedgerId: z.string().max(100).nullable().optional(),
  bankName: z.string().max(300).optional(),
  accountNumber: z.string().max(100).optional(),
  ifsc: z.string().max(40).optional(),
  branch: z.string().max(300).optional(),
  notes: z.string().max(1000).optional(),
  active: z.boolean().optional(),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Cash or bank account not found.' };

class BankAccountError extends Error {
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
) => new BankAccountError(status, { code, message, ...(fieldErrors ? { fieldErrors } : {}) });

const validationError = (fieldErrors: Record<string, string>, message?: string) => {
  const first =
    message ??
    fieldErrors.name ??
    fieldErrors.accountType ??
    fieldErrors.bankName ??
    fieldErrors.ifsc ??
    fieldErrors.ledgerId ??
    fieldErrors.openingBalancePaise ??
    fieldErrors.openingBalanceType ??
    Object.values(fieldErrors)[0] ??
    'Check the highlighted fields.';
  return sendError(400, 'VALIDATION_FAILED', first, fieldErrors);
};

interface AccountBalanceSnapshot {
  openingPaise: number;
  currentPaise: number;
  lastTransactionDate: IsoDate | null;
}

/**
 * Reusable balance helper for F6.01 (accounts), F6.02 (transfers), F6.04 (reconciliation),
 * and F6.05 (cash position). Computes opening balance, current posted balance, and last posted
 * transaction date per ledger inside the caller's company transaction.
 */
export async function computeBankAccountBalancesInTx(
  tx: Transaction,
  ledgerIds?: readonly string[],
  options?: { asAtDate?: IsoDate },
): Promise<Map<string, AccountBalanceSnapshot>> {
  const result = new Map<string, AccountBalanceSnapshot>();
  if (ledgerIds && ledgerIds.length === 0) return result;
  const ids = ledgerIds ? [...ledgerIds] : undefined;
  const asAtDate = options?.asAtDate;

  const openingQuery = asAtDate
    ? tx
        .select({
          ledgerId: openingBalances.ledgerId,
          amount: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
        })
        .from(openingBalances)
        .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
        .where(
          and(
            ids ? inArray(openingBalances.ledgerId, ids) : undefined,
            lte(financialYears.startDate, asAtDate),
          ),
        )
        .groupBy(openingBalances.ledgerId)
    : tx
        .select({
          ledgerId: openingBalances.ledgerId,
          amount: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
        })
        .from(openingBalances)
        .where(ids ? inArray(openingBalances.ledgerId, ids) : undefined)
        .groupBy(openingBalances.ledgerId);

  const postedQuery = tx
    .select({
      ledgerId: voucherLines.ledgerId,
      amount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
      lastDate: sql<string | null>`max(${vouchers.voucherDate})`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        eq(vouchers.status, 'posted'),
        ids ? inArray(voucherLines.ledgerId, ids) : undefined,
        asAtDate ? lte(vouchers.voucherDate, asAtDate) : undefined,
      ),
    )
    .groupBy(voucherLines.ledgerId);

  const [openingRows, postedRows] = await Promise.all([openingQuery, postedQuery]);

  for (const row of openingRows) {
    const openingPaise = Number(row.amount);
    result.set(row.ledgerId, {
      openingPaise,
      currentPaise: openingPaise,
      lastTransactionDate: null,
    });
  }

  for (const row of postedRows) {
    const existing = result.get(row.ledgerId) ?? {
      openingPaise: 0,
      currentPaise: 0,
      lastTransactionDate: null,
    };
    const movement = Number(row.amount);
    result.set(row.ledgerId, {
      openingPaise: existing.openingPaise,
      currentPaise: existing.openingPaise + movement,
      lastTransactionDate: row.lastDate ?? existing.lastTransactionDate,
    });
  }

  return result;
}

function toBankAccount(
  row: typeof bankAccounts.$inferSelect,
  ledgerName: string,
  snapshot?: AccountBalanceSnapshot,
): BankAccount {
  return {
    id: row.id,
    companyId: row.companyId,
    ledgerId: row.ledgerId,
    ledgerName,
    accountType: row.accountType,
    name: row.name,
    bankName: row.bankName,
    accountNumber: row.accountNumber,
    ifsc: row.ifsc,
    branch: row.branch,
    notes: row.notes,
    active: row.active,
    openingBalancePaise: snapshot?.openingPaise ?? 0,
    currentBalancePaise: snapshot?.currentPaise ?? 0,
    lastTransactionDate: snapshot?.lastTransactionDate ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface LedgerVoucherUsage {
  postedCount: number;
  draftCount: number;
  minDate: string | null;
  maxDate: string | null;
}

/** Counts posted and draft voucher lines referencing `ledgerId`, along with the date range. */
export async function inspectLedgerVoucherUsageInTx(
  tx: Transaction,
  ledgerId: string,
): Promise<LedgerVoucherUsage> {
  const [row] = await tx
    .select({
      postedCount: sql<number>`coalesce(count(*) filter (where ${vouchers.status} = 'posted'), 0)::int`,
      draftCount: sql<number>`coalesce(count(*) filter (where ${vouchers.status} = 'draft'), 0)::int`,
      minDate: sql<string | null>`min(${vouchers.voucherDate})`,
      maxDate: sql<string | null>`max(${vouchers.voucherDate})`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(eq(voucherLines.ledgerId, ledgerId));

  return {
    postedCount: Number(row?.postedCount ?? 0),
    draftCount: Number(row?.draftCount ?? 0),
    minDate: row?.minDate ?? null,
    maxDate: row?.maxDate ?? null,
  };
}

/** Formats an actionable message explaining which posted/draft vouchers block deletion. */
export function formatVoucherUsageBlockMessage(
  entityLabel: 'ledger' | 'account',
  usage: LedgerVoucherUsage,
): string {
  const { postedCount, draftCount, minDate, maxDate } = usage;
  const dateRangeText =
    minDate && maxDate
      ? minDate === maxDate
        ? `dated ${formatIsoDate(minDate)}`
        : `dated ${formatIsoDate(minDate)} to ${formatIsoDate(maxDate)}`
      : 'across vouchers';

  let base: string;
  if (postedCount > 0 && draftCount > 0) {
    base = `This ${entityLabel} has ${postedCount} posted and ${draftCount} draft voucher(s) (${dateRangeText}), so it cannot be deleted. Widen the General Ledger date range or check Draft vouchers to remove them first.`;
  } else if (postedCount > 0) {
    base = `This ${entityLabel} has ${postedCount} posted voucher(s) (${dateRangeText}), so it cannot be deleted. Check General Ledger across those dates to review or delete them first.`;
  } else {
    base = `This ${entityLabel} is used in ${draftCount} draft voucher(s) (not shown in General Ledger), so it cannot be deleted. Delete the draft voucher(s) under Vouchers first.`;
  }

  return entityLabel === 'account'
    ? `${base} Or edit the account and set its status to Inactive.`
    : base;
}

/**
 * Ensures a `bank_accounts` row exists for an asset ledger (idempotent via unique company+ledger key).
 */
export async function ensureBankAccountForLedgerInTx(
  tx: Transaction,
  params: {
    companyId: string;
    ledgerId: string;
    accountType: BankAccountType;
    preferredName?: string;
    active?: boolean;
    actorId?: string | null;
    notes?: string;
  },
): Promise<{ created: boolean; id: string | null }> {
  const [existing] = await tx
    .select({ id: bankAccounts.id })
    .from(bankAccounts)
    .where(eq(bankAccounts.ledgerId, params.ledgerId))
    .limit(1);
  if (existing) return { created: false, id: existing.id };

  const [ledger] = await tx
    .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
    .from(ledgers)
    .where(eq(ledgers.id, params.ledgerId))
    .limit(1);
  if (!ledger || ledger.nature !== 'asset') return { created: false, id: null };

  const existingNames = await tx.select({ name: bankAccounts.name }).from(bankAccounts);
  const existingLowerNames = new Set(existingNames.map((row) => row.name.trim().toLowerCase()));
  const accountName = uniqueBankAccountName(
    params.preferredName?.trim() || ledger.name,
    existingLowerNames,
    params.accountType,
  );

  const id = uuidv7();
  const [inserted] = await tx
    .insert(bankAccounts)
    .values({
      id,
      companyId: params.companyId,
      ledgerId: ledger.id,
      accountType: params.accountType,
      name: accountName,
      bankName: '',
      accountNumber: '',
      ifsc: '',
      branch: '',
      notes: params.notes ?? '',
      active: params.active ?? true,
      createdBy: params.actorId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: bankAccounts.id });

  if (!inserted) {
    const [raced] = await tx
      .select({ id: bankAccounts.id })
      .from(bankAccounts)
      .where(eq(bankAccounts.ledgerId, params.ledgerId))
      .limit(1);
    return { created: false, id: raced?.id ?? null };
  }
  return { created: true, id: inserted.id };
}

/**
 * Dynamically registers missing `petty_cash` rows in `bank_accounts` for:
 * 1) Active petty cash funds whose linked ledger is not yet in `bank_accounts`.
 * 2) Unlinked petty-cash asset ledgers that already have a non-zero opening balance or posted voucher line.
 *
 * Intentionally skips zero-balance, zero-voucher unlinked ledgers with no petty cash fund so empty
 * setup companies keep their Cash & Bank Accounts list clean.
 */
export async function syncMissingPettyCashBankAccountsInTx(
  tx: Transaction,
  explicitCompanyId?: string,
): Promise<number> {
  let companyId = explicitCompanyId;
  if (!companyId) {
    const settingRes = await tx.execute(sql`select current_setting('app.company_id', true) as id`);
    const rows = (settingRes as { rows?: Array<{ id?: string | null }> }).rows ?? [];
    companyId = rows[0]?.id ?? '';
  }
  if (!companyId) return 0;

  const [existingAccounts, activePettyFunds, assetLedgers] = await Promise.all([
    tx.select({ ledgerId: bankAccounts.ledgerId, name: bankAccounts.name }).from(bankAccounts),
    tx
      .select({ ledgerId: pettyCashFunds.ledgerId, name: pettyCashFunds.name })
      .from(pettyCashFunds)
      .where(eq(pettyCashFunds.active, true)),
    tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        groupId: ledgers.groupId,
      })
      .from(ledgers)
      .where(eq(ledgers.nature, 'asset')),
  ]);

  const linkedLedgerIds = new Set(existingAccounts.map((row) => row.ledgerId));
  const assetLedgerById = new Map(assetLedgers.map((row) => [row.id, row]));
  const candidates = new Map<string, { ledgerId: string; preferredName: string }>();

  for (const fund of activePettyFunds) {
    if (linkedLedgerIds.has(fund.ledgerId) || candidates.has(fund.ledgerId)) continue;
    const ledger = assetLedgerById.get(fund.ledgerId);
    if (!ledger) continue;
    candidates.set(fund.ledgerId, { ledgerId: fund.ledgerId, preferredName: ledger.name });
  }

  const unlinkedAssetLedgers = assetLedgers.filter(
    (ledger) => !linkedLedgerIds.has(ledger.id) && !candidates.has(ledger.id),
  );

  if (unlinkedAssetLedgers.length > 0) {
    const groups = await tx
      .select({
        id: ledgerGroups.id,
        name: ledgerGroups.name,
        parentId: ledgerGroups.parentId,
      })
      .from(ledgerGroups);

    const pettyCandidates = unlinkedAssetLedgers.filter(
      (ledger) => inferCashBankAccountTypeForLedger(ledger, groups) === 'petty_cash',
    );

    if (pettyCandidates.length > 0) {
      const candidateIds = pettyCandidates.map((ledger) => ledger.id);
      const [openingRows, postedRows] = await Promise.all([
        tx
          .select({
            ledgerId: openingBalances.ledgerId,
            net: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
          })
          .from(openingBalances)
          .where(inArray(openingBalances.ledgerId, candidateIds))
          .groupBy(openingBalances.ledgerId),
        tx
          .select({ ledgerId: voucherLines.ledgerId })
          .from(voucherLines)
          .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
          .where(and(eq(vouchers.status, 'posted'), inArray(voucherLines.ledgerId, candidateIds)))
          .groupBy(voucherLines.ledgerId),
      ]);

      const activeCandidateIds = new Set<string>();
      for (const row of openingRows) {
        if (Number(row.net) !== 0) activeCandidateIds.add(row.ledgerId);
      }
      for (const row of postedRows) {
        activeCandidateIds.add(row.ledgerId);
      }

      for (const ledger of pettyCandidates) {
        if (!activeCandidateIds.has(ledger.id)) continue;
        candidates.set(ledger.id, { ledgerId: ledger.id, preferredName: ledger.name });
      }
    }
  }

  if (candidates.size === 0) return 0;

  const existingLowerNames = new Set(existingAccounts.map((row) => row.name.trim().toLowerCase()));
  let createdCount = 0;

  for (const candidate of candidates.values()) {
    const accountName = uniqueBankAccountName(
      candidate.preferredName,
      existingLowerNames,
      'petty_cash',
    );
    const inserted = await tx
      .insert(bankAccounts)
      .values({
        id: uuidv7(),
        companyId,
        ledgerId: candidate.ledgerId,
        accountType: 'petty_cash',
        name: accountName,
        bankName: '',
        accountNumber: '',
        ifsc: '',
        branch: '',
        notes: '',
        active: true,
        createdBy: null,
      })
      .onConflictDoNothing()
      .returning({ id: bankAccounts.id });

    if (inserted.length > 0) {
      createdCount += 1;
      existingLowerNames.add(accountName.toLowerCase());
    }
  }

  return createdCount;
}

/** Reusable query helper returning company cash, petty cash, and bank accounts with live balances. */
export async function listBankAccountsInTx(
  tx: Transaction,
  options?: {
    companyId?: string;
    activeOnly?: boolean;
    accountType?: BankAccountType;
    asAtDate?: IsoDate;
    skipSync?: boolean;
  },
): Promise<BankAccount[]> {
  if (!options?.skipSync) {
    await syncMissingPettyCashBankAccountsInTx(tx, options?.companyId);
  }

  const filters = [
    options?.activeOnly ? eq(bankAccounts.active, true) : undefined,
    options?.accountType ? eq(bankAccounts.accountType, options.accountType) : undefined,
  ].filter((clause) => clause !== undefined);

  const rows = await tx
    .select({ account: bankAccounts, ledgerName: ledgers.name })
    .from(bankAccounts)
    .innerJoin(ledgers, eq(ledgers.id, bankAccounts.ledgerId))
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(bankAccounts.active), asc(bankAccounts.accountType), asc(bankAccounts.name));

  if (rows.length === 0) return [];
  const balances = await computeBankAccountBalancesInTx(
    tx,
    rows.map((row) => row.account.ledgerId),
    options?.asAtDate ? { asAtDate: options.asAtDate } : undefined,
  );
  return rows.map((row) =>
    toBankAccount(row.account, row.ledgerName, balances.get(row.account.ledgerId)),
  );
}

export async function loadBankAccountInTx(
  tx: Transaction,
  accountId: string,
): Promise<BankAccount | null> {
  const [row] = await tx
    .select({ account: bankAccounts, ledgerName: ledgers.name })
    .from(bankAccounts)
    .innerJoin(ledgers, eq(ledgers.id, bankAccounts.ledgerId))
    .where(eq(bankAccounts.id, accountId));
  if (!row) return null;
  const balances = await computeBankAccountBalancesInTx(tx, [row.account.ledgerId]);
  return toBankAccount(row.account, row.ledgerName, balances.get(row.account.ledgerId));
}

export interface LinkedVoucherMeta {
  transactionKind: string;
  partyName: string;
  mode: PaymentMode | null;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
}

const linePartyAlias = alias(parties, 'ba_line_party');
const lineLedgerAlias = alias(ledgers, 'ba_line_ledger');
const transferFromAlias = alias(bankAccounts, 'ba_trf_from');
const transferToAlias = alias(bankAccounts, 'ba_trf_to');

export async function loadLinkedVoucherMeta(
  tx: Transaction,
  voucherIds: readonly string[],
  accountLedgerId: string,
): Promise<Map<string, LinkedVoucherMeta>> {
  const meta = new Map<string, LinkedVoucherMeta>();
  if (voucherIds.length === 0) return meta;
  const ids = [...voucherIds];

  const [
    receiptRows,
    paymentRows,
    advanceRows,
    advanceReturnRows,
    reimbursementRows,
    expenseRows,
    claimRows,
    pettyCashRows,
    pettyRecRows,
    transferRows,
    materialRows,
    allLines,
  ] = await Promise.all([
    tx
      .select({
        voucherId: customerReceipts.voucherId,
        mode: customerReceipts.mode,
        reference: customerReceipts.reference,
        bankReference: customerReceipts.bankReference,
        chequeDate: customerReceipts.chequeDate,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(customerReceipts)
      .innerJoin(parties, eq(parties.id, customerReceipts.partyId))
      .where(inArray(customerReceipts.voucherId, ids)),
    tx
      .select({
        voucherId: supplierPayments.voucherId,
        mode: supplierPayments.mode,
        reference: supplierPayments.reference,
        bankReference: supplierPayments.bankReference,
        chequeDate: supplierPayments.chequeDate,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(supplierPayments)
      .innerJoin(parties, eq(parties.id, supplierPayments.partyId))
      .where(inArray(supplierPayments.voucherId, ids)),
    tx
      .select({
        voucherId: employeeAdvances.voucherId,
        mode: employeeAdvances.mode,
        reference: employeeAdvances.reference,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(employeeAdvances)
      .innerJoin(parties, eq(parties.id, employeeAdvances.employeeId))
      .where(inArray(employeeAdvances.voucherId, ids)),
    tx
      .select({
        voucherId: advanceReturns.voucherId,
        mode: advanceReturns.mode,
        reference: advanceReturns.reference,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(advanceReturns)
      .innerJoin(parties, eq(parties.id, advanceReturns.employeeId))
      .where(inArray(advanceReturns.voucherId, ids)),
    tx
      .select({
        voucherId: reimbursementPayments.voucherId,
        mode: reimbursementPayments.mode,
        reference: reimbursementPayments.reference,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(reimbursementPayments)
      .innerJoin(parties, eq(parties.id, reimbursementPayments.employeeId))
      .where(inArray(reimbursementPayments.voucherId, ids)),
    tx
      .select({
        voucherId: officeExpenses.voucherId,
        vendorName: officeExpenses.vendorName,
        reference: officeExpenses.reference,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(officeExpenses)
      .leftJoin(parties, eq(parties.id, officeExpenses.partyId))
      .where(inArray(officeExpenses.voucherId, ids)),
    tx
      .select({
        voucherId: expenseClaims.voucherId,
        settlementVoucherId: expenseClaims.settlementVoucherId,
        settlementMode: expenseClaims.settlementMode,
        settlementReference: expenseClaims.settlementReference,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(expenseClaims)
      .innerJoin(parties, eq(parties.id, expenseClaims.employeeId))
      .where(
        or(inArray(expenseClaims.voucherId, ids), inArray(expenseClaims.settlementVoucherId, ids)),
      ),
    tx
      .select({
        voucherId: pettyCashEntries.voucherId,
        mode: pettyCashEntries.mode,
        reference: pettyCashEntries.reference,
        payeeName: pettyCashEntries.payeeName,
        partyCode: parties.code,
        partyName: parties.name,
      })
      .from(pettyCashEntries)
      .leftJoin(parties, eq(parties.id, pettyCashEntries.partyId))
      .where(inArray(pettyCashEntries.voucherId, ids)),
    tx
      .select({
        voucherId: pettyCashReconciliations.voucherId,
        reconciliationNumber: pettyCashReconciliations.reconciliationNumber,
      })
      .from(pettyCashReconciliations)
      .where(inArray(pettyCashReconciliations.voucherId, ids)),
    tx
      .select({
        voucherId: accountTransfers.voucherId,
        transferNumber: accountTransfers.transferNumber,
        mode: accountTransfers.mode,
        reference: accountTransfers.reference,
        bankReference: accountTransfers.bankReference,
        chequeDate: accountTransfers.chequeDate,
        fromLedgerId: transferFromAlias.ledgerId,
        fromAccountName: transferFromAlias.name,
        toLedgerId: transferToAlias.ledgerId,
        toAccountName: transferToAlias.name,
      })
      .from(accountTransfers)
      .innerJoin(transferFromAlias, eq(transferFromAlias.id, accountTransfers.fromAccountId))
      .innerJoin(transferToAlias, eq(transferToAlias.id, accountTransfers.toAccountId))
      .where(inArray(accountTransfers.voucherId, ids)),
    tx
      .select({
        voucherId: materialMovements.voucherId,
        materialName: materials.name,
        notes: materialMovements.notes,
        projectName: projects.name,
      })
      .from(materialMovements)
      .innerJoin(materials, eq(materials.id, materialMovements.materialId))
      .innerJoin(projects, eq(projects.id, materialMovements.projectId))
      .where(inArray(materialMovements.voucherId, ids)),
    tx
      .select({
        voucherId: voucherLines.voucherId,
        ledgerId: voucherLines.ledgerId,
        ledgerName: lineLedgerAlias.name,
        partyCode: linePartyAlias.code,
        partyName: linePartyAlias.name,
      })
      .from(voucherLines)
      .innerJoin(lineLedgerAlias, eq(lineLedgerAlias.id, voucherLines.ledgerId))
      .leftJoin(linePartyAlias, eq(linePartyAlias.id, voucherLines.partyId))
      .where(inArray(voucherLines.voucherId, ids))
      .orderBy(asc(voucherLines.lineNo)),
  ]);

  for (const row of receiptRows) {
    meta.set(row.voucherId, {
      transactionKind: 'Receipt',
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      mode: row.mode,
      reference: row.reference,
      bankReference: row.bankReference,
      chequeDate: row.chequeDate,
    });
  }
  for (const row of paymentRows) {
    meta.set(row.voucherId, {
      transactionKind: 'Payment',
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      mode: row.mode,
      reference: row.reference,
      bankReference: row.bankReference,
      chequeDate: row.chequeDate,
    });
  }
  for (const row of advanceRows) {
    meta.set(row.voucherId, {
      transactionKind: 'Employee advance',
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      mode: row.mode,
      reference: row.reference,
    });
  }
  for (const row of advanceReturnRows) {
    meta.set(row.voucherId, {
      transactionKind: 'Advance return',
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      mode: row.mode,
      reference: row.reference,
    });
  }
  for (const row of reimbursementRows) {
    meta.set(row.voucherId, {
      transactionKind: 'Reimbursement',
      partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
      mode: row.mode,
      reference: row.reference,
    });
  }
  for (const row of expenseRows) {
    if (!row.voucherId) continue;
    meta.set(row.voucherId, {
      transactionKind: 'Office expense',
      partyName:
        row.partyCode && row.partyName
          ? partyLabel({ code: row.partyCode, name: row.partyName })
          : row.vendorName,
      mode: null,
      reference: row.reference,
    });
  }
  for (const row of claimRows) {
    const label = partyLabel({ code: row.partyCode, name: row.partyName });
    if (row.voucherId && !meta.has(row.voucherId)) {
      meta.set(row.voucherId, {
        transactionKind: 'Expense claim',
        partyName: label,
        mode: null,
        reference: '',
      });
    }
    if (row.settlementVoucherId && !meta.has(row.settlementVoucherId)) {
      meta.set(row.settlementVoucherId, {
        transactionKind: 'Claim settlement',
        partyName: label,
        mode: row.settlementMode ?? null,
        reference: row.settlementReference,
      });
    }
  }
  for (const row of pettyCashRows) {
    meta.set(row.voucherId, {
      transactionKind: 'Petty cash',
      partyName:
        row.partyCode && row.partyName
          ? partyLabel({ code: row.partyCode, name: row.partyName })
          : row.payeeName,
      mode: row.mode ?? null,
      reference: row.reference,
    });
  }
  for (const row of pettyRecRows) {
    if (!row.voucherId) continue;
    meta.set(row.voucherId, {
      transactionKind: 'Petty cash adj.',
      partyName: '',
      mode: null,
      reference: row.reconciliationNumber,
    });
  }
  for (const row of transferRows) {
    const isOutgoing = accountLedgerId === row.fromLedgerId;
    meta.set(row.voucherId, {
      transactionKind: 'Transfer',
      partyName: isOutgoing ? `To ${row.toAccountName}` : `From ${row.fromAccountName}`,
      mode: row.mode,
      reference: `${row.transferNumber} · ${row.reference}`,
      bankReference: row.bankReference,
      chequeDate: row.chequeDate,
    });
  }
  for (const row of materialRows) {
    if (!row.voucherId || meta.has(row.voucherId)) continue;
    const trimmedNotes = row.notes.trim();
    meta.set(row.voucherId, {
      transactionKind: 'Material',
      partyName: row.projectName,
      mode: null,
      reference: trimmedNotes ? `${row.materialName} — ${trimmedNotes}` : row.materialName,
    });
  }

  // Fallback for manual vouchers: pick tagged party on any line, else contra ledger name(s).
  const byVoucher = new Map<string, typeof allLines>();
  for (const line of allLines) {
    const bucket = byVoucher.get(line.voucherId) ?? [];
    bucket.push(line);
    byVoucher.set(line.voucherId, bucket);
  }
  for (const [voucherId, lines] of byVoucher) {
    if (meta.has(voucherId)) continue;
    const partyLine = lines.find((line) => line.partyCode && line.partyName);
    const partyName = partyLine
      ? partyLabel({ code: partyLine.partyCode!, name: partyLine.partyName! })
      : [
          ...new Set(
            lines
              .filter((line) => line.ledgerId !== accountLedgerId)
              .map((line) => line.ledgerName),
          ),
        ].join(', ');
    meta.set(voucherId, {
      transactionKind: '',
      partyName,
      mode: null,
      reference: '',
    });
  }

  return meta;
}

export async function loadBankAccountHistoryInTx(
  tx: Transaction,
  accountId: string,
  range: { from?: IsoDate; to?: IsoDate },
): Promise<BankAccountHistory | null> {
  const account = await loadBankAccountInTx(tx, accountId);
  if (!account) return null;

  const from = range.from ?? null;
  const to = range.to ?? null;

  const [openingRow] = await tx
    .select({
      amount: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
    })
    .from(openingBalances)
    .innerJoin(financialYears, eq(financialYears.id, openingBalances.financialYearId))
    .where(
      and(
        eq(openingBalances.ledgerId, account.ledgerId),
        from ? lte(financialYears.startDate, from) : undefined,
      ),
    );

  const [beforeRow] = from
    ? await tx
        .select({
          amount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
        })
        .from(voucherLines)
        .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
        .where(
          and(
            eq(voucherLines.ledgerId, account.ledgerId),
            eq(vouchers.status, 'posted'),
            sql`${vouchers.voucherDate} < ${from}`,
          ),
        )
    : [{ amount: '0' }];

  const lines = await tx
    .select({
      voucherId: vouchers.id,
      lineNo: voucherLines.lineNo,
      voucherDate: vouchers.voucherDate,
      voucherNumber: vouchers.number,
      voucherType: vouchers.type,
      narration: vouchers.narration,
      debitPaise: voucherLines.debitPaise,
      creditPaise: voucherLines.creditPaise,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        eq(voucherLines.ledgerId, account.ledgerId),
        eq(vouchers.status, 'posted'),
        from ? gte(vouchers.voucherDate, from) : undefined,
        to ? lte(vouchers.voucherDate, to) : undefined,
      ),
    )
    .orderBy(
      asc(vouchers.voucherDate),
      asc(vouchers.postedAt),
      asc(vouchers.createdAt),
      asc(voucherLines.lineNo),
    );

  const meta = await loadLinkedVoucherMeta(
    tx,
    [...new Set(lines.map((line) => line.voucherId))],
    account.ledgerId,
  );

  const enriched: BankAccountTransactionInputRow[] = lines.map((line) => {
    const linked = meta.get(line.voucherId);
    return {
      voucherId: line.voucherId,
      lineNo: line.lineNo,
      voucherDate: line.voucherDate,
      voucherNumber: line.voucherNumber,
      voucherType: line.voucherType,
      transactionKind: linked?.transactionKind || voucherTypeLabel(line.voucherType),
      partyName: linked?.partyName ?? '',
      mode: linked?.mode ?? null,
      reference: linked?.reference ?? '',
      bankReference: linked?.bankReference ?? '',
      chequeDate: linked?.chequeDate ?? null,
      narration: line.narration,
      debitPaise: line.debitPaise,
      creditPaise: line.creditPaise,
    };
  });

  const openingBalancePaise = Number(openingRow?.amount ?? 0) + Number(beforeRow?.amount ?? 0);

  return computeBankAccountHistory({
    account,
    from,
    to,
    openingBalancePaise,
    rows: enriched,
  });
}

async function resolveTargetAssetGroup(tx: Transaction, accountType: BankAccountType) {
  const preferredName = accountType === 'bank' ? 'Bank Accounts' : 'Cash-in-Hand';
  const [preferred] = await tx
    .select()
    .from(ledgerGroups)
    .where(and(eq(ledgerGroups.nature, 'asset'), eq(ledgerGroups.name, preferredName)))
    .limit(1);
  if (preferred) return preferred;
  return findPrimaryGroup(tx, 'asset');
}

async function findOrCreateOpeningEquityLedger(
  tx: Transaction,
  companyId: string,
  actor: Parameters<typeof recordAudit>[1]['actor'],
) {
  const [existing] = await tx
    .select()
    .from(ledgers)
    .where(sql`lower(${ledgers.name}) = 'opening balance equity'`)
    .limit(1);
  if (existing) return existing;

  const equityGroup = await findPrimaryGroup(tx, 'equity');
  if (!equityGroup) {
    throw sendError(400, 'VALIDATION_FAILED', 'No equity group exists in the chart of accounts.');
  }
  const ledgerId = uuidv7();
  const [created] = await tx
    .insert(ledgers)
    .values({
      id: ledgerId,
      companyId,
      groupId: equityGroup.id,
      name: 'Opening Balance Equity',
      nature: 'equity',
      requiredDimensions: [],
    })
    .returning();
  await recordAudit(tx, {
    companyId,
    entityType: 'ledger',
    entityId: created!.id,
    action: 'create',
    actor,
    changes: [
      { field: 'name', label: 'Ledger name', before: null, after: created!.name },
      { field: 'group', label: 'Group', before: null, after: equityGroup.name },
      { field: 'nature', label: 'Nature', before: null, after: 'Equity' },
    ],
  });
  return created!;
}

function formatSignedOpeningLabel(signedPaise: number): string {
  if (signedPaise === 0) return formatPaise(0);
  if (signedPaise < 0) return `${formatPaise(-signedPaise)} Cr`;
  return `${formatPaise(signedPaise)} Dr`;
}

async function applyOpeningBalancePairInTx(
  tx: Transaction,
  params: {
    companyId: string;
    ledgerId: string;
    ledgerName: string;
    openingBalancePaise: number;
    openingBalanceType: OpeningBalanceType;
    openingContraLedgerId: string | null;
    allowOverwrite: boolean;
    actor: Parameters<typeof recordAudit>[1]['actor'];
  },
) {
  const {
    companyId,
    ledgerId,
    ledgerName,
    openingBalancePaise,
    openingBalanceType,
    openingContraLedgerId,
    allowOverwrite,
    actor,
  } = params;
  const targetSigned = signedBankOpeningBalancePaise(openingBalancePaise, openingBalanceType);

  const year = await openingYear(tx);
  if (!year) {
    if (targetSigned === 0) return;
    throw validationError({
      openingBalancePaise: 'Create a financial year before entering an opening balance.',
    });
  }

  const [existingAssetOpening] = await tx
    .select()
    .from(openingBalances)
    .where(
      and(
        eq(openingBalances.financialYearId, year.id),
        eq(openingBalances.ledgerId, ledgerId),
        sql`${openingBalances.projectId} is null`,
      ),
    )
    .for('update');

  const prevSigned = existingAssetOpening
    ? existingAssetOpening.debitPaise - existingAssetOpening.creditPaise
    : 0;
  const delta = targetSigned - prevSigned;

  if (delta === 0) {
    if (!allowOverwrite && existingAssetOpening && targetSigned !== 0) {
      throw sendError(409, 'CONFLICT', 'This ledger already has an opening balance recorded.', {
        openingBalancePaise: 'This ledger already has an opening balance recorded.',
      });
    }
    return;
  }

  if (year.status === 'closed') {
    throw sendError(
      409,
      'YEAR_CLOSED',
      `Opening balances belong to ${year.label}, which is closed. The owner must reopen it first.`,
    );
  }

  if (!allowOverwrite && existingAssetOpening) {
    throw sendError(409, 'CONFLICT', 'This ledger already has an opening balance recorded.', {
      openingBalancePaise: 'This ledger already has an opening balance recorded.',
    });
  }

  let contraLedger: typeof ledgers.$inferSelect;
  if (openingContraLedgerId) {
    const [chosen] = await tx.select().from(ledgers).where(eq(ledgers.id, openingContraLedgerId));
    if (!chosen || chosen.id === ledgerId) {
      throw validationError({
        openingContraLedgerId: 'Choose a contra ledger separate from the account ledger.',
      });
    }
    contraLedger = chosen;
  } else {
    contraLedger = await findOrCreateOpeningEquityLedger(tx, companyId, actor);
  }

  const [maxRow] = await tx
    .select({ maxLine: sql<number>`coalesce(max(${openingBalances.lineNo}), 0)`.mapWith(Number) })
    .from(openingBalances)
    .where(eq(openingBalances.financialYearId, year.id));
  let nextLine = (maxRow?.maxLine ?? 0) + 1;

  if (targetSigned === 0) {
    if (existingAssetOpening) {
      await tx.delete(openingBalances).where(eq(openingBalances.id, existingAssetOpening.id));
    }
  } else {
    const nextDebit = targetSigned > 0 ? targetSigned : 0;
    const nextCredit = targetSigned < 0 ? -targetSigned : 0;
    if (existingAssetOpening) {
      await tx
        .update(openingBalances)
        .set({ debitPaise: nextDebit, creditPaise: nextCredit })
        .where(eq(openingBalances.id, existingAssetOpening.id));
    } else {
      await tx.insert(openingBalances).values({
        id: uuidv7(),
        companyId,
        financialYearId: year.id,
        ledgerId,
        projectId: null,
        lineNo: nextLine++,
        debitPaise: nextDebit,
        creditPaise: nextCredit,
      });
    }
  }

  const [existingContra] = await tx
    .select()
    .from(openingBalances)
    .where(
      and(
        eq(openingBalances.financialYearId, year.id),
        eq(openingBalances.ledgerId, contraLedger.id),
        sql`${openingBalances.projectId} is null`,
      ),
    )
    .for('update');

  const contraSigned = existingContra ? existingContra.debitPaise - existingContra.creditPaise : 0;
  const nextContraSigned = contraSigned - delta;

  if (!existingContra) {
    if (nextContraSigned !== 0) {
      await tx.insert(openingBalances).values({
        id: uuidv7(),
        companyId,
        financialYearId: year.id,
        ledgerId: contraLedger.id,
        projectId: null,
        lineNo: nextLine,
        debitPaise: nextContraSigned > 0 ? nextContraSigned : 0,
        creditPaise: nextContraSigned < 0 ? -nextContraSigned : 0,
      });
    }
  } else if (nextContraSigned === 0) {
    await tx.delete(openingBalances).where(eq(openingBalances.id, existingContra.id));
  } else if (nextContraSigned > 0) {
    await tx
      .update(openingBalances)
      .set({ debitPaise: nextContraSigned, creditPaise: 0 })
      .where(eq(openingBalances.id, existingContra.id));
  } else {
    await tx
      .update(openingBalances)
      .set({ debitPaise: 0, creditPaise: -nextContraSigned })
      .where(eq(openingBalances.id, existingContra.id));
  }

  await recordAudit(tx, {
    companyId,
    entityType: 'opening_balances',
    entityId: year.id,
    action: 'edit',
    actor,
    summary: `Opening balance ${formatSignedOpeningLabel(targetSigned)} recorded for ${ledgerName} (contra ${contraLedger.name})`,
  });
}

function accountAuditSnapshot(
  account: {
    accountType: BankAccountType;
    name: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
    branch: string;
    notes: string;
    active: boolean;
  },
  openingBalancePaise = 0,
) {
  return {
    accountType: bankAccountTypeLabel(account.accountType),
    name: account.name,
    openingBalance: formatSignedOpeningLabel(openingBalancePaise),
    bankName: account.bankName,
    accountNumber: account.accountNumber,
    ifsc: account.ifsc,
    branch: account.branch,
    notes: account.notes,
    active: account.active ? 'Active' : 'Inactive',
  };
}

export function registerBankAccountRoutes(app: FastifyInstance, options: BankAccountRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/bank-accounts';

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof BankAccountError) return reply.code(error.status).send(error.body);
    if ((error as { cause?: { code?: string; constraint?: string } }).cause?.code === '23505') {
      const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint ?? '';
      if (constraint === 'bank_accounts_company_ledger_key') {
        return reply.code(409).send({
          code: 'CONFLICT',
          message: 'This asset ledger is already linked to another cash or bank account.',
          fieldErrors: {
            ledgerId: 'This asset ledger is already linked to another cash or bank account.',
          },
        } satisfies ApiErrorBody);
      }
      return reply.code(409).send({
        code: 'CONFLICT',
        message: 'This company already has a cash or bank account with this name.',
        fieldErrors: {
          name: 'This company already has a cash or bank account with this name.',
        },
      } satisfies ApiErrorBody);
    }
    throw error;
  };

  app.get(base, allowed('view'), async (request) => {
    const query = listQuery.safeParse(request.query);
    const activeOnly = query.success && query.data.activeOnly === 'true';
    const accountType = query.success ? query.data.accountType : undefined;
    return withCompany(db, request.company!.id, async (tx) => {
      const accounts = await listBankAccountsInTx(tx, {
        companyId: request.company!.id,
        activeOnly,
        accountType,
      });
      return {
        accounts,
        totals: summarizeBankAccounts(accounts),
      } satisfies BankAccountListResponse;
    });
  });

  app.post(base, allowed('create'), async (request, reply) => {
    const parsed = createAccountBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the account details.',
      } satisfies ApiErrorBody);
    }

    const rawInput: BankAccountInput = {
      accountType: parsed.data.accountType as BankAccountType,
      name: parsed.data.name,
      ledgerId: parsed.data.ledgerId ?? null,
      openingBalancePaise: parsed.data.openingBalancePaise ?? 0,
      openingBalanceType: (parsed.data.openingBalanceType ?? 'debit') as OpeningBalanceType,
      openingContraLedgerId: parsed.data.openingContraLedgerId ?? null,
      bankName: parsed.data.bankName,
      accountNumber: parsed.data.accountNumber,
      ifsc: parsed.data.ifsc,
      branch: parsed.data.branch,
      notes: parsed.data.notes,
      active: parsed.data.active ?? true,
    };
    const input = normalizeBankAccountInput(rawInput);
    const fieldErrors = validateBankAccount(input);
    const uuid = z.uuid();
    if (input.ledgerId && !uuid.safeParse(input.ledgerId).success) {
      fieldErrors.ledgerId = 'Choose an asset ledger from this company.';
    }
    if (input.openingContraLedgerId && !uuid.safeParse(input.openingContraLedgerId).success) {
      fieldErrors.openingContraLedgerId = 'Choose a contra ledger from this company.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message:
          fieldErrors.name ??
          fieldErrors.accountType ??
          fieldErrors.bankName ??
          fieldErrors.ifsc ??
          fieldErrors.openingBalancePaise ??
          'Check the highlighted fields.',
        fieldErrors,
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const created = await withCompany(db, companyId, async (tx) => {
        const [dupName] = await tx
          .select({ id: bankAccounts.id })
          .from(bankAccounts)
          .where(sql`lower(${bankAccounts.name}) = ${input.name.toLowerCase()}`)
          .limit(1);
        if (dupName) {
          throw sendError(
            409,
            'CONFLICT',
            'This company already has a cash or bank account with this name.',
            { name: 'This company already has a cash or bank account with this name.' },
          );
        }

        let resolvedLedgerId = input.ledgerId ?? '';
        let resolvedLedgerName = input.name;

        if (resolvedLedgerId) {
          const [existingLedger] = await tx
            .select()
            .from(ledgers)
            .where(eq(ledgers.id, resolvedLedgerId));
          if (!existingLedger) {
            throw validationError({ ledgerId: 'Choose an asset ledger from this company.' });
          }
          if (existingLedger.nature !== 'asset') {
            throw validationError({
              ledgerId: 'Cash and bank accounts must link to an asset ledger.',
            });
          }
          const [alreadyLinked] = await tx
            .select({ id: bankAccounts.id })
            .from(bankAccounts)
            .where(eq(bankAccounts.ledgerId, resolvedLedgerId))
            .limit(1);
          if (alreadyLinked) {
            throw sendError(
              409,
              'CONFLICT',
              'This asset ledger is already linked to another cash or bank account.',
              {
                ledgerId: 'This asset ledger is already linked to another cash or bank account.',
              },
            );
          }
          resolvedLedgerName = existingLedger.name;
        } else {
          const [dupLedger] = await tx
            .select({ id: ledgers.id })
            .from(ledgers)
            .where(sql`lower(${ledgers.name}) = ${input.name.toLowerCase()}`)
            .limit(1);
          if (dupLedger) {
            throw sendError(
              409,
              'CONFLICT',
              'A ledger with this name already exists. Link that asset ledger or choose a different account name.',
              {
                name: 'A ledger with this name already exists. Link that asset ledger or choose a different account name.',
              },
            );
          }
          const group = await resolveTargetAssetGroup(tx, input.accountType);
          if (!group) {
            throw validationError({
              name: 'No asset group exists in the chart of accounts.',
            });
          }
          resolvedLedgerId = uuidv7();
          await tx.insert(ledgers).values({
            id: resolvedLedgerId,
            companyId,
            groupId: group.id,
            name: input.name,
            nature: 'asset',
            requiredDimensions: [],
          });
          await recordAudit(tx, {
            companyId,
            entityType: 'ledger',
            entityId: resolvedLedgerId,
            action: 'create',
            actor,
            changes: [
              { field: 'name', label: 'Ledger name', before: null, after: input.name },
              { field: 'group', label: 'Group', before: null, after: group.name },
              { field: 'nature', label: 'Nature', before: null, after: 'Asset' },
            ],
          });
        }

        const openingPaise = input.openingBalancePaise ?? 0;
        const openingType: OpeningBalanceType = input.openingBalanceType ?? 'debit';
        const signedOpening = signedBankOpeningBalancePaise(openingPaise, openingType);
        if (openingPaise > 0) {
          await applyOpeningBalancePairInTx(tx, {
            companyId,
            ledgerId: resolvedLedgerId,
            ledgerName: resolvedLedgerName,
            openingBalancePaise: openingPaise,
            openingBalanceType: openingType,
            openingContraLedgerId: input.openingContraLedgerId ?? null,
            allowOverwrite: false,
            actor,
          });
        }

        const id = uuidv7();
        const [inserted] = await tx
          .insert(bankAccounts)
          .values({
            id,
            companyId,
            ledgerId: resolvedLedgerId,
            accountType: input.accountType,
            name: input.name,
            bankName: input.bankName ?? '',
            accountNumber: input.accountNumber ?? '',
            ifsc: input.ifsc ?? '',
            branch: input.branch ?? '',
            notes: input.notes ?? '',
            active: input.active ?? true,
            createdBy: actor.id,
          })
          .returning();

        await recordAudit(tx, {
          companyId,
          entityType: 'bank_account',
          entityId: inserted!.id,
          action: 'create',
          actor,
          changes: diffRecords(
            null,
            accountAuditSnapshot(inserted!, signedOpening),
            BANK_ACCOUNT_AUDIT_FIELDS,
          ),
          summary: `Created ${bankAccountTypeLabel(inserted!.accountType).toLowerCase()} account ${inserted!.name}${
            signedOpening !== 0
              ? ` with opening balance ${formatSignedOpeningLabel(signedOpening)}`
              : ''
          }`,
        });

        return (await loadBankAccountInTx(tx, inserted!.id))!;
      });
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${base}/:accountId`, allowed('view'), async (request, reply) => {
    const params = accountParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const range = historyQuery.safeParse(request.query);
    if (!range.success || (range.data.from && range.data.to && range.data.from > range.data.to)) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a start date on or before the end date.',
      } satisfies ApiErrorBody);
    }

    const history = await withCompany(db, request.company!.id, (tx) =>
      loadBankAccountHistoryInTx(tx, params.data.accountId, {
        from: range.data.from,
        to: range.data.to,
      }),
    );
    return history ?? reply.code(404).send(NOT_FOUND);
  });

  app.get(`${base}/:accountId/audit`, allowed('view'), async (request, reply) => {
    const params = accountParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'bank_account', params.data.accountId),
    );
  });

  app.put(`${base}/:accountId`, allowed('edit'), async (request, reply) => {
    const params = accountParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = updateAccountBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the account details.',
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const updatedAccount = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.id, params.data.accountId))
          .for('update');
        if (!current) return null;

        const merged = normalizeBankAccountInput({
          accountType: (parsed.data.accountType ?? current.accountType) as BankAccountType,
          name: parsed.data.name ?? current.name,
          ...(parsed.data.openingBalancePaise !== undefined
            ? { openingBalancePaise: parsed.data.openingBalancePaise }
            : {}),
          ...(parsed.data.openingBalanceType !== undefined
            ? { openingBalanceType: parsed.data.openingBalanceType as OpeningBalanceType }
            : {}),
          openingContraLedgerId: parsed.data.openingContraLedgerId ?? null,
          bankName: parsed.data.bankName ?? current.bankName,
          accountNumber: parsed.data.accountNumber ?? current.accountNumber,
          ifsc: parsed.data.ifsc ?? current.ifsc,
          branch: parsed.data.branch ?? current.branch,
          notes: parsed.data.notes ?? current.notes,
          active: parsed.data.active ?? current.active,
        });

        const fieldErrors = validateBankAccount(merged, { isUpdate: true });
        const uuid = z.uuid();
        if (merged.openingContraLedgerId && !uuid.safeParse(merged.openingContraLedgerId).success) {
          fieldErrors.openingContraLedgerId = 'Choose a contra ledger from this company.';
        }
        if (Object.keys(fieldErrors).length > 0) {
          throw validationError(fieldErrors);
        }

        const [dupName] = await tx
          .select({ id: bankAccounts.id })
          .from(bankAccounts)
          .where(
            and(
              ne(bankAccounts.id, current.id),
              sql`lower(${bankAccounts.name}) = ${merged.name.toLowerCase()}`,
            ),
          )
          .limit(1);
        if (dupName) {
          throw sendError(
            409,
            'CONFLICT',
            'This company already has a cash or bank account with this name.',
            { name: 'This company already has a cash or bank account with this name.' },
          );
        }

        const beforeSnapshots = await computeBankAccountBalancesInTx(tx, [current.ledgerId]);
        const beforeOpeningSigned = beforeSnapshots.get(current.ledgerId)?.openingPaise ?? 0;

        let nextOpeningSigned = beforeOpeningSigned;
        if (parsed.data.openingBalancePaise !== undefined) {
          const nextOpeningType: OpeningBalanceType =
            (merged.openingBalanceType as OpeningBalanceType | undefined) ??
            (beforeOpeningSigned < 0 ? 'credit' : 'debit');
          nextOpeningSigned = signedBankOpeningBalancePaise(
            parsed.data.openingBalancePaise,
            nextOpeningType,
          );
          if (nextOpeningSigned !== beforeOpeningSigned) {
            const [linkedLedger] = await tx
              .select({ name: ledgers.name })
              .from(ledgers)
              .where(eq(ledgers.id, current.ledgerId))
              .limit(1);
            await applyOpeningBalancePairInTx(tx, {
              companyId,
              ledgerId: current.ledgerId,
              ledgerName: linkedLedger?.name ?? merged.name,
              openingBalancePaise: parsed.data.openingBalancePaise,
              openingBalanceType: nextOpeningType,
              openingContraLedgerId: merged.openingContraLedgerId ?? null,
              allowOverwrite: true,
              actor,
            });
          }
        }

        const nextActive = merged.active ?? current.active;
        const beforeSnap = accountAuditSnapshot(current, beforeOpeningSigned);
        const afterSnap = accountAuditSnapshot(
          {
            accountType: merged.accountType,
            name: merged.name,
            bankName: merged.bankName ?? '',
            accountNumber: merged.accountNumber ?? '',
            ifsc: merged.ifsc ?? '',
            branch: merged.branch ?? '',
            notes: merged.notes ?? '',
            active: nextActive,
          },
          nextOpeningSigned,
        );
        const changes = diffRecords(beforeSnap, afterSnap, BANK_ACCOUNT_AUDIT_FIELDS);
        if (changes.length === 0) {
          return loadBankAccountInTx(tx, current.id);
        }

        await tx
          .update(bankAccounts)
          .set({
            accountType: merged.accountType,
            name: merged.name,
            bankName: merged.bankName ?? '',
            accountNumber: merged.accountNumber ?? '',
            ifsc: merged.ifsc ?? '',
            branch: merged.branch ?? '',
            notes: merged.notes ?? '',
            active: nextActive,
            updatedAt: new Date(),
          })
          .where(eq(bankAccounts.id, current.id));

        const onlyStatusChanged = changes.length === 1 && changes[0]!.field === 'active';
        const action = onlyStatusChanged ? (nextActive ? 'reactivate' : 'deactivate') : 'edit';
        await recordAudit(tx, {
          companyId,
          entityType: 'bank_account',
          entityId: current.id,
          action,
          actor,
          changes,
        });

        return loadBankAccountInTx(tx, current.id);
      });

      return updatedAccount ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete(`${base}/:accountId`, allowed('edit'), async (request, reply) => {
    const params = accountParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const deleteLedger = (request.query as { deleteLedger?: string } | undefined)?.deleteLedger === 'true';
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(bankAccounts)
          .where(eq(bankAccounts.id, params.data.accountId))
          .for('update');
        if (!current) return null;

        const usage = await inspectLedgerVoucherUsageInTx(tx, current.ledgerId);
        if (usage.postedCount > 0 || usage.draftCount > 0) {
          throw new BankAccountError(409, {
            code: 'CONFLICT',
            message: formatVoucherUsageBlockMessage('account', usage),
          });
        }

        const [openingRow] = await tx
          .select({
            amount: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
          })
          .from(openingBalances)
          .where(eq(openingBalances.ledgerId, current.ledgerId));
        const openingSigned = Number(openingRow?.amount ?? 0);
        if (openingSigned !== 0) {
          throw new BankAccountError(409, {
            code: 'CONFLICT',
            message: `This account has an opening balance of ${formatSignedOpeningLabel(openingSigned)} and cannot be deleted. Edit the account and set its opening balance to ₹0.00 first, or set its status to Inactive.`,
          });
        }

        try {
          await tx.delete(bankAccounts).where(eq(bankAccounts.id, current.id));
        } catch (err) {
          const pgCode =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          if (pgCode === '23503') {
            throw new BankAccountError(409, {
              code: 'CONFLICT',
              message:
                'This account is referenced by statements or reconciliations and cannot be deleted. Set its status to Inactive instead.',
            });
          }
          throw err;
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'bank_account',
          entityId: current.id,
          action: 'delete',
          actor,
          summary: `Deleted ${current.accountType} account ${current.name}`,
        });

        let ledgerDeleted = false;
        if (deleteLedger) {
          try {
            ledgerDeleted = await tx.transaction(async (sp) => {
              const linkedFunds = await sp
                .select({ id: pettyCashFunds.id, name: pettyCashFunds.name })
                .from(pettyCashFunds)
                .where(eq(pettyCashFunds.ledgerId, current.ledgerId));
              if (linkedFunds.length > 0) {
                const fundIds = linkedFunds.map((f) => f.id);
                const [entryRef, recRef, matRef] = await Promise.all([
                  sp
                    .select({ id: pettyCashEntries.id })
                    .from(pettyCashEntries)
                    .where(
                      or(
                        inArray(pettyCashEntries.fundId, fundIds),
                        inArray(pettyCashEntries.counterpartyFundId, fundIds),
                      ),
                    )
                    .limit(1),
                  sp
                    .select({ id: pettyCashReconciliations.id })
                    .from(pettyCashReconciliations)
                    .where(inArray(pettyCashReconciliations.fundId, fundIds))
                    .limit(1),
                  sp
                    .select({ id: materialMovements.id })
                    .from(materialMovements)
                    .where(inArray(materialMovements.pettyCashFundId, fundIds))
                    .limit(1),
                ]);
                if (entryRef.length > 0 || recRef.length > 0 || matRef.length > 0) {
                  return false;
                }
                for (const fund of linkedFunds) {
                  await sp.delete(pettyCashFunds).where(eq(pettyCashFunds.id, fund.id));
                  await recordAudit(sp, {
                    companyId,
                    entityType: 'petty_cash',
                    entityId: fund.id,
                    action: 'delete',
                    actor,
                    summary: `Deleted unused petty cash fund ${fund.name} along with ${current.accountType} account ${current.name}`,
                  });
                }
              }

              const [ledgerRow] = await sp
                .select({ id: ledgers.id, name: ledgers.name })
                .from(ledgers)
                .where(eq(ledgers.id, current.ledgerId))
                .limit(1);
              if (!ledgerRow) return false;

              await sp
                .delete(openingBalances)
                .where(
                  and(
                    eq(openingBalances.ledgerId, current.ledgerId),
                    eq(openingBalances.debitPaise, 0),
                    eq(openingBalances.creditPaise, 0),
                  ),
                );
              await sp.delete(ledgers).where(eq(ledgers.id, current.ledgerId));
              await recordAudit(sp, {
                companyId,
                entityType: 'ledger',
                entityId: ledgerRow.id,
                action: 'delete',
                actor,
                summary: `Deleted unused ledger ${ledgerRow.name} along with ${current.accountType} account ${current.name}`,
              });
              return true;
            });
          } catch (err) {
            const pgCode =
              (err as { code?: string; cause?: { code?: string } })?.code ??
              (err as { cause?: { code?: string } })?.cause?.code;
            if (pgCode !== '23503') throw err;
            ledgerDeleted = false;
          }
        }

        return { deleted: true as const, id: current.id, ledgerDeleted };
      });
      return deleted ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });
}
