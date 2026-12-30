import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  bankAccounts,
  dimensionValues,
  expenseCategories,
  invoices,
  ledgerGroups,
  ledgers,
  materialMovements,
  openingBalances,
  parties,
  pettyCashEntries,
  pettyCashFunds,
  pettyCashReconciliations,
  projects,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  canManagePettyCashFund,
  canRecordPettyCash,
  computePettyCashCountDifference,
  diffRecords,
  forbiddenMessage,
  formatPaise,
  inactivePartyMessage,
  isInvoiceableParty,
  isPettyCashFundInProjectScope,
  isProjectScoped,
  nextPettyCashHandoverNumbers,
  nextPettyCashReconciliationNumber,
  nextPettyCashReplenishmentNumber,
  nextPettyCashReturnNumber,
  nextPettyCashVoucherNumber,
  normalizeBillableStatus,
  partyLabel,
  paymentModeLabel,
  PETTY_CASH_FUND_AUDIT_FIELDS,
  PETTY_CASH_RECONCILIATION_STATUS_LABELS,
  pettyCashCustodianLabel,
  pettyCashFundAuditView,
  pettyCashHandoverNarration,
  pettyCashHandoverPostingLines,
  pettyCashReconciliationNarration,
  pettyCashReconciliationPostingLines,
  pettyCashReplenishmentNarration,
  pettyCashReplenishmentPostingLines,
  pettyCashReturnNarration,
  pettyCashReturnPostingLines,
  pettyCashVoucherNarration,
  pettyCashVoucherPostingLines,
  summarizePettyCashMovements,
  toPettyCashFundSummary,
  validatePettyCashFund,
  validatePettyCashHandover,
  validatePettyCashReconciliation,
  validatePettyCashReplenishment,
  validatePettyCashReturn,
  validatePettyCashVoucher,
  type BillableStatus,
  type PaymentMode,
  type PermissionAction,
  type PettyCashEntry,
  type PettyCashFund,
  type PettyCashFundInput,
  type PettyCashFundSummary,
  type PettyCashHandoverInput,
  type PettyCashReconciliation,
  type PettyCashReconciliationInput,
  type PettyCashReplenishmentInput,
  type PettyCashReturnInput,
  type PettyCashSpendKind,
  type PettyCashVoucherInput,
  type ProjectCostCategory,
  type StoredDocument,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import {
  decodeUpload,
  listAttachments,
  readAttachment,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { listAudit, recordAudit } from '../audit/audit';
import {
  ensureBankAccountForLedgerInTx,
  inspectLedgerVoucherUsageInTx,
} from '../banking/accounts';
import { findPrimaryGroup } from '../chart/chart';
import { ensureDefaultExpenseCategories } from '../expenses/routes';
import { assignedProjectSet, findClosedCostBlockInTx } from '../projects/routes';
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
export interface PettyCashRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
  files?: FileStore;
}

const fundParams = z.object({ fundId: z.uuid() });
const entryParams = z.object({ fundId: z.uuid(), entryId: z.uuid() });
const entryAttachmentParams = z.object({
  fundId: z.uuid(),
  entryId: z.uuid(),
  attachmentId: z.uuid(),
});

const listFundsQuery = z.object({
  custodianId: z.uuid().optional(),
  activeOnly: z.enum(['true', 'false']).optional(),
});

const createFundBody = z.object({
  name: z.string().max(200).default(''),
  custodianId: z.string().max(100).default(''),
  ledgerId: z.string().max(100).default(''),
  createLedger: z.boolean().optional(),
  authorizedFloatPaise: z.number().default(Number.NaN),
  allowOverspend: z.boolean().optional(),
  departmentId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  active: z.boolean().optional(),
});

const updateFundBody = z.object({
  name: z.string().max(200).optional(),
  custodianId: z.string().max(100).optional(),
  authorizedFloatPaise: z.number().optional(),
  allowOverspend: z.boolean().optional(),
  departmentId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  active: z.boolean().optional(),
});

const replenishmentBody = z.object({
  entryType: z.enum(['float', 'replenishment']).optional(),
  entryDate: z.string().max(30).default(''),
  amountPaise: z.number().default(Number.NaN),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  sourceLedgerId: z.string().max(100).default(''),
  narration: z.string().max(1000).default(''),
});

const voucherBody = z.object({
  entryDate: z.string().max(30).default(''),
  spendKind: z.enum(['site_expense', 'self_ta']).optional(),
  categoryId: z.string().max(100).nullable().optional(),
  expenseLedgerId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
  payeeName: z.string().max(240).default(''),
  partyId: z.string().max(100).nullable().optional(),
  description: z.string().max(400).default(''),
  reference: z.string().max(200).default(''),
  narration: z.string().max(1000).default(''),
  departmentId: z.string().max(100).nullable().optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
  costCategory: z.string().max(40).nullable().optional(),
  billableStatus: z.string().max(40).optional(),
  clientId: z.string().max(100).nullable().optional(),
});

const returnBody = z.object({
  entryDate: z.string().max(30).default(''),
  amountPaise: z.number().default(Number.NaN),
  mode: z.string().max(30).default(''),
  reference: z.string().max(200).default(''),
  destinationLedgerId: z.string().max(100).default(''),
  narration: z.string().max(1000).default(''),
});

const handoverBody = z.object({
  entryDate: z.string().max(30).default(''),
  targetFundId: z.string().max(100).default(''),
  amountPaise: z.number().default(Number.NaN),
  mode: z.string().max(30).optional(),
  reference: z.string().max(200).default(''),
  narration: z.string().max(1000).default(''),
});

const reconciliationBody = z.object({
  countDate: z.string().max(30).default(''),
  countedPaise: z.number().default(Number.NaN),
  adjustmentLedgerId: z.string().max(100).nullable().optional(),
  notes: z.string().max(1000).default(''),
});

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Petty cash fund not found.' };
const ENTRY_NOT_FOUND: ApiErrorBody = {
  code: 'NOT_FOUND',
  message: 'Petty cash voucher not found.',
};

class PettyCashError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function invalid(errors: Record<string, string>): PettyCashError {
  const firstMessage =
    errors.form ??
    errors.name ??
    errors.custodianId ??
    errors.ledgerId ??
    errors.authorizedFloatPaise ??
    errors.entryDate ??
    errors.countDate ??
    errors.spendKind ??
    errors.categoryId ??
    errors.expenseLedgerId ??
    errors.sourceLedgerId ??
    errors.destinationLedgerId ??
    errors.targetFundId ??
    errors.adjustmentLedgerId ??
    errors.amountPaise ??
    errors.countedPaise ??
    errors.description ??
    errors.billableStatus ??
    errors.clientId ??
    errors.projectId ??
    errors.mode ??
    errors.reference ??
    Object.values(errors)[0] ??
    'Check the highlighted fields.';
  return new PettyCashError(400, {
    code: 'VALIDATION_FAILED',
    message: firstMessage,
    fieldErrors: errors,
  });
}

function fail(reply: FastifyReply, error: unknown, attemptedVoucherNumber = '') {
  if (error instanceof PettyCashError) {
    return reply.code(error.status).send(error.body);
  }
  if (error instanceof PostingError) {
    return reply
      .code(error.status)
      .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
  }
  if ((error as { cause?: { code?: string } }).cause?.code === '23505' && attemptedVoucherNumber) {
    return reply.code(409).send({
      code: 'DUPLICATE_VOUCHER_NUMBER',
      message: `Voucher number ${attemptedVoucherNumber} is already used. Change the next number in Voucher numbering, then try again.`,
    } satisfies ApiErrorBody);
  }
  throw error;
}

const fundLedgerAlias = alias(ledgers, 'pc_fund_ledger');
const fundDeptAlias = alias(dimensionValues, 'pc_fund_dept');
const fundSiteAlias = alias(dimensionValues, 'pc_fund_site');

const entrySourceLedgerAlias = alias(ledgers, 'pc_entry_source_ledger');
const entryExpenseLedgerAlias = alias(ledgers, 'pc_entry_expense_ledger');
const entryDeptAlias = alias(dimensionValues, 'pc_entry_dept');
const entrySiteAlias = alias(dimensionValues, 'pc_entry_site');
const entryClientAlias = alias(parties, 'pc_entry_client');
const entryBilledInvoiceAlias = alias(invoices, 'pc_entry_billed_invoice');
const entryCounterpartyFundAlias = alias(pettyCashFunds, 'pc_entry_counterparty_fund');
const entryCounterpartyCustodianAlias = alias(parties, 'pc_entry_counterparty_custodian');

const recAdjustmentLedgerAlias = alias(ledgers, 'pc_rec_adj_ledger');

async function loadLedgerFundCounts(
  tx: Transaction,
  ledgerIds: readonly string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const uniqueIds = [...new Set(ledgerIds)];
  if (uniqueIds.length === 0) return map;
  const rows = await tx
    .select({
      ledgerId: pettyCashFunds.ledgerId,
      count: sql<number>`count(*)::int`,
    })
    .from(pettyCashFunds)
    .where(inArray(pettyCashFunds.ledgerId, uniqueIds))
    .groupBy(pettyCashFunds.ledgerId);
  for (const row of rows) {
    map.set(row.ledgerId, row.count);
  }
  return map;
}

async function loadOpeningBalancesByLedger(
  tx: Transaction,
  ledgerIds: readonly string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const uniqueIds = [...new Set(ledgerIds)];
  if (uniqueIds.length === 0) return map;
  const rows = await tx
    .select({
      ledgerId: openingBalances.ledgerId,
      debitPaise: openingBalances.debitPaise,
      creditPaise: openingBalances.creditPaise,
    })
    .from(openingBalances)
    .where(inArray(openingBalances.ledgerId, uniqueIds));
  for (const row of rows) {
    map.set(row.ledgerId, (map.get(row.ledgerId) ?? 0) + row.debitPaise - row.creditPaise);
  }
  return map;
}

async function loadEntriesForFunds(
  tx: Transaction,
  fundIds: readonly string[],
): Promise<Map<string, PettyCashEntry[]>> {
  const byFund = new Map<string, PettyCashEntry[]>();
  if (fundIds.length === 0) return byFund;
  const rows = await tx
    .select({
      entry: pettyCashEntries,
      sourceLedgerName: entrySourceLedgerAlias.name,
      partyCode: parties.code,
      partyName: parties.name,
      categoryName: expenseCategories.name,
      expenseLedgerName: entryExpenseLedgerAlias.name,
      departmentName: entryDeptAlias.name,
      projectName: projects.name,
      siteName: entrySiteAlias.name,
      clientCode: entryClientAlias.code,
      clientName: entryClientAlias.name,
      billedInvoiceNumber: entryBilledInvoiceAlias.invoiceNumber,
      counterpartyFundName: entryCounterpartyFundAlias.name,
      counterpartyCustodianCode: entryCounterpartyCustodianAlias.code,
      counterpartyCustodianName: entryCounterpartyCustodianAlias.name,
      voucherNumber: vouchers.number,
    })
    .from(pettyCashEntries)
    .innerJoin(vouchers, eq(vouchers.id, pettyCashEntries.voucherId))
    .leftJoin(
      entrySourceLedgerAlias,
      eq(entrySourceLedgerAlias.id, pettyCashEntries.sourceLedgerId),
    )
    .leftJoin(parties, eq(parties.id, pettyCashEntries.partyId))
    .leftJoin(expenseCategories, eq(expenseCategories.id, pettyCashEntries.categoryId))
    .leftJoin(
      entryExpenseLedgerAlias,
      eq(entryExpenseLedgerAlias.id, pettyCashEntries.expenseLedgerId),
    )
    .leftJoin(entryDeptAlias, eq(entryDeptAlias.id, pettyCashEntries.departmentId))
    .leftJoin(projects, eq(projects.id, pettyCashEntries.projectId))
    .leftJoin(entrySiteAlias, eq(entrySiteAlias.id, pettyCashEntries.siteId))
    .leftJoin(entryClientAlias, eq(entryClientAlias.id, pettyCashEntries.clientId))
    .leftJoin(
      entryBilledInvoiceAlias,
      eq(entryBilledInvoiceAlias.id, pettyCashEntries.billedInvoiceId),
    )
    .leftJoin(
      entryCounterpartyFundAlias,
      eq(entryCounterpartyFundAlias.id, pettyCashEntries.counterpartyFundId),
    )
    .leftJoin(
      entryCounterpartyCustodianAlias,
      eq(entryCounterpartyCustodianAlias.id, entryCounterpartyFundAlias.custodianId),
    )
    .where(inArray(pettyCashEntries.fundId, [...fundIds]))
    .orderBy(
      desc(pettyCashEntries.entryDate),
      desc(pettyCashEntries.createdAt),
      desc(pettyCashEntries.entryNumber),
    );

  for (const row of rows) {
    const mapped: PettyCashEntry = {
      id: row.entry.id,
      companyId: row.entry.companyId,
      fundId: row.entry.fundId,
      entryType: row.entry.entryType,
      spendKind: row.entry.spendKind ?? null,
      counterpartyFundId: row.entry.counterpartyFundId ?? null,
      counterpartyFundName: row.counterpartyFundName ?? null,
      counterpartyCustodianName:
        row.counterpartyCustodianCode && row.counterpartyCustodianName
          ? partyLabel({
              code: row.counterpartyCustodianCode,
              name: row.counterpartyCustodianName,
            })
          : (row.counterpartyCustodianName ?? null),
      entryNumber: row.entry.entryNumber,
      entryDate: row.entry.entryDate,
      amountPaise: row.entry.amountPaise,
      mode: row.entry.mode,
      reference: row.entry.reference,
      sourceLedgerId: row.entry.sourceLedgerId,
      sourceLedgerName: row.sourceLedgerName ?? null,
      payeeName: row.entry.payeeName,
      partyId: row.entry.partyId,
      partyName:
        row.partyCode && row.partyName
          ? partyLabel({ code: row.partyCode, name: row.partyName })
          : null,
      categoryId: row.entry.categoryId,
      categoryName: row.categoryName ?? null,
      expenseLedgerId: row.entry.expenseLedgerId,
      expenseLedgerName: row.expenseLedgerName ?? null,
      description: row.entry.description,
      narration: row.entry.narration,
      departmentId: row.entry.departmentId,
      departmentName: row.departmentName ?? null,
      projectId: row.entry.projectId,
      projectName: row.projectName ?? null,
      siteId: row.entry.siteId,
      siteName: row.siteName ?? null,
      costCategory: row.entry.costCategory ?? null,
      billableStatus: row.entry.billableStatus,
      clientId: row.entry.clientId,
      clientName:
        row.clientCode && row.clientName
          ? partyLabel({ code: row.clientCode, name: row.clientName })
          : null,
      billedInvoiceId: row.entry.billedInvoiceId,
      billedInvoiceNumber: row.billedInvoiceNumber ?? null,
      voucher: { id: row.entry.voucherId, number: row.voucherNumber },
      createdAt: row.entry.createdAt.toISOString(),
    };
    const list = byFund.get(row.entry.fundId) ?? [];
    list.push(mapped);
    byFund.set(row.entry.fundId, list);
  }
  return byFund;
}

async function loadReconciliationsForFunds(
  tx: Transaction,
  fundIds: readonly string[],
): Promise<Map<string, PettyCashReconciliation[]>> {
  const byFund = new Map<string, PettyCashReconciliation[]>();
  if (fundIds.length === 0) return byFund;
  const rows = await tx
    .select({
      rec: pettyCashReconciliations,
      adjustmentLedgerName: recAdjustmentLedgerAlias.name,
      voucherNumber: vouchers.number,
    })
    .from(pettyCashReconciliations)
    .leftJoin(
      recAdjustmentLedgerAlias,
      eq(recAdjustmentLedgerAlias.id, pettyCashReconciliations.adjustmentLedgerId),
    )
    .leftJoin(vouchers, eq(vouchers.id, pettyCashReconciliations.voucherId))
    .where(inArray(pettyCashReconciliations.fundId, [...fundIds]))
    .orderBy(
      desc(pettyCashReconciliations.countDate),
      desc(pettyCashReconciliations.createdAt),
      desc(pettyCashReconciliations.reconciliationNumber),
    );

  for (const row of rows) {
    const { status } = computePettyCashCountDifference(row.rec.expectedPaise, row.rec.countedPaise);
    const mapped: PettyCashReconciliation = {
      id: row.rec.id,
      companyId: row.rec.companyId,
      fundId: row.rec.fundId,
      reconciliationNumber: row.rec.reconciliationNumber,
      countDate: row.rec.countDate,
      expectedPaise: row.rec.expectedPaise,
      countedPaise: row.rec.countedPaise,
      differencePaise: row.rec.differencePaise,
      status,
      adjustmentLedgerId: row.rec.adjustmentLedgerId,
      adjustmentLedgerName: row.adjustmentLedgerName ?? null,
      notes: row.rec.notes,
      voucher: row.rec.voucherId
        ? { id: row.rec.voucherId, number: row.voucherNumber ?? null }
        : null,
      createdAt: row.rec.createdAt.toISOString(),
    };
    const list = byFund.get(row.rec.fundId) ?? [];
    list.push(mapped);
    byFund.set(row.rec.fundId, list);
  }
  return byFund;
}

const fundBaseColumns = {
  fund: pettyCashFunds,
  custodianCode: parties.code,
  custodianName: parties.name,
  ledgerName: fundLedgerAlias.name,
  departmentName: fundDeptAlias.name,
  projectName: projects.name,
  siteName: fundSiteAlias.name,
};

export async function loadPettyCashFund(
  tx: Transaction,
  fundId: string,
): Promise<PettyCashFund | null> {
  const [row] = await tx
    .select(fundBaseColumns)
    .from(pettyCashFunds)
    .innerJoin(parties, eq(parties.id, pettyCashFunds.custodianId))
    .innerJoin(fundLedgerAlias, eq(fundLedgerAlias.id, pettyCashFunds.ledgerId))
    .leftJoin(fundDeptAlias, eq(fundDeptAlias.id, pettyCashFunds.departmentId))
    .leftJoin(projects, eq(projects.id, pettyCashFunds.projectId))
    .leftJoin(fundSiteAlias, eq(fundSiteAlias.id, pettyCashFunds.siteId))
    .where(eq(pettyCashFunds.id, fundId));

  if (!row) return null;

  const [openingMap, ledgerCounts, entriesMap, reconciliationsMap] = await Promise.all([
    loadOpeningBalancesByLedger(tx, [row.fund.ledgerId]),
    loadLedgerFundCounts(tx, [row.fund.ledgerId]),
    loadEntriesForFunds(tx, [fundId]),
    loadReconciliationsForFunds(tx, [fundId]),
  ]);

  const entries = entriesMap.get(fundId) ?? [];
  const reconciliations = reconciliationsMap.get(fundId) ?? [];
  const openingBalancePaise =
    (ledgerCounts.get(row.fund.ledgerId) ?? 1) === 1 ? (openingMap.get(row.fund.ledgerId) ?? 0) : 0;
  const summary = summarizePettyCashMovements(entries, reconciliations, {
    openingBalancePaise,
    authorizedFloatPaise: row.fund.authorizedFloatPaise,
  });

  return {
    id: row.fund.id,
    companyId: row.fund.companyId,
    name: row.fund.name,
    custodianId: row.fund.custodianId,
    custodianCode: row.custodianCode,
    custodianName: row.custodianName,
    ledgerId: row.fund.ledgerId,
    ledgerName: row.ledgerName,
    authorizedFloatPaise: row.fund.authorizedFloatPaise,
    allowOverspend: row.fund.allowOverspend,
    departmentId: row.fund.departmentId,
    departmentName: row.departmentName ?? null,
    projectId: row.fund.projectId,
    projectName: row.projectName ?? null,
    siteId: row.fund.siteId,
    siteName: row.siteName ?? null,
    active: row.fund.active,
    ...summary,
    createdAt: row.fund.createdAt.toISOString(),
    updatedAt: row.fund.updatedAt.toISOString(),
    entries,
    reconciliations,
  };
}

export async function listPettyCashFundsInTx(
  tx: Transaction,
  filter?: { custodianId?: string; activeOnly?: boolean },
): Promise<PettyCashFund[]> {
  const conditions: SQL[] = [];
  if (filter?.custodianId) conditions.push(eq(pettyCashFunds.custodianId, filter.custodianId));
  if (filter?.activeOnly) conditions.push(eq(pettyCashFunds.active, true));

  const rows = await tx
    .select(fundBaseColumns)
    .from(pettyCashFunds)
    .innerJoin(parties, eq(parties.id, pettyCashFunds.custodianId))
    .innerJoin(fundLedgerAlias, eq(fundLedgerAlias.id, pettyCashFunds.ledgerId))
    .leftJoin(fundDeptAlias, eq(fundDeptAlias.id, pettyCashFunds.departmentId))
    .leftJoin(projects, eq(projects.id, pettyCashFunds.projectId))
    .leftJoin(fundSiteAlias, eq(fundSiteAlias.id, pettyCashFunds.siteId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(pettyCashFunds.active), asc(pettyCashFunds.name));

  if (rows.length === 0) return [];

  const fundIds = rows.map((r) => r.fund.id);
  const ledgerIds = rows.map((r) => r.fund.ledgerId);
  const [openingMap, ledgerCounts, entriesMap, reconciliationsMap] = await Promise.all([
    loadOpeningBalancesByLedger(tx, ledgerIds),
    loadLedgerFundCounts(tx, ledgerIds),
    loadEntriesForFunds(tx, fundIds),
    loadReconciliationsForFunds(tx, fundIds),
  ]);

  return rows.map((row) => {
    const entries = entriesMap.get(row.fund.id) ?? [];
    const reconciliations = reconciliationsMap.get(row.fund.id) ?? [];
    const openingBalancePaise =
      (ledgerCounts.get(row.fund.ledgerId) ?? 1) === 1
        ? (openingMap.get(row.fund.ledgerId) ?? 0)
        : 0;
    const summary = summarizePettyCashMovements(entries, reconciliations, {
      openingBalancePaise,
      authorizedFloatPaise: row.fund.authorizedFloatPaise,
    });
    return {
      id: row.fund.id,
      companyId: row.fund.companyId,
      name: row.fund.name,
      custodianId: row.fund.custodianId,
      custodianCode: row.custodianCode,
      custodianName: row.custodianName,
      ledgerId: row.fund.ledgerId,
      ledgerName: row.ledgerName,
      authorizedFloatPaise: row.fund.authorizedFloatPaise,
      allowOverspend: row.fund.allowOverspend,
      departmentId: row.fund.departmentId,
      departmentName: row.departmentName ?? null,
      projectId: row.fund.projectId,
      projectName: row.projectName ?? null,
      siteId: row.fund.siteId,
      siteName: row.siteName ?? null,
      active: row.fund.active,
      ...summary,
      createdAt: row.fund.createdAt.toISOString(),
      updatedAt: row.fund.updatedAt.toISOString(),
      entries,
      reconciliations,
    };
  });
}

async function checkDimensionReferences(
  tx: Transaction,
  dims: {
    departmentId?: string | null;
    projectId?: string | null;
    siteId?: string | null;
  },
  errors: Record<string, string>,
  options?: { allowInactiveFund?: boolean },
) {
  const uuid = z.uuid();
  if (dims.departmentId) {
    const [dept] = uuid.safeParse(dims.departmentId).success
      ? await tx
          .select({ id: dimensionValues.id })
          .from(dimensionValues)
          .where(
            and(eq(dimensionValues.id, dims.departmentId), eq(dimensionValues.kind, 'department')),
          )
      : [];
    if (!dept) errors.departmentId = 'Choose a department from this company.';
  }
  if (dims.projectId) {
    const [project] = uuid.safeParse(dims.projectId).success
      ? await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, dims.projectId))
      : [];
    if (!project) errors.projectId = 'Choose a project from this company.';
  }
  if (dims.siteId) {
    const [site] = uuid.safeParse(dims.siteId).success
      ? await tx
          .select({ id: dimensionValues.id })
          .from(dimensionValues)
          .where(and(eq(dimensionValues.id, dims.siteId), eq(dimensionValues.kind, 'site')))
      : [];
    if (!site) errors.siteId = 'Choose a site from this company.';
  }
  if (!options?.allowInactiveFund && !errors.projectId && !errors.siteId) {
    const closedBlock = await findClosedCostBlockInTx(tx, {
      pairs: [
        {
          projectId: dims.projectId ?? null,
          siteId: dims.siteId ?? null,
          projectField: 'projectId',
          siteField: 'siteId',
        },
      ],
    });
    if (closedBlock) {
      const field = closedBlock.field ?? (closedBlock.target === 'site' ? 'siteId' : 'projectId');
      if (Object.keys(errors).length === 0 && closedBlock.code === 'PROJECT_CLOSED') {
        throw new PettyCashError(409, {
          code: 'PROJECT_CLOSED',
          message: closedBlock.message,
          fieldErrors: { [field]: closedBlock.message },
        });
      }
      errors[field] = closedBlock.message;
    }
  }
}

export async function deletePettyCashEntryInTx(
  tx: Transaction,
  companyId: string,
  entryId: string,
  actor: AuthUser,
  expectedFundId?: string,
): Promise<{ deleted: true; id: string } | null> {
  const [current] = await tx
    .select()
    .from(pettyCashEntries)
    .where(
      expectedFundId
        ? and(eq(pettyCashEntries.id, entryId), eq(pettyCashEntries.fundId, expectedFundId))
        : eq(pettyCashEntries.id, entryId),
    )
    .for('update');
  if (!current) return null;
  if (current.billedInvoiceId) {
    throw new LinkedVoucherDeleteError(
      409,
      'CONFLICT',
      'This petty cash voucher has been billed to a client invoice and cannot be deleted.',
    );
  }
  await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  await tx.delete(pettyCashEntries).where(eq(pettyCashEntries.id, current.id));
  await deleteLinkedVoucherInTx(tx, current.voucherId);
  await recordAudit(tx, {
    companyId,
    entityType: 'petty_cash',
    entityId: current.fundId,
    action: 'delete',
    actor,
    summary: `Deleted petty cash entry dated ${current.entryDate} (${formatPaise(current.amountPaise)})`,
  });
  return { deleted: true as const, id: current.id };
}

const editPettyCashEntryBody = z.object({
  entryDate: z.string().max(30).optional(),
  amountPaise: z.number().int().positive().optional(),
  description: z.string().max(400).optional(),
  reference: z.string().max(200).optional(),
  narration: z.string().max(1000).optional(),
  counterpartyLedgerId: z.string().max(100).optional(),
  projectId: z.string().max(100).nullable().optional(),
  siteId: z.string().max(100).nullable().optional(),
});

export function registerPettyCashRoutes(
  app: FastifyInstance,
  { db, companyAccess, files }: PettyCashRouteOptions,
) {
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  const allowedManage = () => ({
    preHandler: [
      ...companyAccess,
      async function checkManagePettyCash(request: FastifyRequest, reply: FastifyReply) {
        const { role } = request.company!;
        if (canManagePettyCashFund(role)) return;
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: forbiddenMessage(role!, 'accounting', 'edit'),
        } satisfies ApiErrorBody);
      },
    ],
  });

  const allowedRecord = () => ({
    preHandler: [
      ...companyAccess,
      async function checkRecordPettyCash(request: FastifyRequest, reply: FastifyReply) {
        const { role } = request.company!;
        if (canRecordPettyCash(role)) return;
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: forbiddenMessage(role!, 'accounting', 'post'),
        } satisfies ApiErrorBody);
      },
    ],
  });

  /** Lists petty cash funds with their custodian, authorized float, and live expected cash balance. */
  app.get('/c/:companyId/petty-cash', allowed('view'), async (request, reply) => {
    const parsedQuery = listFundsQuery.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Invalid petty cash filter.',
      } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const role = request.company!.role;

    const summaries = await withCompany(
      db,
      companyId,
      async (tx): Promise<PettyCashFundSummary[]> => {
        const funds = await listPettyCashFundsInTx(tx, {
          custodianId: parsedQuery.data.custodianId,
          activeOnly: parsedQuery.data.activeOnly === 'true',
        });
        const visible = isProjectScoped(role)
          ? await (async () => {
              const assigned = await assignedProjectSet(tx, request.auth!.user.id);
              return funds.filter((fund) => isPettyCashFundInProjectScope(fund, assigned));
            })()
          : funds;
        return visible.map(toPettyCashFundSummary);
      },
    );

    return summaries;
  });

  /** Creates a petty cash fund linked to an employee custodian and dedicated petty cash asset ledger. */
  app.post('/c/:companyId/petty-cash', allowedManage(), async (request, reply) => {
    const parsed = createFundBody.safeParse(request.body);
    const raw = parsed.success
      ? parsed.data
      : {
          name: '',
          custodianId: '',
          ledgerId: '',
          createLedger: false,
          authorizedFloatPaise: Number.NaN,
          allowOverspend: false,
          departmentId: null,
          projectId: null,
          siteId: null,
        };
    const input: PettyCashFundInput = {
      name: raw.name.trim(),
      custodianId: raw.custodianId.trim(),
      ledgerId: raw.ledgerId.trim(),
      createLedger: raw.createLedger ?? false,
      authorizedFloatPaise: Number.isFinite(raw.authorizedFloatPaise)
        ? Math.trunc(raw.authorizedFloatPaise)
        : Number.NaN,
      allowOverspend: raw.allowOverspend ?? false,
      departmentId: raw.departmentId?.trim() || null,
      projectId: raw.projectId?.trim() || null,
      siteId: raw.siteId?.trim() || null,
      active: raw.active ?? true,
    };

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const uuid = z.uuid();

    try {
      const created = await withCompany(db, companyId, async (tx) => {
        const [custodian] = uuid.safeParse(input.custodianId).success
          ? await tx
              .select({
                id: parties.id,
                code: parties.code,
                name: parties.name,
                type: parties.type,
                active: parties.active,
              })
              .from(parties)
              .where(eq(parties.id, input.custodianId))
          : [];

        const shouldCreateLedger = Boolean(input.createLedger && !input.ledgerId);
        const [ledger] =
          !shouldCreateLedger && uuid.safeParse(input.ledgerId).success
            ? await tx
                .select({ id: ledgers.id, nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.ledgerId))
            : [];

        const existing = await tx.select({ name: pettyCashFunds.name }).from(pettyCashFunds);

        const errors = validatePettyCashFund(input, {
          custodian,
          ledger,
          existingNames: existing.map((r) => r.name),
          allowSharedLedger: true,
        });

        await checkDimensionReferences(tx, input, errors);
        if (Object.keys(errors).length > 0) throw invalid(errors);

        let resolvedLedgerId = input.ledgerId;
        if (shouldCreateLedger) {
          const [existingLedger] = await tx
            .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
            .from(ledgers)
            .where(sql`lower(${ledgers.name}) = ${input.name.toLowerCase()}`)
            .limit(1);

          if (existingLedger) {
            if (existingLedger.nature !== 'asset') {
              throw invalid({
                name: 'A non-asset ledger with this name already exists. Choose a different fund name or link an existing ledger.',
              });
            }
            resolvedLedgerId = existingLedger.id;
          } else {
            const [cashGroup] = await tx
              .select()
              .from(ledgerGroups)
              .where(and(eq(ledgerGroups.nature, 'asset'), eq(ledgerGroups.name, 'Cash-in-Hand')))
              .limit(1);
            const targetGroup = cashGroup ?? (await findPrimaryGroup(tx, 'asset'));
            if (!targetGroup) {
              throw invalid({
                ledgerId: 'No asset group exists in the chart of accounts.',
              });
            }
            resolvedLedgerId = uuidv7();
            await tx.insert(ledgers).values({
              id: resolvedLedgerId,
              companyId,
              groupId: targetGroup.id,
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
                { field: 'group', label: 'Group', before: null, after: targetGroup.name },
                { field: 'nature', label: 'Nature', before: null, after: 'Asset' },
              ],
            });
          }
        }

        const id = uuidv7();
        await tx.insert(pettyCashFunds).values({
          id,
          companyId,
          name: input.name,
          custodianId: input.custodianId,
          ledgerId: resolvedLedgerId,
          authorizedFloatPaise: input.authorizedFloatPaise,
          allowOverspend: input.allowOverspend ?? false,
          departmentId: input.departmentId ?? null,
          projectId: input.projectId ?? null,
          siteId: input.siteId ?? null,
          active: input.active ?? true,
          createdBy: actor.id,
        });

        const loaded = (await loadPettyCashFund(tx, id))!;
        await ensureBankAccountForLedgerInTx(tx, {
          companyId,
          ledgerId: resolvedLedgerId,
          accountType: 'petty_cash',
          preferredName: loaded.ledgerName,
          active: input.active ?? true,
          actorId: actor.id,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'petty_cash',
          entityId: id,
          action: 'create',
          actor,
          changes: diffRecords(null, pettyCashFundAuditView(loaded), PETTY_CASH_FUND_AUDIT_FIELDS),
          summary: `Created petty cash fund ${loaded.name} (custodian ${pettyCashCustodianLabel(loaded)}, authorized float ${formatPaise(loaded.authorizedFloatPaise)})`,
        });

        return loaded;
      });
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Returns full petty cash fund detail including live expected balance, transactions, and cash counts. */
  app.get('/c/:companyId/petty-cash/:fundId', allowed('view'), async (request, reply) => {
    const params = fundParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const companyId = request.company!.id;
    const role = request.company!.role;
    const fund = await withCompany(db, companyId, async (tx) => {
      const loaded = await loadPettyCashFund(tx, params.data.fundId);
      if (!loaded) return null;
      if (isProjectScoped(role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isPettyCashFundInProjectScope(loaded, assigned)) return null;
      }
      return loaded;
    });

    return fund ?? reply.code(404).send(NOT_FOUND);
  });

  /** Updates petty cash fund custodian, name, authorized float, default dimensions, or active status. */
  app.put('/c/:companyId/petty-cash/:fundId', allowedManage(), async (request, reply) => {
    const params = fundParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = updateFundBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Invalid petty cash fund update.',
      } satisfies ApiErrorBody);
    }

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const uuid = z.uuid();

    try {
      const updated = await withCompany(db, companyId, async (tx) => {
        const before = await loadPettyCashFund(tx, params.data.fundId);
        if (!before) throw new PettyCashError(404, NOT_FOUND);

        const nextInput: PettyCashFundInput = {
          name: parsed.data.name !== undefined ? parsed.data.name.trim() : before.name,
          custodianId:
            parsed.data.custodianId !== undefined
              ? parsed.data.custodianId.trim()
              : before.custodianId,
          ledgerId: before.ledgerId,
          authorizedFloatPaise:
            parsed.data.authorizedFloatPaise !== undefined
              ? Number.isFinite(parsed.data.authorizedFloatPaise)
                ? Math.trunc(parsed.data.authorizedFloatPaise)
                : Number.NaN
              : before.authorizedFloatPaise,
          allowOverspend: parsed.data.allowOverspend ?? before.allowOverspend ?? false,
          departmentId:
            parsed.data.departmentId !== undefined
              ? parsed.data.departmentId?.trim() || null
              : before.departmentId,
          projectId:
            parsed.data.projectId !== undefined
              ? parsed.data.projectId?.trim() || null
              : before.projectId,
          siteId:
            parsed.data.siteId !== undefined ? parsed.data.siteId?.trim() || null : before.siteId,
          active: parsed.data.active ?? before.active,
        };

        const [custodian] = uuid.safeParse(nextInput.custodianId).success
          ? await tx
              .select({
                id: parties.id,
                type: parties.type,
                active: parties.active,
              })
              .from(parties)
              .where(eq(parties.id, nextInput.custodianId))
          : [];

        const [ledger] = await tx
          .select({ id: ledgers.id, nature: ledgers.nature })
          .from(ledgers)
          .where(eq(ledgers.id, before.ledgerId));

        const otherFunds = await tx
          .select({ name: pettyCashFunds.name })
          .from(pettyCashFunds)
          .where(ne(pettyCashFunds.id, before.id));

        const errors = validatePettyCashFund(nextInput, {
          custodian,
          ledger,
          existingNames: otherFunds.map((r) => r.name),
          allowSharedLedger: true,
        });
        await checkDimensionReferences(tx, nextInput, errors, {
          allowInactiveFund: nextInput.active === false,
        });
        if (Object.keys(errors).length > 0) throw invalid(errors);

        await tx
          .update(pettyCashFunds)
          .set({
            name: nextInput.name,
            custodianId: nextInput.custodianId,
            authorizedFloatPaise: nextInput.authorizedFloatPaise,
            allowOverspend: nextInput.allowOverspend ?? false,
            departmentId: nextInput.departmentId ?? null,
            projectId: nextInput.projectId ?? null,
            siteId: nextInput.siteId ?? null,
            active: nextInput.active ?? true,
            updatedAt: new Date(),
          })
          .where(eq(pettyCashFunds.id, before.id));

        const after = (await loadPettyCashFund(tx, before.id))!;
        if (nextInput.active !== false) {
          await ensureBankAccountForLedgerInTx(tx, {
            companyId,
            ledgerId: before.ledgerId,
            accountType: 'petty_cash',
            preferredName: after.ledgerName,
            active: true,
            actorId: actor.id,
          });
        }
        const changes = diffRecords(
          pettyCashFundAuditView(before),
          pettyCashFundAuditView(after),
          PETTY_CASH_FUND_AUDIT_FIELDS,
        );
        if (changes.length > 0) {
          const action =
            before.active !== after.active ? (after.active ? 'reactivate' : 'deactivate') : 'edit';
          await recordAudit(tx, {
            companyId,
            entityType: 'petty_cash',
            entityId: before.id,
            action,
            actor,
            changes,
          });
        }

        return after;
      });
      return updated;
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Deletes an unused petty cash fund (no entries, reconciliations, or material movements). */
  app.delete('/c/:companyId/petty-cash/:fundId', allowedManage(), async (request, reply) => {
    const params = fundParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const deleteAccount =
      (request.query as { deleteAccount?: string } | undefined)?.deleteAccount === 'true';
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(pettyCashFunds)
          .where(eq(pettyCashFunds.id, params.data.fundId))
          .for('update');
        if (!current) return null;

        const [entryCountRow, recCountRow, matCountRow] = await Promise.all([
          tx
            .select({ count: sql<number>`count(*)::int` })
            .from(pettyCashEntries)
            .where(
              or(
                eq(pettyCashEntries.fundId, current.id),
                eq(pettyCashEntries.counterpartyFundId, current.id),
              ),
            ),
          tx
            .select({ count: sql<number>`count(*)::int` })
            .from(pettyCashReconciliations)
            .where(eq(pettyCashReconciliations.fundId, current.id)),
          tx
            .select({ count: sql<number>`count(*)::int` })
            .from(materialMovements)
            .where(eq(materialMovements.pettyCashFundId, current.id)),
        ]);

        const entryCount = Number(entryCountRow[0]?.count ?? 0);
        if (entryCount > 0) {
          throw new PettyCashError(409, {
            code: 'CONFLICT',
            message: `This petty cash fund has ${entryCount} entry(ies) and cannot be deleted. Delete those entries first or set the fund status to Inactive.`,
          });
        }
        const recCount = Number(recCountRow[0]?.count ?? 0);
        if (recCount > 0) {
          throw new PettyCashError(409, {
            code: 'CONFLICT',
            message: `This petty cash fund has ${recCount} cash count reconciliation(s) and cannot be deleted. Set the fund status to Inactive instead.`,
          });
        }
        const matCount = Number(matCountRow[0]?.count ?? 0);
        if (matCount > 0) {
          throw new PettyCashError(409, {
            code: 'CONFLICT',
            message: `This petty cash fund is referenced by ${matCount} material movement(s) and cannot be deleted. Set the fund status to Inactive instead.`,
          });
        }

        try {
          await tx.delete(pettyCashFunds).where(eq(pettyCashFunds.id, current.id));
        } catch (err) {
          const pgCode =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          if (pgCode === '23503') {
            throw new PettyCashError(409, {
              code: 'CONFLICT',
              message:
                'This petty cash fund is still referenced by other records and cannot be deleted. Set the fund status to Inactive instead.',
            });
          }
          throw err;
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'petty_cash',
          entityId: current.id,
          action: 'delete',
          actor,
          summary: `Deleted petty cash fund ${current.name}`,
        });

        let accountDeleted = false;
        let ledgerDeleted = false;
        if (deleteAccount) {
          try {
            const cleanup = await tx.transaction(async (sp) => {
              const [otherFund] = await sp
                .select({ id: pettyCashFunds.id })
                .from(pettyCashFunds)
                .where(eq(pettyCashFunds.ledgerId, current.ledgerId))
                .limit(1);
              if (otherFund) return { accountDeleted: false, ledgerDeleted: false };

              const usage = await inspectLedgerVoucherUsageInTx(sp, current.ledgerId);
              if (usage.postedCount > 0 || usage.draftCount > 0) {
                return { accountDeleted: false, ledgerDeleted: false };
              }

              const [openingAgg] = await sp
                .select({
                  net: sql<string>`coalesce(sum(${openingBalances.debitPaise} - ${openingBalances.creditPaise}), 0)`,
                })
                .from(openingBalances)
                .where(eq(openingBalances.ledgerId, current.ledgerId));
              if (Number(openingAgg?.net ?? 0) !== 0) {
                return { accountDeleted: false, ledgerDeleted: false };
              }

              let removedAccount = false;
              const [linkedAccount] = await sp
                .select({ id: bankAccounts.id, name: bankAccounts.name })
                .from(bankAccounts)
                .where(eq(bankAccounts.ledgerId, current.ledgerId))
                .limit(1);
              if (linkedAccount) {
                await sp.delete(bankAccounts).where(eq(bankAccounts.id, linkedAccount.id));
                await recordAudit(sp, {
                  companyId,
                  entityType: 'bank_account',
                  entityId: linkedAccount.id,
                  action: 'delete',
                  actor,
                  summary: `Deleted unused petty_cash account ${linkedAccount.name} along with petty cash fund ${current.name}`,
                });
                removedAccount = true;
              }

              let removedLedger = false;
              const [ledgerRow] = await sp
                .select({ id: ledgers.id, name: ledgers.name })
                .from(ledgers)
                .where(eq(ledgers.id, current.ledgerId))
                .limit(1);
              if (ledgerRow) {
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
                  summary: `Deleted unused ledger ${ledgerRow.name} along with petty cash fund ${current.name}`,
                });
                removedLedger = true;
              }

              return { accountDeleted: removedAccount, ledgerDeleted: removedLedger };
            });
            accountDeleted = cleanup.accountDeleted;
            ledgerDeleted = cleanup.ledgerDeleted;
          } catch (err) {
            const pgCode =
              (err as { code?: string; cause?: { code?: string } })?.code ??
              (err as { cause?: { code?: string } })?.cause?.code;
            if (pgCode !== '23503') throw err;
            accountDeleted = false;
            ledgerDeleted = false;
          }
        }

        return { deleted: true as const, id: current.id, accountDeleted, ledgerDeleted };
      });
      return deleted ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Audit trail for a petty cash fund (including floats, vouchers, receipts, and cash counts). */
  app.get('/c/:companyId/petty-cash/:fundId/history', allowed('view'), async (request, reply) => {
    const params = fundParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const companyId = request.company!.id;
    const role = request.company!.role;
    const history = await withCompany(db, companyId, async (tx) => {
      const loaded = await loadPettyCashFund(tx, params.data.fundId);
      if (!loaded) return null;
      if (isProjectScoped(role)) {
        const assigned = await assignedProjectSet(tx, request.auth!.user.id);
        if (!isPettyCashFundInProjectScope(loaded, assigned)) return null;
      }
      return listAudit(tx, 'petty_cash', params.data.fundId);
    });

    return history ?? reply.code(404).send(NOT_FOUND);
  });

  /** Issues an initial float or replenishment from a cash/bank asset ledger into the petty cash fund. */
  app.post(
    '/c/:companyId/petty-cash/:fundId/replenishments',
    allowedRecord(),
    async (request, reply) => {
      const params = fundParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const parsed = replenishmentBody.safeParse(request.body);
      const raw = parsed.success
        ? parsed.data
        : {
            entryType: undefined,
            entryDate: '',
            amountPaise: Number.NaN,
            mode: '',
            reference: '',
            sourceLedgerId: '',
            narration: '',
          };

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const uuid = z.uuid();
      const attempt = { number: '' };

      try {
        const updatedFund = await withCompany(db, companyId, async (tx) => {
          const [locked] = await tx
            .select()
            .from(pettyCashFunds)
            .where(eq(pettyCashFunds.id, params.data.fundId))
            .for('update');
          if (!locked) throw new PettyCashError(404, NOT_FOUND);

          const beforeFund = (await loadPettyCashFund(tx, locked.id))!;
          const hasPriorTopUps = beforeFund.entries.some(
            (e) => e.entryType === 'float' || e.entryType === 'replenishment',
          );
          const resolvedEntryType: 'float' | 'replenishment' =
            raw.entryType ?? (hasPriorTopUps ? 'replenishment' : 'float');

          const input: PettyCashReplenishmentInput = {
            entryType: resolvedEntryType,
            entryDate: raw.entryDate.trim(),
            amountPaise: Number.isFinite(raw.amountPaise)
              ? Math.trunc(raw.amountPaise)
              : Number.NaN,
            mode: raw.mode.trim() as PaymentMode,
            reference: raw.reference.trim(),
            sourceLedgerId: raw.sourceLedgerId.trim(),
            narration: raw.narration.trim(),
          };

          const [sourceLedger] = uuid.safeParse(input.sourceLedgerId).success
            ? await tx
                .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
                .from(ledgers)
                .where(eq(ledgers.id, input.sourceLedgerId))
            : [];

          const errors = validatePettyCashReplenishment(input, {
            fundLedgerId: locked.ledgerId,
            fundActive: locked.active,
            sourceLedger,
          });
          if (Object.keys(errors).length > 0) throw invalid(errors);

          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`petty-cash-topup-seq:${companyId}`}))`,
          );
          const existingNumbers = await tx
            .select({ entryNumber: pettyCashEntries.entryNumber })
            .from(pettyCashEntries)
            .where(inArray(pettyCashEntries.entryType, ['float', 'replenishment']));
          const entryNumber = nextPettyCashReplenishmentNumber(
            existingNumbers.map((r) => r.entryNumber),
          );

          const voucherId = uuidv7();
          const voucherNarration = pettyCashReplenishmentNarration({
            entryNumber,
            entryType: resolvedEntryType,
            fundName: beforeFund.name,
            custodianName: beforeFund.custodianName,
            narration: input.narration,
          });

          await tx.insert(vouchers).values({
            id: voucherId,
            companyId,
            type: 'payment',
            status: 'draft',
            voucherDate: input.entryDate,
            narration: voucherNarration,
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            voucherId,
            pettyCashReplenishmentPostingLines({
              fundLedgerId: locked.ledgerId,
              sourceLedgerId: input.sourceLedgerId,
              amountPaise: input.amountPaise,
              custodianId: locked.custodianId,
            }),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
          const voucherNumber = await postDraft(tx, draft!, actor, attempt);

          const entryId = uuidv7();
          await tx.insert(pettyCashEntries).values({
            id: entryId,
            companyId,
            fundId: locked.id,
            entryType: resolvedEntryType,
            entryNumber,
            entryDate: input.entryDate,
            amountPaise: input.amountPaise,
            mode: input.mode,
            reference: input.reference ?? '',
            sourceLedgerId: input.sourceLedgerId,
            description:
              resolvedEntryType === 'float'
                ? 'Initial petty cash float'
                : 'Petty cash replenishment',
            narration: input.narration ?? '',
            departmentId: locked.departmentId,
            projectId: locked.projectId,
            siteId: locked.siteId,
            voucherId,
            createdBy: actor.id,
          });

          await tx
            .update(pettyCashFunds)
            .set({ updatedAt: new Date() })
            .where(eq(pettyCashFunds.id, locked.id));

          const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}`;
          const label = resolvedEntryType === 'float' ? 'Issued initial float' : 'Replenished';
          await recordAudit(tx, {
            companyId,
            entityType: 'petty_cash',
            entityId: locked.id,
            action: 'post',
            actor,
            summary: `${label} ${formatPaise(input.amountPaise)} (${entryNumber}) from ${sourceLedger!.name} via ${how} (voucher ${voucherNumber})`,
          });

          return (await loadPettyCashFund(tx, locked.id))!;
        });
        return reply.code(201).send(updatedFund);
      } catch (error) {
        return fail(reply, error, attempt.number);
      }
    },
  );

  /** Records a petty cash expense voucher with expense category mapping and posts its payment voucher. */
  app.post('/c/:companyId/petty-cash/:fundId/vouchers', allowedRecord(), async (request, reply) => {
    const params = fundParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const parsed = voucherBody.safeParse(request.body);
    const raw = parsed.success
      ? parsed.data
      : {
          entryDate: '',
          spendKind: undefined,
          categoryId: '',
          expenseLedgerId: '',
          amountPaise: Number.NaN,
          payeeName: '',
          partyId: null,
          description: '',
          reference: '',
          narration: '',
          departmentId: null,
          projectId: null,
          siteId: null,
          costCategory: null,
        };

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const uuid = z.uuid();
    const attempt = { number: '' };

    try {
      const result = await withCompany(db, companyId, async (tx) => {
        await ensureDefaultExpenseCategories(tx, companyId);

        const [locked] = await tx
          .select()
          .from(pettyCashFunds)
          .where(eq(pettyCashFunds.id, params.data.fundId))
          .for('update');
        if (!locked) throw new PettyCashError(404, NOT_FOUND);

        const beforeFund = (await loadPettyCashFund(tx, locked.id))!;
        const spendKind: PettyCashSpendKind = raw.spendKind ?? 'site_expense';
        const rawCategoryId = raw.categoryId?.trim() ?? '';

        const input: PettyCashVoucherInput = {
          entryDate: raw.entryDate.trim(),
          spendKind,
          categoryId: rawCategoryId || null,
          expenseLedgerId: raw.expenseLedgerId.trim(),
          amountPaise: Number.isFinite(raw.amountPaise) ? Math.trunc(raw.amountPaise) : Number.NaN,
          payeeName:
            raw.payeeName.trim() || (spendKind === 'self_ta' ? beforeFund.custodianName : ''),
          partyId: raw.partyId?.trim() || (spendKind === 'self_ta' ? locked.custodianId : null),
          description: raw.description.trim(),
          reference: raw.reference.trim(),
          narration: raw.narration.trim(),
          departmentId: raw.departmentId?.trim() || null,
          projectId: raw.projectId?.trim() || null,
          siteId: raw.siteId?.trim() || null,
          costCategory:
            ((raw.costCategory?.trim() || null) as ProjectCostCategory | null) ??
            (spendKind === 'self_ta' && (raw.projectId?.trim() || locked.projectId)
              ? 'travel'
              : null),
          ...(raw.billableStatus !== undefined
            ? { billableStatus: raw.billableStatus.trim() as BillableStatus }
            : {}),
          clientId: raw.clientId?.trim() || null,
        };

        const [category] =
          rawCategoryId && uuid.safeParse(rawCategoryId).success
            ? await tx
                .select({
                  id: expenseCategories.id,
                  name: expenseCategories.name,
                  active: expenseCategories.active,
                })
                .from(expenseCategories)
                .where(eq(expenseCategories.id, rawCategoryId))
            : [];

        const [expenseLedger] = uuid.safeParse(input.expenseLedgerId).success
          ? await tx
              .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
              .from(ledgers)
              .where(eq(ledgers.id, input.expenseLedgerId))
          : [];

        const errors = validatePettyCashVoucher(input, {
          fundLedgerId: locked.ledgerId,
          fundActive: locked.active,
          categoryActive: category?.active,
          expenseLedger,
          availableBalancePaise: beforeFund.expectedBalancePaise,
          allowOverspend: locked.allowOverspend,
        });

        if (input.partyId) {
          const [party] = uuid.safeParse(input.partyId).success
            ? await tx
                .select({
                  id: parties.id,
                  code: parties.code,
                  name: parties.name,
                  active: parties.active,
                })
                .from(parties)
                .where(eq(parties.id, input.partyId))
            : [];
          if (!party) {
            errors.partyId = 'Choose a party from this company.';
          } else if (!party.active) {
            errors.partyId = inactivePartyMessage(party);
          }
        }

        if (input.clientId) {
          const [client] = uuid.safeParse(input.clientId).success
            ? await tx
                .select({
                  id: parties.id,
                  code: parties.code,
                  name: parties.name,
                  type: parties.type,
                  active: parties.active,
                })
                .from(parties)
                .where(eq(parties.id, input.clientId))
            : [];
          if (!client) {
            errors.clientId = 'Choose a client from this company.';
          } else if (!client.active) {
            errors.clientId = inactivePartyMessage(client);
          } else if (!isInvoiceableParty(client.type)) {
            errors.clientId = 'Choose a customer party as the client.';
          }
        }

        await checkDimensionReferences(tx, input, errors);
        if (Object.keys(errors).length > 0) throw invalid(errors);

        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`petty-cash-voucher-seq:${companyId}`}))`,
        );
        const existingNumbers = await tx
          .select({ entryNumber: pettyCashEntries.entryNumber })
          .from(pettyCashEntries)
          .where(eq(pettyCashEntries.entryType, 'expense'));
        const entryNumber = nextPettyCashVoucherNumber(existingNumbers.map((r) => r.entryNumber));

        const voucherId = uuidv7();
        const voucherNarration = pettyCashVoucherNarration({
          entryNumber,
          fundName: beforeFund.name,
          categoryName: category?.name ?? null,
          spendKind,
          description: input.description,
          payeeName: input.payeeName,
          narration: input.narration,
        });

        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'payment',
          status: 'draft',
          voucherDate: input.entryDate,
          narration: voucherNarration,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          pettyCashVoucherPostingLines({
            fundLedgerId: locked.ledgerId,
            expenseLedgerId: input.expenseLedgerId,
            amountPaise: input.amountPaise,
            partyId: input.partyId,
            custodianId: locked.custodianId,
            departmentId: input.departmentId,
            projectId: input.projectId,
            siteId: input.siteId,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const voucherNumber = await postDraft(tx, draft!, actor, attempt);

        const entryId = uuidv7();
        await tx.insert(pettyCashEntries).values({
          id: entryId,
          companyId,
          fundId: locked.id,
          entryType: 'expense',
          spendKind,
          entryNumber,
          entryDate: input.entryDate,
          amountPaise: input.amountPaise,
          reference: input.reference ?? '',
          payeeName: input.payeeName ?? '',
          partyId: input.partyId ?? null,
          categoryId: category?.id ?? null,
          expenseLedgerId: input.expenseLedgerId,
          description: input.description,
          narration: input.narration ?? '',
          departmentId: input.departmentId ?? null,
          projectId: input.projectId ?? null,
          siteId: input.siteId ?? null,
          costCategory: input.costCategory ?? null,
          billableStatus: normalizeBillableStatus(input.billableStatus),
          clientId: input.clientId ?? null,
          voucherId,
          createdBy: actor.id,
        });

        await tx
          .update(pettyCashFunds)
          .set({ updatedAt: new Date() })
          .where(eq(pettyCashFunds.id, locked.id));

        const kindSummary = category?.name ?? (spendKind === 'self_ta' ? 'Self TA' : 'Petty cash');
        await recordAudit(tx, {
          companyId,
          entityType: 'petty_cash',
          entityId: locked.id,
          action: 'post',
          actor,
          summary: `Recorded petty cash voucher ${entryNumber} (${kindSummary}: ${input.description}) for ${formatPaise(input.amountPaise)} (voucher ${voucherNumber})`,
        });

        const updatedFund = (await loadPettyCashFund(tx, locked.id))!;
        const createdEntry = updatedFund.entries.find((e) => e.id === entryId)!;
        return { fund: updatedFund, entry: createdEntry };
      });
      return reply.code(201).send(result);
    } catch (error) {
      return fail(reply, error, attempt.number);
    }
  });

  /**
   * Records a physical cash count against the petty cash fund's expected balance, posting a
   * balanced `adjustment` voucher (`AJ/...`) when counted cash differs from expected cash.
   */
  app.post(
    '/c/:companyId/petty-cash/:fundId/reconciliations',
    allowedRecord(),
    async (request, reply) => {
      const params = fundParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const parsed = reconciliationBody.safeParse(request.body);
      const raw = parsed.success
        ? parsed.data
        : {
            countDate: '',
            countedPaise: Number.NaN,
            adjustmentLedgerId: null,
            notes: '',
          };

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const uuid = z.uuid();
      const attempt = { number: '' };

      try {
        const updatedFund = await withCompany(db, companyId, async (tx) => {
          const [locked] = await tx
            .select()
            .from(pettyCashFunds)
            .where(eq(pettyCashFunds.id, params.data.fundId))
            .for('update');
          if (!locked) throw new PettyCashError(404, NOT_FOUND);

          const beforeFund = (await loadPettyCashFund(tx, locked.id))!;
          const expectedPaise = beforeFund.expectedBalancePaise;

          let latestActivityDate: string | null = null;
          for (const entry of beforeFund.entries) {
            if (!latestActivityDate || entry.entryDate > latestActivityDate) {
              latestActivityDate = entry.entryDate;
            }
          }
          for (const rec of beforeFund.reconciliations) {
            if (!latestActivityDate || rec.countDate > latestActivityDate) {
              latestActivityDate = rec.countDate;
            }
          }

          const input: PettyCashReconciliationInput = {
            countDate: raw.countDate.trim(),
            countedPaise: Number.isFinite(raw.countedPaise)
              ? Math.trunc(raw.countedPaise)
              : Number.NaN,
            adjustmentLedgerId: raw.adjustmentLedgerId?.trim() || null,
            notes: raw.notes.trim(),
          };

          const [adjustmentLedger] =
            input.adjustmentLedgerId && uuid.safeParse(input.adjustmentLedgerId).success
              ? await tx
                  .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
                  .from(ledgers)
                  .where(eq(ledgers.id, input.adjustmentLedgerId))
              : [];

          const errors = validatePettyCashReconciliation(input, {
            fundLedgerId: locked.ledgerId,
            expectedPaise,
            adjustmentLedger,
            latestActivityDate,
          });
          if (Object.keys(errors).length > 0) throw invalid(errors);

          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`petty-cash-rec-seq:${companyId}`}))`,
          );
          const existingNumbers = await tx
            .select({ reconciliationNumber: pettyCashReconciliations.reconciliationNumber })
            .from(pettyCashReconciliations);
          const reconciliationNumber = nextPettyCashReconciliationNumber(
            existingNumbers.map((r) => r.reconciliationNumber),
          );

          const { differencePaise, absDifferencePaise, status } = computePettyCashCountDifference(
            expectedPaise,
            input.countedPaise,
          );

          let voucherId: string | null = null;
          let voucherNumber: string | null = null;

          if (differencePaise !== 0) {
            voucherId = uuidv7();
            const voucherNarration = pettyCashReconciliationNarration({
              reconciliationNumber,
              fundName: beforeFund.name,
              expectedPaise,
              countedPaise: input.countedPaise,
              differencePaise,
              notes: input.notes,
            });

            await tx.insert(vouchers).values({
              id: voucherId,
              companyId,
              type: 'adjustment',
              status: 'draft',
              voucherDate: input.countDate,
              narration: voucherNarration,
              createdBy: actor.id,
            });
            await insertLines(
              tx,
              companyId,
              voucherId,
              pettyCashReconciliationPostingLines({
                fundLedgerId: locked.ledgerId,
                adjustmentLedgerId: input.adjustmentLedgerId!,
                differencePaise,
                adjustmentLedgerNature: adjustmentLedger!.nature,
                custodianId: locked.custodianId,
                departmentId: locked.departmentId,
                projectId: locked.projectId,
                siteId: locked.siteId,
              }),
            );
            const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
            voucherNumber = await postDraft(tx, draft!, actor, attempt);
          }

          await tx.insert(pettyCashReconciliations).values({
            id: uuidv7(),
            companyId,
            fundId: locked.id,
            reconciliationNumber,
            countDate: input.countDate,
            expectedPaise,
            countedPaise: input.countedPaise,
            differencePaise,
            adjustmentLedgerId: differencePaise === 0 ? null : input.adjustmentLedgerId!,
            notes: input.notes ?? '',
            voucherId,
            createdBy: actor.id,
          });

          await tx
            .update(pettyCashFunds)
            .set({ updatedAt: new Date() })
            .where(eq(pettyCashFunds.id, locked.id));

          const diffDesc =
            differencePaise === 0
              ? 'balanced'
              : `${PETTY_CASH_RECONCILIATION_STATUS_LABELS[status].toLowerCase()} ${formatPaise(absDifferencePaise)} posted to ${adjustmentLedger!.name} (voucher ${voucherNumber})`;

          await recordAudit(tx, {
            companyId,
            entityType: 'petty_cash',
            entityId: locked.id,
            action: 'adjust',
            actor,
            summary: `Reconciled cash count ${reconciliationNumber}: expected ${formatPaise(expectedPaise)}, counted ${formatPaise(input.countedPaise)} — ${diffDesc}`,
          });

          return (await loadPettyCashFund(tx, locked.id))!;
        });
        return reply.code(201).send(updatedFund);
      } catch (error) {
        return fail(reply, error, attempt.number);
      }
    },
  );

  /** Records cash returned by the petty cash custodian back into a company cash or bank ledger. */
  app.post('/c/:companyId/petty-cash/:fundId/returns', allowedRecord(), async (request, reply) => {
    const params = fundParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);

    const parsed = returnBody.safeParse(request.body);
    const raw = parsed.success
      ? parsed.data
      : {
          entryDate: '',
          amountPaise: Number.NaN,
          mode: '',
          reference: '',
          destinationLedgerId: '',
          narration: '',
        };

    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const uuid = z.uuid();
    const attempt = { number: '' };

    try {
      const updatedFund = await withCompany(db, companyId, async (tx) => {
        const [locked] = await tx
          .select()
          .from(pettyCashFunds)
          .where(eq(pettyCashFunds.id, params.data.fundId))
          .for('update');
        if (!locked) throw new PettyCashError(404, NOT_FOUND);

        const beforeFund = (await loadPettyCashFund(tx, locked.id))!;

        const input: PettyCashReturnInput = {
          entryDate: raw.entryDate.trim(),
          amountPaise: Number.isFinite(raw.amountPaise) ? Math.trunc(raw.amountPaise) : Number.NaN,
          mode: raw.mode.trim() as PaymentMode,
          reference: raw.reference.trim(),
          destinationLedgerId: raw.destinationLedgerId.trim(),
          narration: raw.narration.trim(),
        };

        const [destinationLedger] = uuid.safeParse(input.destinationLedgerId).success
          ? await tx
              .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
              .from(ledgers)
              .where(eq(ledgers.id, input.destinationLedgerId))
          : [];

        const errors = validatePettyCashReturn(input, {
          fundLedgerId: locked.ledgerId,
          fundActive: locked.active,
          destinationLedger,
          availableBalancePaise: beforeFund.expectedBalancePaise,
        });
        if (Object.keys(errors).length > 0) throw invalid(errors);

        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`petty-cash-return-seq:${companyId}`}))`,
        );
        const existingNumbers = await tx
          .select({ entryNumber: pettyCashEntries.entryNumber })
          .from(pettyCashEntries)
          .where(eq(pettyCashEntries.entryType, 'return'));
        const entryNumber = nextPettyCashReturnNumber(existingNumbers.map((r) => r.entryNumber));

        const voucherId = uuidv7();
        const voucherNarration = pettyCashReturnNarration({
          entryNumber,
          fundName: beforeFund.name,
          custodianName: beforeFund.custodianName,
          destinationLedgerName: destinationLedger!.name,
          narration: input.narration,
        });

        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'receipt',
          status: 'draft',
          voucherDate: input.entryDate,
          narration: voucherNarration,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          pettyCashReturnPostingLines({
            fundLedgerId: locked.ledgerId,
            destinationLedgerId: input.destinationLedgerId,
            amountPaise: input.amountPaise,
            custodianId: locked.custodianId,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const voucherNumber = await postDraft(tx, draft!, actor, attempt);

        await tx.insert(pettyCashEntries).values({
          id: uuidv7(),
          companyId,
          fundId: locked.id,
          entryType: 'return',
          entryNumber,
          entryDate: input.entryDate,
          amountPaise: input.amountPaise,
          mode: input.mode,
          reference: input.reference ?? '',
          sourceLedgerId: input.destinationLedgerId,
          partyId: locked.custodianId,
          payeeName: beforeFund.custodianName,
          description: `Cash returned to ${destinationLedger!.name}`,
          narration: input.narration ?? '',
          departmentId: locked.departmentId,
          projectId: locked.projectId,
          siteId: locked.siteId,
          voucherId,
          createdBy: actor.id,
        });

        await tx
          .update(pettyCashFunds)
          .set({ updatedAt: new Date() })
          .where(eq(pettyCashFunds.id, locked.id));

        const how = `${paymentModeLabel(input.mode)}${input.reference ? ` ${input.reference}` : ''}`;
        await recordAudit(tx, {
          companyId,
          entityType: 'petty_cash',
          entityId: locked.id,
          action: 'post',
          actor,
          summary: `Returned ${formatPaise(input.amountPaise)} (${entryNumber}) to ${destinationLedger!.name} via ${how} (voucher ${voucherNumber})`,
        });

        return (await loadPettyCashFund(tx, locked.id))!;
      });
      return reply.code(201).send(updatedFund);
    } catch (error) {
      return fail(reply, error, attempt.number);
    }
  });

  /** Hands over petty cash from one custodian fund to another, posting a single balanced journal voucher. */
  app.post(
    '/c/:companyId/petty-cash/:fundId/handovers',
    allowedRecord(),
    async (request, reply) => {
      const params = fundParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);

      const parsed = handoverBody.safeParse(request.body);
      const raw = parsed.success
        ? parsed.data
        : {
            entryDate: '',
            targetFundId: '',
            amountPaise: Number.NaN,
            mode: 'cash',
            reference: '',
            narration: '',
          };

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const uuid = z.uuid();
      const attempt = { number: '' };

      try {
        const result = await withCompany(db, companyId, async (tx) => {
          const sourceId = params.data.fundId;
          const targetId = raw.targetFundId.trim();
          const lockIds =
            uuid.safeParse(targetId).success && targetId !== sourceId
              ? [sourceId, targetId].sort()
              : [sourceId];

          const lockedRows = await tx
            .select()
            .from(pettyCashFunds)
            .where(inArray(pettyCashFunds.id, lockIds))
            .orderBy(asc(pettyCashFunds.id))
            .for('update');

          const sourceLocked = lockedRows.find((r) => r.id === sourceId);
          if (!sourceLocked) throw new PettyCashError(404, NOT_FOUND);
          const targetLocked = targetId ? lockedRows.find((r) => r.id === targetId) : undefined;

          const beforeSource = (await loadPettyCashFund(tx, sourceLocked.id))!;
          const beforeTarget = targetLocked ? await loadPettyCashFund(tx, targetLocked.id) : null;

          const resolvedMode = (raw.mode?.trim() || 'cash') as PaymentMode;
          const input: PettyCashHandoverInput = {
            entryDate: raw.entryDate.trim(),
            targetFundId: targetId,
            amountPaise: Number.isFinite(raw.amountPaise)
              ? Math.trunc(raw.amountPaise)
              : Number.NaN,
            mode: resolvedMode,
            reference: raw.reference.trim(),
            narration: raw.narration.trim(),
          };

          const errors = validatePettyCashHandover(input, {
            sourceFundId: sourceLocked.id,
            sourceFundActive: sourceLocked.active,
            targetFundActive: targetLocked?.active,
            allowOverspend: sourceLocked.allowOverspend,
            availableBalancePaise: beforeSource.expectedBalancePaise,
          });
          if (Object.keys(errors).length > 0) throw invalid(errors);

          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`petty-cash-handover-seq:${companyId}`}))`,
          );
          const existingNumbers = await tx
            .select({ entryNumber: pettyCashEntries.entryNumber })
            .from(pettyCashEntries)
            .where(inArray(pettyCashEntries.entryType, ['transfer_out', 'transfer_in']));
          const { outNumber, inNumber } = nextPettyCashHandoverNumbers(
            existingNumbers.map((r) => r.entryNumber),
          );

          const voucherId = uuidv7();
          const voucherNarration = pettyCashHandoverNarration({
            outNumber,
            inNumber,
            sourceFundName: beforeSource.name,
            sourceCustodianName: beforeSource.custodianName,
            targetFundName: beforeTarget!.name,
            targetCustodianName: beforeTarget!.custodianName,
            narration: input.narration,
          });

          await tx.insert(vouchers).values({
            id: voucherId,
            companyId,
            type: 'journal',
            status: 'draft',
            voucherDate: input.entryDate,
            narration: voucherNarration,
            createdBy: actor.id,
          });
          await insertLines(
            tx,
            companyId,
            voucherId,
            pettyCashHandoverPostingLines({
              sourceFundLedgerId: sourceLocked.ledgerId,
              targetFundLedgerId: targetLocked!.ledgerId,
              amountPaise: input.amountPaise,
              sourceCustodianId: sourceLocked.custodianId,
              targetCustodianId: targetLocked!.custodianId,
            }),
          );
          const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
          const voucherNumber = await postDraft(tx, draft!, actor, attempt);

          await tx.insert(pettyCashEntries).values([
            {
              id: uuidv7(),
              companyId,
              fundId: sourceLocked.id,
              entryType: 'transfer_out',
              counterpartyFundId: targetLocked!.id,
              entryNumber: outNumber,
              entryDate: input.entryDate,
              amountPaise: input.amountPaise,
              mode: resolvedMode,
              reference: input.reference ?? '',
              partyId: targetLocked!.custodianId,
              payeeName: beforeTarget!.custodianName,
              description: `Cash handover to ${beforeTarget!.name}`,
              narration: input.narration ?? '',
              departmentId: sourceLocked.departmentId,
              projectId: sourceLocked.projectId,
              siteId: sourceLocked.siteId,
              voucherId,
              createdBy: actor.id,
            },
            {
              id: uuidv7(),
              companyId,
              fundId: targetLocked!.id,
              entryType: 'transfer_in',
              counterpartyFundId: sourceLocked.id,
              entryNumber: inNumber,
              entryDate: input.entryDate,
              amountPaise: input.amountPaise,
              mode: resolvedMode,
              reference: input.reference ?? '',
              partyId: sourceLocked.custodianId,
              payeeName: beforeSource.custodianName,
              description: `Cash handover from ${beforeSource.name}`,
              narration: input.narration ?? '',
              departmentId: targetLocked!.departmentId,
              projectId: targetLocked!.projectId,
              siteId: targetLocked!.siteId,
              voucherId,
              createdBy: actor.id,
            },
          ]);

          const now = new Date();
          await tx
            .update(pettyCashFunds)
            .set({ updatedAt: now })
            .where(inArray(pettyCashFunds.id, [sourceLocked.id, targetLocked!.id]));

          const how = `${paymentModeLabel(resolvedMode)}${input.reference ? ` ${input.reference}` : ''}`;
          await Promise.all([
            recordAudit(tx, {
              companyId,
              entityType: 'petty_cash',
              entityId: sourceLocked.id,
              action: 'post',
              actor,
              summary: `Handed over ${formatPaise(input.amountPaise)} (${outNumber}) to ${beforeTarget!.name} via ${how} (voucher ${voucherNumber})`,
            }),
            recordAudit(tx, {
              companyId,
              entityType: 'petty_cash',
              entityId: targetLocked!.id,
              action: 'post',
              actor,
              summary: `Received handover ${formatPaise(input.amountPaise)} (${inNumber}) from ${beforeSource.name} via ${how} (voucher ${voucherNumber})`,
            }),
          ]);

          const [sourceFund, targetFund] = await Promise.all([
            loadPettyCashFund(tx, sourceLocked.id),
            loadPettyCashFund(tx, targetLocked!.id),
          ]);
          return { sourceFund: sourceFund!, targetFund: targetFund! };
        });
        return reply.code(201).send(result);
      } catch (error) {
        return fail(reply, error, attempt.number);
      }
    },
  );

  if (!files) return;

  const entryBelongsToFund = async (tx: Transaction, fundId: string, entryId: string) =>
    (
      await tx
        .select({ id: pettyCashEntries.id })
        .from(pettyCashEntries)
        .where(and(eq(pettyCashEntries.id, entryId), eq(pettyCashEntries.fundId, fundId)))
    ).length > 0;

  /** Lists all receipt attachments across entries of a petty cash fund keyed by `entryId`. */
  app.get(
    '/c/:companyId/petty-cash/:fundId/attachments',
    allowed('view'),
    async (request, reply) => {
      const params = fundParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      const role = request.company!.role;

      const byEntry = await withCompany(db, companyId, async (tx) => {
        const fund = await loadPettyCashFund(tx, params.data.fundId);
        if (!fund) return null;
        if (isProjectScoped(role)) {
          const assigned = await assignedProjectSet(tx, request.auth!.user.id);
          if (!isPettyCashFundInProjectScope(fund, assigned)) return null;
        }
        const map: Record<string, StoredDocument[]> = {};
        for (const entry of fund.entries) {
          const docs = await listAttachments(tx, 'petty_cash', entry.id);
          if (docs.length > 0) map[entry.id] = docs;
        }
        return map;
      });

      return byEntry ?? reply.code(404).send(NOT_FOUND);
    },
  );

  app.get(
    '/c/:companyId/petty-cash/:fundId/vouchers/:entryId/attachments',
    allowed('view'),
    async (request, reply) => {
      const params = entryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(ENTRY_NOT_FOUND);

      const docs = await withCompany(db, request.company!.id, async (tx) =>
        (await entryBelongsToFund(tx, params.data.fundId, params.data.entryId))
          ? listAttachments(tx, 'petty_cash', params.data.entryId)
          : null,
      );
      return docs ?? reply.code(404).send(ENTRY_NOT_FOUND);
    },
  );

  app.post(
    '/c/:companyId/petty-cash/:fundId/vouchers/:entryId/attachments',
    { ...allowedRecord(), bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      const params = entryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(ENTRY_NOT_FOUND);
      const upload = decodeUpload(request.body, reply, 'receipt');
      if (!upload) return reply;

      const companyId = request.company!.id;
      const actor = request.auth!.user;
      const { fundId, entryId } = params.data;

      const stored = await withCompany(db, companyId, async (tx) => {
        const [entry] = await tx
          .select({ entryNumber: pettyCashEntries.entryNumber })
          .from(pettyCashEntries)
          .where(and(eq(pettyCashEntries.id, entryId), eq(pettyCashEntries.fundId, fundId)));
        if (!entry) return null;

        const attachment = await storeAttachment(
          tx,
          files,
          { companyId, entityType: 'petty_cash', entityId: entryId, actor },
          upload,
        );
        await recordAudit(tx, {
          companyId,
          entityType: 'petty_cash',
          entityId: fundId,
          action: 'upload',
          actor,
          summary: `Attached ${upload.fileName} to ${entry.entryNumber}`,
        });
        return attachment;
      });

      return stored ? reply.code(201).send(stored) : reply.code(404).send(ENTRY_NOT_FOUND);
    },
  );

  app.get(
    '/c/:companyId/petty-cash/:fundId/vouchers/:entryId/attachments/:attachmentId/content',
    allowed('view'),
    async (request, reply) => {
      const params = entryAttachmentParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(ENTRY_NOT_FOUND);

      const content = await withCompany(db, request.company!.id, async (tx) => {
        if (!(await entryBelongsToFund(tx, params.data.fundId, params.data.entryId))) return null;
        return readAttachment(
          tx,
          files,
          'petty_cash',
          params.data.entryId,
          params.data.attachmentId,
        );
      });
      if (!content) {
        return reply
          .code(404)
          .send({ code: 'NOT_FOUND', message: 'Attachment not found.' } satisfies ApiErrorBody);
      }
      return reply.header('cache-control', 'no-store').send(content);
    },
  );

  app.put(
    '/c/:companyId/petty-cash/:fundId/vouchers/:entryId',
    allowed('edit'),
    async (request, reply) => {
      const params = entryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(ENTRY_NOT_FOUND);
      const parsed = editPettyCashEntryBody.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the petty cash entry fields.',
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const updated = await withCompany(db, companyId, async (tx) => {
          const [current] = await tx
            .select()
            .from(pettyCashEntries)
            .where(
              and(
                eq(pettyCashEntries.id, params.data.entryId),
                eq(pettyCashEntries.fundId, params.data.fundId),
              ),
            )
            .for('update');
          if (!current) return null;
          if (current.billedInvoiceId) {
            throw new LinkedVoucherDeleteError(
              409,
              'CONFLICT',
              'This petty cash entry has already been billed on a client invoice and cannot be edited.',
            );
          }
          const nextDate = parsed.data.entryDate?.trim() || current.entryDate;
          const nextAmount = parsed.data.amountPaise ?? current.amountPaise;
          const nextDesc =
            parsed.data.description !== undefined
              ? parsed.data.description.trim()
              : current.description;
          const nextRef =
            parsed.data.reference !== undefined ? parsed.data.reference.trim() : current.reference;
          const nextNarration =
            parsed.data.narration !== undefined ? parsed.data.narration.trim() : current.narration;
          const nextCounterparty =
            parsed.data.counterpartyLedgerId?.trim() ||
            current.expenseLedgerId ||
            current.sourceLedgerId ||
            '';
          const nextProjectId =
            parsed.data.projectId !== undefined ? parsed.data.projectId || null : current.projectId;
          const nextSiteId =
            parsed.data.siteId !== undefined ? parsed.data.siteId || null : current.siteId;

          if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
            throw new PettyCashError(400, {
              code: 'VALIDATION_FAILED',
              message: 'Enter a valid entry date.',
              fieldErrors: { entryDate: 'Enter a valid entry date.' },
            });
          }
          await assertLinkedVoucherEditableInTx(tx, current.voucherId, nextDate);

          await tx
            .update(pettyCashEntries)
            .set({
              entryDate: nextDate,
              amountPaise: nextAmount,
              description: nextDesc,
              reference: nextRef,
              narration: nextNarration,
              ...(current.expenseLedgerId !== null && nextCounterparty
                ? { expenseLedgerId: nextCounterparty }
                : {}),
              ...(current.sourceLedgerId !== null && nextCounterparty
                ? { sourceLedgerId: nextCounterparty }
                : {}),
              projectId: nextProjectId,
              siteId: nextSiteId,
            })
            .where(eq(pettyCashEntries.id, current.id));

          const [fund] = await tx
            .select({ ledgerId: pettyCashFunds.ledgerId, name: pettyCashFunds.name })
            .from(pettyCashFunds)
            .where(eq(pettyCashFunds.id, current.fundId));
          const [voucher] = await tx
            .select()
            .from(vouchers)
            .where(eq(vouchers.id, current.voucherId));
          if (voucher && fund) {
            await validatePeriodAndYearForPosting(
              tx,
              { ...voucher, voucherDate: nextDate },
              { system: true },
            );
            const existingLines = await tx
              .select()
              .from(voucherLines)
              .where(eq(voucherLines.voucherId, voucher.id))
              .orderBy(asc(voucherLines.lineNo));
            const newLines = existingLines.map((l) => {
              const isFundLine = l.ledgerId === fund.ledgerId;
              const isDebit = l.debitPaise > 0;
              return {
                ledgerId: isFundLine ? l.ledgerId : nextCounterparty,
                debitPaise: isDebit ? nextAmount : 0,
                creditPaise: isDebit ? 0 : nextAmount,
                partyId: l.partyId,
                dimensions:
                  !isFundLine && (nextProjectId || nextSiteId || current.departmentId)
                    ? {
                        ...(current.departmentId ? { department: current.departmentId } : {}),
                        ...(nextProjectId ? { project: nextProjectId } : {}),
                        ...(nextSiteId ? { site: nextSiteId } : {}),
                      }
                    : undefined,
              };
            });
            const narration = nextNarration || nextDesc || voucher.narration;
            await tx.execute(
              sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
            );
            await tx
              .update(vouchers)
              .set({ voucherDate: nextDate, narration, updatedAt: new Date() })
              .where(eq(vouchers.id, voucher.id));
            await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
            await insertLines(tx, companyId, voucher.id, newLines);
            await validateLinesAndDimensionsForPosting(tx, { ...voucher, voucherDate: nextDate });
          }

          await recordAudit(tx, {
            companyId,
            entityType: 'petty_cash',
            entityId: current.fundId,
            action: 'edit',
            actor,
            summary: `Edited petty cash entry dated ${nextDate} (${formatPaise(nextAmount)})`,
          });
          return { updated: true as const, id: current.id };
        });
        return updated ?? reply.code(404).send(ENTRY_NOT_FOUND);
      } catch (error) {
        if (error instanceof LinkedVoucherDeleteError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        if (error instanceof PostingError) {
          return reply
            .code(error.status)
            .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );

  app.delete(
    '/c/:companyId/petty-cash/:fundId/vouchers/:entryId',
    allowed('edit'),
    async (request, reply) => {
      const params = entryParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(ENTRY_NOT_FOUND);
      const companyId = request.company!.id;
      const actor = request.auth!.user;
      try {
        const deleted = await withCompany(db, companyId, (tx) =>
          deletePettyCashEntryInTx(tx, companyId, params.data.entryId, actor, params.data.fundId),
        );
        return deleted ?? reply.code(404).send(ENTRY_NOT_FOUND);
      } catch (error) {
        if (error instanceof LinkedVoucherDeleteError) {
          return reply.code(error.status).send({
            code: error.code,
            message: error.message,
          } satisfies ApiErrorBody);
        }
        return fail(reply, error);
      }
    },
  );
}
