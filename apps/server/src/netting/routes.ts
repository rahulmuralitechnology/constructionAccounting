import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { billWithheldPaise } from '../bills/withheld';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  advanceReturns,
  advanceSettlements,
  billLines,
  bills,
  creditNotes,
  customerReceipts,
  debitNotes,
  employeeAdvances,
  expenseClaims,
  invoices,
  ledgers,
  parties,
  partyNettings,
  paymentAllocations,
  receiptAllocations,
  reimbursementPayments,
  retentionReleases,
  supplierPayments,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  billOutstanding,
  diffRecords,
  findOpenPayable,
  findOpenReceivable,
  formatPaise,
  inactivePartyMessage,
  invoiceOutstanding,
  invoiceRetentionHeld,
  nettingPostingLines,
  nextNettingNumber,
  openPayableKey,
  openReceivableKey,
  partyLabel,
  validateNetting,
  type LineDimensions,
  type Netting,
  type NettingInput,
  type NettingLinkedPayable,
  type NettingLinkedReceivable,
  type NettingOpenItems,
  type NettingSummary,
  type OpenPayableItem,
  type OpenReceivableItem,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import {
  assertBillNotPeriodLockedInTx,
  assertInvoiceNotPeriodLockedInTx,
  PeriodBillLockError,
} from '../projects/period-lock';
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

export interface NettingRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const nettingBody = z.object({
  partyId: z.string().max(100).default(''),
  nettingDate: z.string().max(30).default(''),
  amountPaise: z.number().default(Number.NaN),
  narration: z.string().max(2000).default(''),
  billId: z.string().max(100).nullable().default(null),
  payableVoucherId: z.string().max(100).nullable().default(null),
  payableLedgerId: z.string().max(100).nullable().default(null),
  invoiceId: z.string().max(100).nullable().default(null),
  receivableVoucherId: z.string().max(100).nullable().default(null),
  receivableLedgerId: z.string().max(100).nullable().default(null),
});

const nettingParams = z.object({ nettingId: z.uuid() });
const listQuery = z.object({ partyId: z.uuid().optional() });
const openItemsQuery = z.object({ partyId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Netting document not found.' };

const NETTING_FIELDS = {
  party: 'Party',
  nettingDate: 'Netting date',
  payable: 'Payable settled',
  receivable: 'Receivable settled',
  amount: 'Amount',
  narration: 'Narration',
} as const;

class NettingError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new NettingError(400, {
    code: 'VALIDATION_FAILED',
    message:
      errors.amountPaise ??
      errors.payable ??
      errors.receivable ??
      errors.partyId ??
      errors.nettingDate ??
      'Check the highlighted fields.',
    fieldErrors: errors,
  });

const conflict = (message: string) => new NettingError(409, { code: 'CONFLICT', message });

function parseNetting(body: unknown): NettingInput {
  const parsed = nettingBody.safeParse(body);
  if (!parsed.success) {
    return {
      partyId: '',
      nettingDate: '',
      amountPaise: Number.NaN,
      narration: '',
      billId: null,
      payableVoucherId: null,
      payableLedgerId: null,
      invoiceId: null,
      receivableVoucherId: null,
      receivableLedgerId: null,
    };
  }
  const data = parsed.data;
  return {
    partyId: data.partyId.trim(),
    nettingDate: data.nettingDate.trim(),
    amountPaise: data.amountPaise,
    narration: data.narration.trim(),
    billId: data.billId?.trim() || null,
    payableVoucherId: data.payableVoucherId?.trim() || null,
    payableLedgerId: data.payableLedgerId?.trim() || null,
    invoiceId: data.invoiceId?.trim() || null,
    receivableVoucherId: data.receivableVoucherId?.trim() || null,
    receivableLedgerId: data.receivableLedgerId?.trim() || null,
  };
}

interface PartyItemsResult {
  allPayables: (OpenPayableItem & { reversed: boolean })[];
  allReceivables: (OpenReceivableItem & { reversed: boolean })[];
}

/**
 * Computes every payable (posted supplier bills + standalone liability vouchers) and receivable
 * (posted client invoices + standalone asset vouchers) for `partyId`, along with what remains open
 * after payments, receipts, debit/credit notes, unreleased retention and posted nettings.
 */
async function loadPartyItems(tx: Transaction, partyId: string): Promise<PartyItemsResult> {
  const [postedBills, postedInvoices, postedNettings] = await Promise.all([
    tx
      .select({
        billId: bills.id,
        supplierInvoiceNumber: bills.supplierInvoiceNumber,
        invoiceDate: bills.invoiceDate,
        narration: bills.narration,
        totalPaise: bills.totalPaise,
        tdsPaise: billWithheldPaise,
        voucherId: bills.voucherId,
      })
      .from(bills)
      .where(and(eq(bills.partyId, partyId), eq(bills.status, 'posted')))
      .orderBy(asc(bills.invoiceDate), asc(bills.createdAt)),
    tx
      .select({
        invoiceId: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        invoiceDate: invoices.invoiceDate,
        narration: invoices.narration,
        projectId: invoices.projectId,
        totalPaise: invoices.totalPaise,
        retentionPaise: invoices.retentionPaise,
        voucherId: invoices.voucherId,
      })
      .from(invoices)
      .where(and(eq(invoices.partyId, partyId), eq(invoices.status, 'posted')))
      .orderBy(asc(invoices.invoiceDate), asc(invoices.invoiceNumber)),
    tx
      .select({
        billId: partyNettings.billId,
        payableVoucherId: partyNettings.payableVoucherId,
        payableLedgerId: partyNettings.payableLedgerId,
        invoiceId: partyNettings.invoiceId,
        receivableVoucherId: partyNettings.receivableVoucherId,
        receivableLedgerId: partyNettings.receivableLedgerId,
        amountPaise: partyNettings.amountPaise,
      })
      .from(partyNettings)
      .where(and(eq(partyNettings.partyId, partyId), eq(partyNettings.status, 'posted'))),
  ]);

  const nettedByBill = new Map<string, number>();
  const nettedByPayableVoucher = new Map<string, number>();
  const nettedByInvoice = new Map<string, number>();
  const nettedByReceivableVoucher = new Map<string, number>();

  for (const row of postedNettings) {
    if (row.billId) {
      nettedByBill.set(row.billId, (nettedByBill.get(row.billId) ?? 0) + row.amountPaise);
    } else if (row.payableVoucherId) {
      const key = `${row.payableVoucherId}:${row.payableLedgerId}`;
      nettedByPayableVoucher.set(key, (nettedByPayableVoucher.get(key) ?? 0) + row.amountPaise);
    }
    if (row.invoiceId) {
      nettedByInvoice.set(
        row.invoiceId,
        (nettedByInvoice.get(row.invoiceId) ?? 0) + row.amountPaise,
      );
    } else if (row.receivableVoucherId) {
      const key = `${row.receivableVoucherId}:${row.receivableLedgerId}`;
      nettedByReceivableVoucher.set(
        key,
        (nettedByReceivableVoucher.get(key) ?? 0) + row.amountPaise,
      );
    }
  }

  // 1. Posted supplier bills for this party.
  const billIds = postedBills.map((bill) => bill.billId);
  const billVoucherIds = postedBills
    .map((bill) => bill.voucherId)
    .filter((id): id is string => Boolean(id));

  const [billPaidRows, billDebitNoteRows, billPayableLines, billProjectRows] = billIds.length
    ? await Promise.all([
        tx
          .select({
            billId: paymentAllocations.billId,
            paidPaise: sql<number>`coalesce(sum(${paymentAllocations.amountPaise}), 0)`.mapWith(
              Number,
            ),
          })
          .from(paymentAllocations)
          .where(inArray(paymentAllocations.billId, billIds))
          .groupBy(paymentAllocations.billId),
        tx
          .select({
            billId: debitNotes.billId,
            notePaise: sql<number>`coalesce(sum(${debitNotes.totalPaise}), 0)`.mapWith(Number),
          })
          .from(debitNotes)
          .where(inArray(debitNotes.billId, billIds))
          .groupBy(debitNotes.billId),
        billVoucherIds.length
          ? tx
              .select({
                voucherId: voucherLines.voucherId,
                ledgerId: voucherLines.ledgerId,
                ledgerName: ledgers.name,
                creditPaise: voucherLines.creditPaise,
              })
              .from(voucherLines)
              .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
              .where(
                and(
                  inArray(voucherLines.voucherId, billVoucherIds),
                  eq(voucherLines.partyId, partyId),
                ),
              )
          : [],
        tx
          .select({ billId: billLines.billId, projectId: billLines.projectId })
          .from(billLines)
          .where(inArray(billLines.billId, billIds)),
      ])
    : [[], [], [], []];

  const paidByBill = new Map(billPaidRows.map((entry) => [entry.billId, entry.paidPaise]));
  const debitNotesByBill = new Map(
    billDebitNoteRows.map((entry) => [entry.billId, entry.notePaise]),
  );
  const projectsByBill = new Map<string, Set<string>>();
  for (const row of billProjectRows) {
    if (!row.projectId) continue;
    const set = projectsByBill.get(row.billId) ?? new Set<string>();
    set.add(row.projectId);
    projectsByBill.set(row.billId, set);
  }

  const billItems: (OpenPayableItem & { reversed: boolean })[] = [];
  for (const bill of postedBills) {
    if (!bill.voucherId) continue;
    const payableLine = billPayableLines.find(
      (line) => line.voucherId === bill.voucherId && line.creditPaise > 0,
    );
    if (!payableLine) continue;
    const originalPaise = bill.totalPaise - bill.tdsPaise;
    const outstandingPaise = Math.max(
      0,
      billOutstanding({
        totalPaise: bill.totalPaise,
        tdsPaise: bill.tdsPaise,
        paidPaise: paidByBill.get(bill.billId) ?? 0,
        debitNotePaise: debitNotesByBill.get(bill.billId) ?? 0,
        nettedPaise: nettedByBill.get(bill.billId) ?? 0,
      }),
    );
    billItems.push({
      key: openPayableKey({
        source: 'bill',
        billId: bill.billId,
        voucherId: bill.voucherId,
        ledgerId: payableLine.ledgerId,
      }),
      source: 'bill',
      billId: bill.billId,
      voucherId: bill.voucherId,
      label: `Bill ${bill.supplierInvoiceNumber}`,
      documentNumber: bill.supplierInvoiceNumber,
      documentDate: bill.invoiceDate,
      narration: bill.narration,
      ledgerId: payableLine.ledgerId,
      ledgerName: payableLine.ledgerName,
      projectIds: [...(projectsByBill.get(bill.billId) ?? [])],
      originalPaise,
      outstandingPaise,
      reversed: false,
    });
  }

  // 2. Posted client invoices for this party.
  const invoiceIds = postedInvoices.map((invoice) => invoice.invoiceId);
  const invoiceVoucherIds = postedInvoices
    .map((invoice) => invoice.voucherId)
    .filter((id): id is string => Boolean(id));

  const [invoiceReceivedRows, invoiceCreditNoteRows, invoiceReleaseRows, invoiceReceivableLines] =
    invoiceIds.length
      ? await Promise.all([
          tx
            .select({
              invoiceId: receiptAllocations.invoiceId,
              receivedPaise:
                sql<number>`coalesce(sum(${receiptAllocations.amountPaise}), 0)`.mapWith(Number),
            })
            .from(receiptAllocations)
            .where(inArray(receiptAllocations.invoiceId, invoiceIds))
            .groupBy(receiptAllocations.invoiceId),
          tx
            .select({
              invoiceId: creditNotes.invoiceId,
              creditNotePaise: sql<number>`coalesce(sum(${creditNotes.totalPaise}), 0)`.mapWith(
                Number,
              ),
            })
            .from(creditNotes)
            .where(inArray(creditNotes.invoiceId, invoiceIds))
            .groupBy(creditNotes.invoiceId),
          tx
            .select({
              invoiceId: retentionReleases.invoiceId,
              retentionReleasedPaise:
                sql<number>`coalesce(sum(${retentionReleases.amountPaise}), 0)`.mapWith(Number),
            })
            .from(retentionReleases)
            .where(inArray(retentionReleases.invoiceId, invoiceIds))
            .groupBy(retentionReleases.invoiceId),
          invoiceVoucherIds.length
            ? tx
                .select({
                  voucherId: voucherLines.voucherId,
                  ledgerId: voucherLines.ledgerId,
                  ledgerName: ledgers.name,
                  debitPaise: voucherLines.debitPaise,
                })
                .from(voucherLines)
                .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
                .where(
                  and(
                    inArray(voucherLines.voucherId, invoiceVoucherIds),
                    eq(voucherLines.partyId, partyId),
                  ),
                )
            : [],
        ])
      : [[], [], [], []];

  const receivedByInvoice = new Map(
    invoiceReceivedRows.map((entry) => [entry.invoiceId, entry.receivedPaise]),
  );
  const creditNotesByInvoice = new Map(
    invoiceCreditNoteRows.map((entry) => [entry.invoiceId, entry.creditNotePaise]),
  );
  const releasedByInvoice = new Map(
    invoiceReleaseRows.map((entry) => [entry.invoiceId, entry.retentionReleasedPaise]),
  );

  const invoiceItems: (OpenReceivableItem & { reversed: boolean })[] = [];
  for (const invoice of postedInvoices) {
    if (!invoice.voucherId) continue;
    const receivableLine = invoiceReceivableLines.find(
      (line) => line.voucherId === invoice.voucherId && line.debitPaise > 0,
    );
    if (!receivableLine) continue;
    const retentionReleasedPaise = releasedByInvoice.get(invoice.invoiceId) ?? 0;
    const originalPaise =
      invoice.totalPaise -
      invoiceRetentionHeld({
        retentionPaise: invoice.retentionPaise,
        retentionReleasedPaise,
      });
    const outstandingPaise = Math.max(
      0,
      invoiceOutstanding({
        totalPaise: invoice.totalPaise,
        retentionPaise: invoice.retentionPaise,
        retentionReleasedPaise,
        creditNotePaise: creditNotesByInvoice.get(invoice.invoiceId) ?? 0,
        receivedPaise: receivedByInvoice.get(invoice.invoiceId) ?? 0,
        nettedPaise: nettedByInvoice.get(invoice.invoiceId) ?? 0,
      }),
    );
    invoiceItems.push({
      key: openReceivableKey({
        source: 'invoice',
        invoiceId: invoice.invoiceId,
        voucherId: invoice.voucherId,
        ledgerId: receivableLine.ledgerId,
      }),
      source: 'invoice',
      invoiceId: invoice.invoiceId,
      voucherId: invoice.voucherId,
      label: `Invoice ${invoice.invoiceNumber}`,
      documentNumber: invoice.invoiceNumber,
      documentDate: invoice.invoiceDate,
      narration: invoice.narration,
      ledgerId: receivableLine.ledgerId,
      ledgerName: receivableLine.ledgerName,
      projectIds: invoice.projectId ? [invoice.projectId] : [],
      originalPaise,
      outstandingPaise,
      reversed: false,
    });
  }

  // 3. Standalone posted vouchers for this party (excluding document-backing vouchers).
  const [
    allBillVouchers,
    allInvoiceVouchers,
    allPaymentVouchers,
    allReceiptVouchers,
    allDebitNoteVouchers,
    allCreditNoteVouchers,
    allReleaseVouchers,
    allNettingVouchers,
    allAdvanceVouchers,
    allAdvanceSettlementVouchers,
    allAdvanceReturnVouchers,
    allReimbursementVouchers,
    allClaimVouchers,
    reversalVouchers,
    partyVoucherLines,
  ] = await Promise.all([
    tx
      .select({ voucherId: bills.voucherId })
      .from(bills)
      .where(and(eq(bills.partyId, partyId), sql`${bills.voucherId} is not null`)),
    tx
      .select({ voucherId: invoices.voucherId })
      .from(invoices)
      .where(and(eq(invoices.partyId, partyId), sql`${invoices.voucherId} is not null`)),
    tx
      .select({ voucherId: supplierPayments.voucherId })
      .from(supplierPayments)
      .where(eq(supplierPayments.partyId, partyId)),
    tx
      .select({ voucherId: customerReceipts.voucherId })
      .from(customerReceipts)
      .where(eq(customerReceipts.partyId, partyId)),
    tx
      .select({ voucherId: debitNotes.voucherId })
      .from(debitNotes)
      .innerJoin(bills, eq(bills.id, debitNotes.billId))
      .where(eq(bills.partyId, partyId)),
    tx
      .select({ voucherId: creditNotes.voucherId })
      .from(creditNotes)
      .innerJoin(invoices, eq(invoices.id, creditNotes.invoiceId))
      .where(eq(invoices.partyId, partyId)),
    tx
      .select({ voucherId: retentionReleases.voucherId })
      .from(retentionReleases)
      .innerJoin(invoices, eq(invoices.id, retentionReleases.invoiceId))
      .where(eq(invoices.partyId, partyId)),
    tx
      .select({ voucherId: partyNettings.voucherId })
      .from(partyNettings)
      .where(and(eq(partyNettings.partyId, partyId), sql`${partyNettings.voucherId} is not null`)),
    tx
      .select({ voucherId: employeeAdvances.voucherId })
      .from(employeeAdvances)
      .where(eq(employeeAdvances.employeeId, partyId)),
    tx
      .select({ voucherId: advanceSettlements.voucherId })
      .from(advanceSettlements)
      .where(eq(advanceSettlements.employeeId, partyId)),
    tx
      .select({ voucherId: advanceReturns.voucherId })
      .from(advanceReturns)
      .where(eq(advanceReturns.employeeId, partyId)),
    tx
      .select({ voucherId: reimbursementPayments.voucherId })
      .from(reimbursementPayments)
      .where(eq(reimbursementPayments.employeeId, partyId)),
    tx
      .select({
        voucherId: expenseClaims.voucherId,
        settlementVoucherId: expenseClaims.settlementVoucherId,
      })
      .from(expenseClaims)
      .where(eq(expenseClaims.employeeId, partyId)),
    tx
      .select({ id: vouchers.id, reversalOfId: vouchers.reversalOfId })
      .from(vouchers)
      .where(sql`${vouchers.reversalOfId} is not null`),
    tx
      .select({
        voucherId: vouchers.id,
        voucherNumber: vouchers.number,
        voucherDate: vouchers.voucherDate,
        narration: vouchers.narration,
        reversalOfId: vouchers.reversalOfId,
        ledgerId: ledgers.id,
        ledgerName: ledgers.name,
        ledgerNature: ledgers.nature,
        debitPaise: voucherLines.debitPaise,
        creditPaise: voucherLines.creditPaise,
        projectId: voucherLines.projectId,
      })
      .from(voucherLines)
      .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
      .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
      .where(
        and(
          eq(voucherLines.partyId, partyId),
          eq(vouchers.status, 'posted'),
          isNull(vouchers.reversalOfId),
        ),
      )
      .orderBy(asc(vouchers.voucherDate), asc(vouchers.number), asc(voucherLines.lineNo)),
  ]);

  const backingVoucherIds = new Set<string>();
  for (const list of [
    allBillVouchers,
    allInvoiceVouchers,
    allPaymentVouchers,
    allReceiptVouchers,
    allDebitNoteVouchers,
    allCreditNoteVouchers,
    allReleaseVouchers,
    allNettingVouchers,
    allAdvanceVouchers,
    allAdvanceSettlementVouchers,
    allAdvanceReturnVouchers,
    allReimbursementVouchers,
  ]) {
    for (const row of list) {
      if (row.voucherId) backingVoucherIds.add(row.voucherId);
    }
  }
  for (const row of allClaimVouchers) {
    if (row.voucherId) backingVoucherIds.add(row.voucherId);
    if (row.settlementVoucherId) backingVoucherIds.add(row.settlementVoucherId);
  }
  const reversedVoucherIds = new Set<string>(
    reversalVouchers.map((row) => row.reversalOfId).filter((id): id is string => Boolean(id)),
  );

  interface GroupedVoucherSide {
    voucherId: string;
    voucherNumber: string | null;
    voucherDate: string;
    narration: string;
    ledgerId: string;
    ledgerName: string;
    ledgerNature: string;
    debitPaise: number;
    creditPaise: number;
    projectIds: Set<string>;
    reversed: boolean;
  }

  const grouped = new Map<string, GroupedVoucherSide>();
  for (const row of partyVoucherLines) {
    if (backingVoucherIds.has(row.voucherId)) continue;
    if (row.ledgerNature !== 'liability' && row.ledgerNature !== 'asset') continue;
    const key = `${row.voucherId}:${row.ledgerId}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.debitPaise += row.debitPaise;
      existing.creditPaise += row.creditPaise;
      if (row.projectId) existing.projectIds.add(row.projectId);
    } else {
      grouped.set(key, {
        voucherId: row.voucherId,
        voucherNumber: row.voucherNumber,
        voucherDate: row.voucherDate,
        narration: row.narration,
        ledgerId: row.ledgerId,
        ledgerName: row.ledgerName,
        ledgerNature: row.ledgerNature,
        debitPaise: row.debitPaise,
        creditPaise: row.creditPaise,
        projectIds: row.projectId ? new Set([row.projectId]) : new Set(),
        reversed: reversedVoucherIds.has(row.voucherId),
      });
    }
  }

  const standalonePayables: (OpenPayableItem & { reversed: boolean })[] = [];
  const standaloneReceivables: (OpenReceivableItem & { reversed: boolean })[] = [];

  for (const entry of grouped.values()) {
    const numberText = entry.voucherNumber ?? entry.voucherId.slice(0, 8);
    const label = `Voucher ${numberText}`;
    if (entry.ledgerNature === 'liability') {
      const originalPaise = entry.creditPaise - entry.debitPaise;
      if (originalPaise <= 0) continue;
      const netted = nettedByPayableVoucher.get(`${entry.voucherId}:${entry.ledgerId}`) ?? 0;
      const outstandingPaise = entry.reversed ? 0 : Math.max(0, originalPaise - netted);
      standalonePayables.push({
        key: openPayableKey({
          source: 'voucher',
          billId: null,
          voucherId: entry.voucherId,
          ledgerId: entry.ledgerId,
        }),
        source: 'voucher',
        billId: null,
        voucherId: entry.voucherId,
        label,
        documentNumber: numberText,
        documentDate: entry.voucherDate,
        narration: entry.narration,
        ledgerId: entry.ledgerId,
        ledgerName: entry.ledgerName,
        projectIds: [...entry.projectIds],
        originalPaise,
        outstandingPaise,
        reversed: entry.reversed,
      });
    } else if (entry.ledgerNature === 'asset') {
      const originalPaise = entry.debitPaise - entry.creditPaise;
      if (originalPaise <= 0) continue;
      const netted = nettedByReceivableVoucher.get(`${entry.voucherId}:${entry.ledgerId}`) ?? 0;
      const outstandingPaise = entry.reversed ? 0 : Math.max(0, originalPaise - netted);
      standaloneReceivables.push({
        key: openReceivableKey({
          source: 'voucher',
          invoiceId: null,
          voucherId: entry.voucherId,
          ledgerId: entry.ledgerId,
        }),
        source: 'voucher',
        invoiceId: null,
        voucherId: entry.voucherId,
        label,
        documentNumber: numberText,
        documentDate: entry.voucherDate,
        narration: entry.narration,
        ledgerId: entry.ledgerId,
        ledgerName: entry.ledgerName,
        projectIds: [...entry.projectIds],
        originalPaise,
        outstandingPaise,
        reversed: entry.reversed,
      });
    }
  }

  return {
    allPayables: [...billItems, ...standalonePayables],
    allReceivables: [...invoiceItems, ...standaloneReceivables],
  };
}

function toOpenItems(items: PartyItemsResult): NettingOpenItems {
  return {
    payables: items.allPayables
      .filter((item) => !item.reversed && item.outstandingPaise > 0)
      .map((item) => ({
        key: item.key,
        source: item.source,
        billId: item.billId,
        voucherId: item.voucherId,
        label: item.label,
        documentNumber: item.documentNumber,
        documentDate: item.documentDate,
        narration: item.narration,
        ledgerId: item.ledgerId,
        ledgerName: item.ledgerName,
        projectIds: item.projectIds,
        originalPaise: item.originalPaise,
        outstandingPaise: item.outstandingPaise,
      })),
    receivables: items.allReceivables
      .filter((item) => !item.reversed && item.outstandingPaise > 0)
      .map((item) => ({
        key: item.key,
        source: item.source,
        invoiceId: item.invoiceId,
        voucherId: item.voucherId,
        label: item.label,
        documentNumber: item.documentNumber,
        documentDate: item.documentDate,
        narration: item.narration,
        ledgerId: item.ledgerId,
        ledgerName: item.ledgerName,
        projectIds: item.projectIds,
        originalPaise: item.originalPaise,
        outstandingPaise: item.outstandingPaise,
      })),
  };
}

/**
 * Copies uniform dimensions from the settled party voucher lines onto the netting line so any
 * required dimensions on the liability/asset ledger (and project sub-ledger tags) stay consistent.
 */
async function sourceLineDimensions(
  tx: Transaction,
  voucherId: string,
  ledgerId: string,
  partyId: string,
  side: 'payable' | 'receivable',
): Promise<LineDimensions> {
  const rows = await tx
    .select({
      debitPaise: voucherLines.debitPaise,
      creditPaise: voucherLines.creditPaise,
      projectId: voucherLines.projectId,
      siteId: voucherLines.siteId,
      departmentId: voucherLines.departmentId,
      costCodeId: voucherLines.costCodeId,
      costCentreId: voucherLines.costCentreId,
    })
    .from(voucherLines)
    .where(
      and(
        eq(voucherLines.voucherId, voucherId),
        eq(voucherLines.ledgerId, ledgerId),
        eq(voucherLines.partyId, partyId),
      ),
    );
  const matching = rows.filter((row) =>
    side === 'payable' ? row.creditPaise > 0 : row.debitPaise > 0,
  );
  if (matching.length === 0) return {};

  const uniform = <K extends keyof (typeof matching)[number]>(key: K): string | undefined => {
    const values = [...new Set(matching.map((row) => row[key]).filter(Boolean))] as string[];
    return values.length === 1 ? values[0] : undefined;
  };

  const dims: LineDimensions = {};
  const project = uniform('projectId');
  const site = uniform('siteId');
  const department = uniform('departmentId');
  const costCode = uniform('costCodeId');
  const costCentre = uniform('costCentreId');
  if (project) dims.project = project;
  if (site) dims.site = site;
  if (department) dims.department = department;
  if (costCode) dims.cost_code = costCode;
  if (costCentre) dims.cost_centre = costCentre;
  return dims;
}

async function validateAndResolve(tx: Transaction, input: NettingInput) {
  const uuid = z.uuid();
  if (!input.partyId || !uuid.safeParse(input.partyId).success) {
    const errors = validateNetting({ ...input, partyId: '' }, [], []);
    throw invalid(errors);
  }
  const [party] = await tx.select().from(parties).where(eq(parties.id, input.partyId));
  if (!party) throw invalid({ partyId: 'Choose the party.' });
  if (!party.active) throw invalid({ partyId: inactivePartyMessage(party) });

  const optionalIds = [
    input.billId,
    input.payableVoucherId,
    input.payableLedgerId,
    input.invoiceId,
    input.receivableVoucherId,
    input.receivableLedgerId,
  ].filter((id): id is string => Boolean(id));
  if (optionalIds.some((id) => !uuid.safeParse(id).success)) {
    throw invalid({
      payable: 'Choose open payable and receivable documents from this company.',
    });
  }

  const open = toOpenItems(await loadPartyItems(tx, party.id));
  const errors = validateNetting(input, open.payables, open.receivables);
  if (Object.keys(errors).length > 0) throw invalid(errors);

  const payable = findOpenPayable(input, open.payables)!;
  const receivable = findOpenReceivable(input, open.receivables)!;
  return { party, payable, receivable };
}

async function listSummaries(tx: Transaction, partyId?: string): Promise<NettingSummary[]> {
  const rows = await tx
    .select({
      netting: partyNettings,
      partyCode: parties.code,
      partyName: parties.name,
    })
    .from(partyNettings)
    .innerJoin(parties, eq(parties.id, partyNettings.partyId))
    .where(partyId ? eq(partyNettings.partyId, partyId) : undefined)
    .orderBy(desc(partyNettings.nettingDate), desc(partyNettings.nettingNumber));
  if (rows.length === 0) return [];

  const ledgerIds = [
    ...new Set(
      rows.flatMap((row) => [row.netting.payableLedgerId, row.netting.receivableLedgerId]),
    ),
  ];
  const billIds = [
    ...new Set(rows.map((row) => row.netting.billId).filter((id): id is string => Boolean(id))),
  ];
  const invoiceIds = [
    ...new Set(rows.map((row) => row.netting.invoiceId).filter((id): id is string => Boolean(id))),
  ];
  const voucherIds = [
    ...new Set(
      rows
        .flatMap((row) => [
          row.netting.payableVoucherId,
          row.netting.receivableVoucherId,
          row.netting.voucherId,
        ])
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [ledgerRows, billRows, invoiceRows, voucherRows] = await Promise.all([
    tx
      .select({ id: ledgers.id, name: ledgers.name })
      .from(ledgers)
      .where(inArray(ledgers.id, ledgerIds)),
    billIds.length
      ? tx
          .select({
            id: bills.id,
            supplierInvoiceNumber: bills.supplierInvoiceNumber,
            voucherId: bills.voucherId,
          })
          .from(bills)
          .where(inArray(bills.id, billIds))
      : [],
    invoiceIds.length
      ? tx
          .select({
            id: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
            voucherId: invoices.voucherId,
          })
          .from(invoices)
          .where(inArray(invoices.id, invoiceIds))
      : [],
    voucherIds.length
      ? tx
          .select({ id: vouchers.id, number: vouchers.number })
          .from(vouchers)
          .where(inArray(vouchers.id, voucherIds))
      : [],
  ]);

  const ledgerById = new Map(ledgerRows.map((row) => [row.id, row.name]));
  const billById = new Map(billRows.map((row) => [row.id, row]));
  const invoiceById = new Map(invoiceRows.map((row) => [row.id, row]));
  const voucherById = new Map(voucherRows.map((row) => [row.id, row.number]));

  return rows.map(({ netting, partyCode, partyName }) => {
    const bill = netting.billId ? billById.get(netting.billId) : undefined;
    const invoice = netting.invoiceId ? invoiceById.get(netting.invoiceId) : undefined;
    const payableVoucherId = bill?.voucherId ?? netting.payableVoucherId ?? '';
    const receivableVoucherId = invoice?.voucherId ?? netting.receivableVoucherId ?? '';
    const payableLabel = bill
      ? `Bill ${bill.supplierInvoiceNumber}`
      : `Voucher ${voucherById.get(payableVoucherId) ?? payableVoucherId.slice(0, 8)}`;
    const receivableLabel = invoice
      ? `Invoice ${invoice.invoiceNumber}`
      : `Voucher ${voucherById.get(receivableVoucherId) ?? receivableVoucherId.slice(0, 8)}`;

    return {
      id: netting.id,
      nettingNumber: netting.nettingNumber,
      partyId: netting.partyId,
      partyName: partyLabel({ code: partyCode, name: partyName }),
      nettingDate: netting.nettingDate,
      amountPaise: netting.amountPaise,
      status: netting.status,
      payable: {
        source: netting.billId ? 'bill' : 'voucher',
        billId: netting.billId,
        voucherId: payableVoucherId,
        label: payableLabel,
        ledgerName: ledgerById.get(netting.payableLedgerId) ?? '',
      },
      receivable: {
        source: netting.invoiceId ? 'invoice' : 'voucher',
        invoiceId: netting.invoiceId,
        voucherId: receivableVoucherId,
        label: receivableLabel,
        ledgerName: ledgerById.get(netting.receivableLedgerId) ?? '',
      },
      voucher: netting.voucherId
        ? { id: netting.voucherId, number: voucherById.get(netting.voucherId) ?? null }
        : null,
    };
  });
}

export async function loadNetting(tx: Transaction, nettingId: string): Promise<Netting | null> {
  const [row] = await tx
    .select({
      netting: partyNettings,
      partyCode: parties.code,
      partyName: parties.name,
    })
    .from(partyNettings)
    .innerJoin(parties, eq(parties.id, partyNettings.partyId))
    .where(eq(partyNettings.id, nettingId));
  if (!row) return null;

  const { netting } = row;
  const items = await loadPartyItems(tx, netting.partyId);

  const matchedPayable = netting.billId
    ? items.allPayables.find((item) => item.source === 'bill' && item.billId === netting.billId)
    : items.allPayables.find(
        (item) =>
          item.source === 'voucher' &&
          item.voucherId === netting.payableVoucherId &&
          item.ledgerId === netting.payableLedgerId,
      );

  const matchedReceivable = netting.invoiceId
    ? items.allReceivables.find(
        (item) => item.source === 'invoice' && item.invoiceId === netting.invoiceId,
      )
    : items.allReceivables.find(
        (item) =>
          item.source === 'voucher' &&
          item.voucherId === netting.receivableVoucherId &&
          item.ledgerId === netting.receivableLedgerId,
      );

  let payable: NettingLinkedPayable;
  if (matchedPayable) {
    payable = {
      source: matchedPayable.source,
      billId: matchedPayable.billId,
      voucherId: matchedPayable.voucherId,
      label: matchedPayable.label,
      documentNumber: matchedPayable.documentNumber,
      documentDate: matchedPayable.documentDate,
      narration: matchedPayable.narration,
      ledgerId: matchedPayable.ledgerId,
      ledgerName: matchedPayable.ledgerName,
      outstandingPaise: matchedPayable.outstandingPaise,
    };
  } else {
    const [ledger] = await tx
      .select({ name: ledgers.name })
      .from(ledgers)
      .where(eq(ledgers.id, netting.payableLedgerId));
    const voucherId = netting.payableVoucherId ?? '';
    const [voucher] = voucherId
      ? await tx
          .select({
            number: vouchers.number,
            voucherDate: vouchers.voucherDate,
            narration: vouchers.narration,
          })
          .from(vouchers)
          .where(eq(vouchers.id, voucherId))
      : [];
    const docNum = voucher?.number ?? voucherId.slice(0, 8);
    payable = {
      source: netting.billId ? 'bill' : 'voucher',
      billId: netting.billId,
      voucherId,
      label: `Voucher ${docNum}`,
      documentNumber: docNum,
      documentDate: voucher?.voucherDate ?? netting.nettingDate,
      narration: voucher?.narration ?? '',
      ledgerId: netting.payableLedgerId,
      ledgerName: ledger?.name ?? '',
      outstandingPaise: 0,
    };
  }

  let receivable: NettingLinkedReceivable;
  if (matchedReceivable) {
    receivable = {
      source: matchedReceivable.source,
      invoiceId: matchedReceivable.invoiceId,
      voucherId: matchedReceivable.voucherId,
      label: matchedReceivable.label,
      documentNumber: matchedReceivable.documentNumber,
      documentDate: matchedReceivable.documentDate,
      narration: matchedReceivable.narration,
      ledgerId: matchedReceivable.ledgerId,
      ledgerName: matchedReceivable.ledgerName,
      outstandingPaise: matchedReceivable.outstandingPaise,
    };
  } else {
    const [ledger] = await tx
      .select({ name: ledgers.name })
      .from(ledgers)
      .where(eq(ledgers.id, netting.receivableLedgerId));
    const voucherId = netting.receivableVoucherId ?? '';
    const [voucher] = voucherId
      ? await tx
          .select({
            number: vouchers.number,
            voucherDate: vouchers.voucherDate,
            narration: vouchers.narration,
          })
          .from(vouchers)
          .where(eq(vouchers.id, voucherId))
      : [];
    const docNum = voucher?.number ?? voucherId.slice(0, 8);
    receivable = {
      source: netting.invoiceId ? 'invoice' : 'voucher',
      invoiceId: netting.invoiceId,
      voucherId,
      label: `Voucher ${docNum}`,
      documentNumber: docNum,
      documentDate: voucher?.voucherDate ?? netting.nettingDate,
      narration: voucher?.narration ?? '',
      ledgerId: netting.receivableLedgerId,
      ledgerName: ledger?.name ?? '',
      outstandingPaise: 0,
    };
  }

  const [voucher] = netting.voucherId
    ? await tx
        .select({ number: vouchers.number })
        .from(vouchers)
        .where(eq(vouchers.id, netting.voucherId))
    : [];

  return {
    id: netting.id,
    nettingNumber: netting.nettingNumber,
    partyId: netting.partyId,
    partyName: partyLabel({ code: row.partyCode, name: row.partyName }),
    nettingDate: netting.nettingDate,
    narration: netting.narration,
    amountPaise: netting.amountPaise,
    status: netting.status,
    payable,
    receivable,
    createdAt: netting.createdAt.toISOString(),
    voucher: netting.voucherId ? { id: netting.voucherId, number: voucher?.number ?? null } : null,
  };
}

const auditView = (netting: Netting) => ({
  party: netting.partyName,
  nettingDate: netting.nettingDate,
  payable: `${netting.payable.label} (${netting.payable.ledgerName})`,
  receivable: `${netting.receivable.label} (${netting.receivable.ledgerName})`,
  amount: formatPaise(netting.amountPaise),
  narration: netting.narration || null,
});

export async function deleteNettingInTx(
  tx: Transaction,
  companyId: string,
  nettingId: string,
  actor: AuthUser,
): Promise<{ deleted: true; id: string }> {
  const [current] = await tx
    .select()
    .from(partyNettings)
    .where(eq(partyNettings.id, nettingId))
    .for('update');
  if (!current) throw new NettingError(404, NOT_FOUND);
  if (current.status !== 'draft' && current.status !== 'posted') {
    throw conflict('This netting document cannot be deleted.');
  }
  if (current.billId) {
    await assertBillNotPeriodLockedInTx(
      tx,
      actor,
      current.billId,
      'delete a netting against this bill',
    );
  }
  if (current.invoiceId) {
    await assertInvoiceNotPeriodLockedInTx(
      tx,
      actor,
      current.invoiceId,
      'delete a netting against this period bill',
    );
  }
  if (current.status === 'posted' && current.voucherId) {
    await assertLinkedVoucherDeletableInTx(tx, current.voucherId);
  }
  await recordAudit(tx, {
    companyId,
    entityType: 'netting',
    entityId: current.id,
    action: 'delete',
    actor,
    summary: `Deleted ${current.status} netting ${current.nettingNumber} (${formatPaise(current.amountPaise)})`,
  });
  await tx.delete(partyNettings).where(eq(partyNettings.id, current.id));
  if (current.voucherId) {
    await deleteLinkedVoucherInTx(tx, current.voucherId);
  }
  return { deleted: true as const, id: current.id };
}

export function registerNettingRoutes(app: FastifyInstance, options: NettingRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/netting';

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof NettingError) return reply.code(error.status).send(error.body);
    if (error instanceof PeriodBillLockError) return reply.code(error.status).send(error.body);
    if (error instanceof PostingError) {
      return reply
        .code(error.status)
        .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
    }
    throw error;
  };

  async function lockNetting(tx: Transaction, nettingId: string) {
    const [current] = await tx
      .select()
      .from(partyNettings)
      .where(eq(partyNettings.id, nettingId))
      .for('update');
    if (!current) throw new NettingError(404, NOT_FOUND);
    return current;
  }

  app.get(base, allowed('view'), async (request, reply) => {
    const parsed = listQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a valid party filter.',
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, (tx) => listSummaries(tx, parsed.data.partyId));
  });

  app.get(`${base}/open-items`, allowed('view'), async (request, reply) => {
    const parsed = openItemsQuery.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a party.',
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, async (tx) =>
      toOpenItems(await loadPartyItems(tx, parsed.data.partyId)),
    );
  });

  app.post(base, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const input = parseNetting(request.body);
      const created = await withCompany(db, companyId, async (tx) => {
        const { payable, receivable } = await validateAndResolve(tx, input);
        if (payable.source === 'bill' && payable.billId) {
          await assertBillNotPeriodLockedInTx(
            tx,
            request.auth!.user,
            payable.billId,
            'create a netting against this bill',
          );
        }
        if (receivable.source === 'invoice' && receivable.invoiceId) {
          await assertInvoiceNotPeriodLockedInTx(
            tx,
            request.auth!.user,
            receivable.invoiceId,
            'create a netting against this period bill',
          );
        }
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`netting-number:${companyId}`}))`,
        );
        const existing = await tx
          .select({ number: partyNettings.nettingNumber })
          .from(partyNettings);
        const id = uuidv7();
        await tx.insert(partyNettings).values({
          id,
          companyId,
          nettingNumber: nextNettingNumber(existing.map((row) => row.number)),
          partyId: input.partyId,
          nettingDate: input.nettingDate,
          narration: input.narration,
          amountPaise: input.amountPaise,
          billId: payable.source === 'bill' ? payable.billId : null,
          payableVoucherId: payable.source === 'voucher' ? payable.voucherId : null,
          payableLedgerId: payable.ledgerId,
          invoiceId: receivable.source === 'invoice' ? receivable.invoiceId : null,
          receivableVoucherId: receivable.source === 'voucher' ? receivable.voucherId : null,
          receivableLedgerId: receivable.ledgerId,
          createdBy: request.auth!.user.id,
        });
        const loaded = (await loadNetting(tx, id))!;
        await recordAudit(tx, {
          companyId,
          entityType: 'netting',
          entityId: id,
          action: 'create',
          actor: request.auth!.user,
          changes: diffRecords(null, auditView(loaded), NETTING_FIELDS),
          summary: `Netting ${loaded.nettingNumber} created`,
        });
        return loaded;
      });
      return reply.code(201).send(created);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${base}/:nettingId`, allowed('view'), async (request, reply) => {
    const params = nettingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const netting = await withCompany(db, request.company!.id, (tx) =>
      loadNetting(tx, params.data.nettingId),
    );
    return netting ?? reply.code(404).send(NOT_FOUND);
  });

  app.put(`${base}/:nettingId`, allowed('edit'), async (request, reply) => {
    const params = nettingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      const input = parseNetting(request.body);
      return await withCompany(db, companyId, async (tx) => {
        const current = await lockNetting(tx, params.data.nettingId);
        if (current.status !== 'draft' && current.status !== 'posted') {
          throw conflict('This netting document cannot be edited.');
        }
        if (current.billId) {
          await assertBillNotPeriodLockedInTx(
            tx,
            request.auth!.user,
            current.billId,
            'edit a netting against this bill',
          );
        }
        if (current.invoiceId) {
          await assertInvoiceNotPeriodLockedInTx(
            tx,
            request.auth!.user,
            current.invoiceId,
            'edit a netting against this period bill',
          );
        }
        if (current.status === 'posted' && current.voucherId) {
          await assertLinkedVoucherEditableInTx(tx, current.voucherId, input.nettingDate);
        }
        const before = auditView((await loadNetting(tx, current.id))!);

        // For posted edits, temporarily ignore this netting's own amount when checking open balances
        // by deleting it after locking or adjusting? Simpler: check inside savepoint if posted.
        const wasPosted = current.status === 'posted';
        const savedVoucherId = current.voucherId;
        if (wasPosted && savedVoucherId) {
          await tx
            .update(partyNettings)
            .set({ amountPaise: 0 })
            .where(eq(partyNettings.id, current.id));
        }
        let validated: Awaited<ReturnType<typeof validateAndResolve>>;
        try {
          validated = await validateAndResolve(tx, input);
        } catch (err) {
          if (wasPosted && savedVoucherId) {
            await tx
              .update(partyNettings)
              .set({ amountPaise: current.amountPaise })
              .where(eq(partyNettings.id, current.id));
          }
          throw err;
        }
        const { party, payable, receivable } = validated;
        if (payable.source === 'bill' && payable.billId) {
          await assertBillNotPeriodLockedInTx(
            tx,
            request.auth!.user,
            payable.billId,
            'edit a netting against this bill',
          );
        }
        if (receivable.source === 'invoice' && receivable.invoiceId) {
          await assertInvoiceNotPeriodLockedInTx(
            tx,
            request.auth!.user,
            receivable.invoiceId,
            'edit a netting against this period bill',
          );
        }
        await tx
          .update(partyNettings)
          .set({
            partyId: input.partyId,
            nettingDate: input.nettingDate,
            narration: input.narration,
            amountPaise: input.amountPaise,
            billId: payable.source === 'bill' ? payable.billId : null,
            payableVoucherId: payable.source === 'voucher' ? payable.voucherId : null,
            payableLedgerId: payable.ledgerId,
            invoiceId: receivable.source === 'invoice' ? receivable.invoiceId : null,
            receivableVoucherId: receivable.source === 'voucher' ? receivable.voucherId : null,
            receivableLedgerId: receivable.ledgerId,
            status: current.status,
            updatedAt: new Date(),
          })
          .where(eq(partyNettings.id, current.id));

        if (wasPosted && savedVoucherId) {
          const [voucher] = await tx.select().from(vouchers).where(eq(vouchers.id, savedVoucherId));
          if (voucher) {
            await validatePeriodAndYearForPosting(
              tx,
              { ...voucher, voucherDate: input.nettingDate },
              { system: true },
            );
            const [payableDimensions, receivableDimensions] = await Promise.all([
              sourceLineDimensions(tx, payable.voucherId, payable.ledgerId, party.id, 'payable'),
              sourceLineDimensions(
                tx,
                receivable.voucherId,
                receivable.ledgerId,
                party.id,
                'receivable',
              ),
            ]);
            const voucherNarration = input.narration
              ? `Netting ${current.nettingNumber} (${payable.label} against ${receivable.label}): ${input.narration}`
              : `Netting ${current.nettingNumber}: ${payable.label} settled against ${receivable.label}`;
            await tx.execute(
              sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
            );
            await tx
              .update(vouchers)
              .set({
                voucherDate: input.nettingDate,
                narration: voucherNarration,
                updatedAt: new Date(),
              })
              .where(eq(vouchers.id, voucher.id));
            await tx.delete(voucherLines).where(eq(voucherLines.voucherId, voucher.id));
            await insertLines(
              tx,
              companyId,
              voucher.id,
              nettingPostingLines({
                partyId: party.id,
                payableLedgerId: payable.ledgerId,
                receivableLedgerId: receivable.ledgerId,
                amountPaise: input.amountPaise,
                payableDimensions,
                receivableDimensions,
              }),
            );
            await validateLinesAndDimensionsForPosting(tx, {
              ...voucher,
              voucherDate: input.nettingDate,
            });
          }
        }

        const updated = (await loadNetting(tx, current.id))!;
        await recordAudit(tx, {
          companyId,
          entityType: 'netting',
          entityId: current.id,
          action: 'edit',
          actor: request.auth!.user,
          changes: diffRecords(before, auditView(updated), NETTING_FIELDS),
          summary: wasPosted ? `Edited posted netting ${current.nettingNumber}` : undefined,
        });
        return updated;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${base}/:nettingId/history`, allowed('view'), async (request, reply) => {
    const params = nettingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'netting', params.data.nettingId),
    );
  });

  /** Posts a draft netting: debits the party's payable ledger and credits its receivable ledger. */
  app.delete(`${base}/:nettingId`, allowed('edit'), async (request, reply) => {
    const params = nettingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, (tx) =>
        deleteNettingInTx(tx, companyId, params.data.nettingId, actor),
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

  app.post(`${base}/:nettingId/post`, allowed('post'), async (request, reply) => {
    const params = nettingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, async (tx) => {
        const current = await lockNetting(tx, params.data.nettingId);
        if (current.status !== 'draft') {
          throw conflict(
            current.status === 'posted'
              ? 'This netting document is already posted.'
              : 'Only draft netting documents can be posted.',
          );
        }

        // Serialize settlements for this party and lock linked documents against concurrent payments/receipts.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`party-settlement:${current.partyId}`}))`,
        );
        if (current.billId) {
          await assertBillNotPeriodLockedInTx(
            tx,
            actor,
            current.billId,
            'post a netting against this bill',
          );
          await tx
            .select({ id: bills.id })
            .from(bills)
            .where(eq(bills.id, current.billId))
            .for('update');
        }
        if (current.invoiceId) {
          await assertInvoiceNotPeriodLockedInTx(
            tx,
            actor,
            current.invoiceId,
            'post a netting against this period bill',
          );
          await tx
            .select({ id: invoices.id })
            .from(invoices)
            .where(eq(invoices.id, current.invoiceId))
            .for('update');
        }

        const { party, payable, receivable } = await validateAndResolve(tx, {
          partyId: current.partyId,
          nettingDate: current.nettingDate,
          amountPaise: current.amountPaise,
          narration: current.narration,
          billId: current.billId,
          payableVoucherId: current.payableVoucherId,
          payableLedgerId: current.payableLedgerId,
          invoiceId: current.invoiceId,
          receivableVoucherId: current.receivableVoucherId,
          receivableLedgerId: current.receivableLedgerId,
        });

        const [payableDimensions, receivableDimensions] = await Promise.all([
          sourceLineDimensions(tx, payable.voucherId, payable.ledgerId, party.id, 'payable'),
          sourceLineDimensions(
            tx,
            receivable.voucherId,
            receivable.ledgerId,
            party.id,
            'receivable',
          ),
        ]);

        const voucherNarration = current.narration
          ? `Netting ${current.nettingNumber} (${payable.label} against ${receivable.label}): ${current.narration}`
          : `Netting ${current.nettingNumber}: ${payable.label} settled against ${receivable.label}`;

        const voucherId = uuidv7();
        await tx.insert(vouchers).values({
          id: voucherId,
          companyId,
          type: 'adjustment',
          status: 'draft',
          voucherDate: current.nettingDate,
          narration: voucherNarration,
          createdBy: actor.id,
        });
        await insertLines(
          tx,
          companyId,
          voucherId,
          nettingPostingLines({
            partyId: party.id,
            payableLedgerId: payable.ledgerId,
            receivableLedgerId: receivable.ledgerId,
            amountPaise: current.amountPaise,
            payableDimensions,
            receivableDimensions,
          }),
        );
        const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
        const number = await postDraft(tx, draft!, actor, { number: '' });

        await tx
          .update(partyNettings)
          .set({ status: 'posted', voucherId, updatedAt: new Date() })
          .where(eq(partyNettings.id, current.id));

        await recordAudit(tx, {
          companyId,
          entityType: 'netting',
          entityId: current.id,
          action: 'post',
          actor,
          summary: `Posted as adjustment voucher ${number}; netted ${formatPaise(current.amountPaise)} (${payable.label} against ${receivable.label})`,
        });
        if (current.billId) {
          const remainingPayable = payable.outstandingPaise - current.amountPaise;
          await recordAudit(tx, {
            companyId,
            entityType: 'bill',
            entityId: current.billId,
            action: 'adjust',
            actor,
            summary: `Netting ${current.nettingNumber} (${number}) settled ${formatPaise(current.amountPaise)} against ${receivable.label}; ${
              remainingPayable > 0
                ? `${formatPaise(remainingPayable)} still payable`
                : 'nothing left to pay'
            }`,
          });
        }
        if (current.invoiceId) {
          const remainingReceivable = receivable.outstandingPaise - current.amountPaise;
          await recordAudit(tx, {
            companyId,
            entityType: 'invoice',
            entityId: current.invoiceId,
            action: 'adjust',
            actor,
            summary: `Netting ${current.nettingNumber} (${number}) settled ${formatPaise(current.amountPaise)} against ${payable.label}; ${
              remainingReceivable > 0
                ? `${formatPaise(remainingReceivable)} still receivable`
                : 'nothing left to collect'
            }`,
          });
        }

        return (await loadNetting(tx, current.id))!;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });
}
