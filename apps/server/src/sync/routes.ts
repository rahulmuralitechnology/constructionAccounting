import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, gt, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  accountingPeriods,
  advanceReturns,
  advanceSettlements,
  approvalWorkflows,
  attachments,
  auditLog,
  billLines,
  bills,
  companies,
  creditNotes,
  customerReceipts,
  debitNotes,
  devices,
  dimensionValues,
  employeeAdvances,
  employeeGrades,
  expenseCategories,
  expenseClaims,
  expensePolicyRules,
  financialYears,
  invoices,
  ledgerGroups,
  ledgers,
  officeExpenses,
  parties,
  partyNettings,
  pettyCashEntries,
  pettyCashFunds,
  pettyCashReconciliations,
  recurringBills,
  reimbursementPaymentClaims,
  reimbursementPayments,
  retentionReleases,
  supplierPayments,
  syncChanges,
  syncCommands,
  users,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import {
  CLIENT_HEADER,
  DEVICE_ID_HEADER,
  DEVICE_TOKEN_HEADER,
  SESSION_COOKIE,
  type ApiErrorBody,
  type AuthUser,
  type SessionInfo,
} from '@ledgerworks/core';
import {
  APPROVAL_DOCUMENT_TYPES,
  can,
  canExecuteSyncCommand,
  DEFAULT_APPROVAL_STEPS,
  documentCategoryLabel,
  forbiddenMessage,
  isAdvanceInProjectScope,
  isBillInProjectScope,
  isClaimEditable,
  isClaimInProjectScope,
  isExpenseInProjectScope,
  isInvoiceInProjectScope,
  isPettyCashFundInProjectScope,
  isProjectScoped,
  isRecurringBillInProjectScope,
  isReimbursementInProjectScope,
  isSyncEntityCollection,
  isVoucherDirectlyInProjectScope,
  scopeCompanyDataToProjects,
  SYNC_ATTACHMENT_ENTITIES,
  SYNC_COMMAND_TYPES,
  syncCommandPermission,
  type ApprovalRequest,
  type ApprovalWorkflow,
  type AuditEntityType,
  type CompanySummary,
  type DeviceInfo,
  type FinancialYear,
  type NumberingRule,
  type OutboxCommand,
  type ProjectDetail,
  type ProjectMember,
  type StoredDocument,
  type SyncAttachmentUploadResponse,
  type SyncBootstrapResponse,
  type SyncChangesResponse,
  type SyncCommandResult,
  type SyncCompanyData,
  type SyncCompanyMembershipUpdate,
  type SyncCompanyMeta,
  type SyncedAuditRecord,
  type SyncEntityChange,
  type SyncEntityCollection,
  type SyncPushResponse,
} from '@ledgerworks/domain';
import type { Database, FileStore } from '../services';
import { loadEmployeeAdvance } from '../advances/routes';
import { loadUserAlertPreferences } from '../notifications/routes';
import { loadPettyCashFund } from '../petty-cash/routes';
import { loadEmployeeReimbursement } from '../reimbursements/routes';
import { allRequests } from '../approvals/engine';
import {
  decodeUpload,
  listAttachments,
  storeAttachment,
  UPLOAD_BODY_LIMIT,
} from '../attachments/store';
import { recordAudit } from '../audit/audit';
import { createSession, hashToken, toAuthUser, type SessionPolicy } from '../auth/sessions';
import {
  BillError,
  createDraftBillInTx,
  loadBill,
  submitDraftBillInTx,
  updateDraftBillInTx,
} from '../bills/routes';
import {
  ClaimError,
  createDraftClaimInTx,
  createEmployeeGradeInTx,
  listEmployeeGradesInTx,
  loadEmployeeGrade,
  loadExpenseClaim,
  submitDraftClaimInTx,
  updateDraftClaimInTx,
  updateEmployeeGradeInTx,
} from '../claims/routes';
import { toLedgerGroup } from '../chart/chart';
import {
  accessibleCompanies,
  mapWithConcurrency,
  withCompany,
  type Transaction,
} from '../companies/context';
import { toCompany } from '../companies/routes';
import { loadOfflineTimeLimits } from '../devices/routes';
import { loadDimensionValuesInTx, toValue } from '../dimensions/routes';
import {
  createDraftExpenseInTx,
  createExpenseCategoryInTx,
  ExpenseError,
  listExpenseCategoriesInTx,
  loadExpenseCategory,
  loadOfficeExpense,
  submitDraftExpenseInTx,
  updateDraftExpenseInTx,
  updateExpenseCategoryInTx,
} from '../expenses/routes';
import {
  createExpensePolicyInTx,
  ExpensePolicyError,
  listExpensePoliciesInTx,
  loadExpensePolicy,
  updateExpensePolicyInTx,
} from '../expenses/policy-routes';
import { listFinancialYears } from '../financial-years/years';
import {
  createDraftInvoiceInTx,
  InvoiceError,
  loadInvoice,
  loadRetentionRelease,
  submitDraftInvoiceInTx,
  updateDraftInvoiceInTx,
} from '../invoices/routes';
import { ledgerBalances, toLedger } from '../ledgers/routes';
import { loadNetting } from '../netting/routes';
import { loadOpeningBalances } from '../opening-balances/routes';
import { createPartyInTx, PartyError, toParty, updatePartyInTx } from '../parties/routes';
import { loadPayment } from '../payments/routes';
import { loadPeriodClose } from '../periods/routes';
import { companyPeople, loadProjectDetailsInTx } from '../projects/routes';
import { AttendanceError, createAttendanceInTx } from '../projects/attendance';
import { loadReceipt } from '../receipts/routes';
import { loadTemplate } from '../recurring-bills/routes';
import { listRules } from '../vouchers/numbering';
import {
  createDraftVoucherInTx,
  deleteDraftVoucherInTx,
  loadVoucher,
  PostingError,
  postVoucherFromDeviceInTx,
  submitDraftVoucherInTx,
  updateDraftVoucherInTx,
  VoucherValidationError,
} from '../vouchers/routes';

export interface SyncRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
  sessionPolicy: SessionPolicy;
  files?: FileStore;
}

const syncHeaders = z.object({
  [CLIENT_HEADER]: z.literal('desktop'),
  [DEVICE_ID_HEADER]: z.uuid(),
  [DEVICE_TOKEN_HEADER]: z.string().regex(/^[\w-]{43}$/),
});

const resumeSessionBody = z.object({
  userId: z.uuid(),
});

const outboxCommandSchema = z.object({
  commandId: z.uuid(),
  companyId: z.uuid(),
  userId: z.uuid(),
  commandType: z.enum(SYNC_COMMAND_TYPES),
  entityId: z.uuid(),
  payload: z.unknown(),
  createdAt: z.string().max(64),
});

const pushBody = z.object({
  commands: z.array(outboxCommandSchema).max(500),
});

const syncAttachmentBody = z.object({
  attachmentId: z.uuid(),
  companyId: z.uuid(),
  userId: z.uuid(),
  entityType: z.enum(SYNC_ATTACHMENT_ENTITIES),
  entityId: z.uuid(),
  category: z.string().max(30).default(''),
  fileName: z.string().max(1000).default(''),
  contentType: z.string().max(200).default(''),
  dataBase64: z.string().default(''),
  createdAt: z.string().max(64).optional(),
});

const changesQuery = z.object({
  since: z.coerce.number().int().min(0),
  knownCompanies: z.string().max(10_000).optional().default(''),
});

const uuidSchema = z.uuid();

async function currentSyncSeq(db: Database): Promise<number> {
  const result = await db.execute<{ seq: string | number }>(
    sql`select "current_sync_seq"() as seq`,
  );
  return Number(result.rows[0]?.seq ?? 0);
}

const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;

const requester = alias(users, 'sync_device_requester');

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function loadProjectsForSync(tx: Transaction): Promise<ProjectDetail[]> {
  return loadProjectDetailsInTx(tx);
}

async function loadCompanySyncData(
  db: Database,
  summary: CompanySummary,
  userId: string,
): Promise<SyncCompanyData> {
  return withCompany(db, summary.id, async (tx) => {
    const [companyRow] = await tx.select().from(companies).where(eq(companies.id, summary.id));
    if (!companyRow) {
      throw new Error(`Permitted company ${summary.id} was not found.`);
    }

    const canViewAccounting = can(summary.role, 'accounting', 'view');
    const canViewProjects = can(summary.role, 'projects', 'view');
    const canEditProjects = can(summary.role, 'projects', 'edit');
    const canViewDocuments = can(summary.role, 'documents', 'view');
    const projectScoped = isProjectScoped(summary.role);

    const allProjects = canViewProjects ? await loadProjectsForSync(tx) : [];
    const visibleProjects = projectScoped
      ? allProjects.filter((project) => project.members.some((member) => member.userId === userId))
      : allProjects;
    const assignedProjectIds = projectScoped ? visibleProjects.map((project) => project.id) : null;
    const people = canEditProjects ? await companyPeople(tx, summary.id) : [];

    if (!canViewAccounting) {
      return {
        summary,
        profile: toCompany(companyRow),
        assignedProjectIds,
        ledgerGroups: [],
        ledgers: [],
        financialYears: [],
        periodCloses: [],
        numberingRules: {},
        openingBalances: { year: null, lines: [] },
        dimensionValues: [],
        projects: visibleProjects,
        people,
        parties: [],
        partyDocuments: {},
        vouchers: [],
        bills: [],
        billAttachments: {},
        payments: [],
        recurringBills: [],
        invoices: [],
        invoiceAttachments: {},
        retentionReleases: [],
        receipts: [],
        nettings: [],
        expenseCategories: [],
        expensePolicies: [],
        employeeGrades: [],
        officeExpenses: [],
        expenseAttachments: {},
        expenseClaims: [],
        claimAttachments: {},
        employeeAdvances: [],
        reimbursementPayments: [],
        pettyCashFunds: [],
        pettyCashAttachments: {},
        approvalWorkflows: [],
        approvalRequests: [],
        auditEntries: [],
      };
    }

    const [
      groupRows,
      ledgerRows,
      balances,
      years,
      yearRows,
      periodRows,
      openingBalancesData,
      dimRows,
      partyRows,
      voucherIdRows,
      billIdRows,
      paymentIdRows,
      templateIdRows,
      invoiceIdRows,
      releaseIdRows,
      receiptIdRows,
      nettingIdRows,
      loadedExpenseCategories,
      loadedExpensePolicies,
      loadedEmployeeGrades,
      expenseIdRows,
      claimIdRows,
      advanceIdRows,
      reimbursementIdRows,
      pettyCashFundIdRows,
      workflowRows,
      requests,
      auditRows,
    ] = await Promise.all([
      tx.select().from(ledgerGroups).orderBy(asc(ledgerGroups.name)),
      tx.select().from(ledgers).orderBy(asc(ledgers.name)),
      ledgerBalances(tx),
      listFinancialYears(tx),
      tx.select().from(financialYears).orderBy(asc(financialYears.startDate)),
      tx.select().from(accountingPeriods).orderBy(asc(accountingPeriods.periodNo)),
      loadOpeningBalances(tx),
      loadDimensionValuesInTx(tx),
      tx.select().from(parties).orderBy(asc(parties.name)),
      tx
        .select({ id: vouchers.id })
        .from(vouchers)
        .orderBy(desc(vouchers.voucherDate), desc(vouchers.createdAt)),
      tx
        .select({ id: bills.id })
        .from(bills)
        .orderBy(desc(bills.invoiceDate), desc(bills.createdAt)),
      tx
        .select({ id: supplierPayments.id })
        .from(supplierPayments)
        .orderBy(desc(supplierPayments.paymentDate), desc(supplierPayments.createdAt)),
      tx.select({ id: recurringBills.id }).from(recurringBills).orderBy(asc(recurringBills.name)),
      tx
        .select({ id: invoices.id })
        .from(invoices)
        .orderBy(desc(invoices.invoiceDate), desc(invoices.invoiceNumber)),
      tx
        .select({ id: retentionReleases.id })
        .from(retentionReleases)
        .orderBy(desc(retentionReleases.releaseDate), desc(retentionReleases.createdAt)),
      tx
        .select({ id: customerReceipts.id })
        .from(customerReceipts)
        .orderBy(desc(customerReceipts.receiptDate), desc(customerReceipts.createdAt)),
      tx
        .select({ id: partyNettings.id })
        .from(partyNettings)
        .orderBy(desc(partyNettings.nettingDate), desc(partyNettings.nettingNumber)),
      listExpenseCategoriesInTx(tx, summary.id),
      listExpensePoliciesInTx(tx),
      listEmployeeGradesInTx(tx),
      tx
        .select({ id: officeExpenses.id })
        .from(officeExpenses)
        .orderBy(desc(officeExpenses.expenseDate), desc(officeExpenses.expenseNumber)),
      tx
        .select({ id: expenseClaims.id })
        .from(expenseClaims)
        .orderBy(desc(expenseClaims.fromDate), desc(expenseClaims.claimNumber)),
      tx
        .select({ id: employeeAdvances.id })
        .from(employeeAdvances)
        .orderBy(desc(employeeAdvances.advanceDate), desc(employeeAdvances.advanceNumber)),
      tx
        .select({ id: reimbursementPayments.id })
        .from(reimbursementPayments)
        .orderBy(
          desc(reimbursementPayments.paymentDate),
          desc(reimbursementPayments.reimbursementNumber),
        ),
      tx
        .select({ id: pettyCashFunds.id })
        .from(pettyCashFunds)
        .orderBy(desc(pettyCashFunds.active), asc(pettyCashFunds.name)),
      tx.select().from(approvalWorkflows),
      allRequests(tx),
      tx.select().from(auditLog).orderBy(desc(auditLog.occurredAt), desc(auditLog.id)),
    ]);

    const numberingRules: Record<string, NumberingRule[]> = {};
    for (const yearRow of yearRows) {
      numberingRules[yearRow.id] = await listRules(tx, yearRow);
    }

    const periodCloses = await Promise.all(
      periodRows.map((periodRow) => loadPeriodClose(tx, periodRow)),
    );

    const nonNull = <T>(items: (T | null)[]): T[] =>
      items.filter((item): item is T => item !== null);

    const [
      loadedVouchers,
      loadedBills,
      loadedPayments,
      loadedTemplates,
      loadedInvoices,
      loadedReleases,
      loadedReceipts,
      loadedNettings,
      loadedExpenses,
      loadedClaims,
      loadedAdvances,
      loadedReimbursements,
      loadedPettyCashFunds,
    ] = await Promise.all([
      Promise.all(voucherIdRows.map((row) => loadVoucher(tx, row.id))).then(nonNull),
      Promise.all(billIdRows.map((row) => loadBill(tx, row.id))).then(nonNull),
      Promise.all(paymentIdRows.map((row) => loadPayment(tx, row.id))).then(nonNull),
      Promise.all(templateIdRows.map((row) => loadTemplate(tx, row.id))).then(nonNull),
      Promise.all(invoiceIdRows.map((row) => loadInvoice(tx, row.id))).then(nonNull),
      Promise.all(releaseIdRows.map((row) => loadRetentionRelease(tx, row.id))).then(nonNull),
      Promise.all(receiptIdRows.map((row) => loadReceipt(tx, row.id))).then(nonNull),
      Promise.all(nettingIdRows.map((row) => loadNetting(tx, row.id))).then(nonNull),
      Promise.all(expenseIdRows.map((row) => loadOfficeExpense(tx, row.id))).then(nonNull),
      Promise.all(claimIdRows.map((row) => loadExpenseClaim(tx, row.id))).then(nonNull),
      Promise.all(advanceIdRows.map((row) => loadEmployeeAdvance(tx, row.id))).then(nonNull),
      Promise.all(reimbursementIdRows.map((row) => loadEmployeeReimbursement(tx, row.id))).then(
        nonNull,
      ),
      Promise.all(pettyCashFundIdRows.map((row) => loadPettyCashFund(tx, row.id))).then(nonNull),
    ]);

    const partyDocuments: Record<string, StoredDocument[]> = {};
    if (canViewDocuments) {
      for (const partyRow of partyRows) {
        const docs = await listAttachments(tx, 'party', partyRow.id);
        if (docs.length > 0) partyDocuments[partyRow.id] = docs;
      }
    }

    const billAttachments: Record<string, StoredDocument[]> = {};
    for (const bill of loadedBills) {
      const docs = await listAttachments(tx, 'bill', bill.id);
      if (docs.length > 0) billAttachments[bill.id] = docs;
    }

    const invoiceAttachments: Record<string, StoredDocument[]> = {};
    for (const invoice of loadedInvoices) {
      const docs = await listAttachments(tx, 'invoice', invoice.id);
      if (docs.length > 0) invoiceAttachments[invoice.id] = docs;
    }

    const expenseAttachments: Record<string, StoredDocument[]> = {};
    for (const expense of loadedExpenses) {
      const docs = await listAttachments(tx, 'expense', expense.id);
      if (docs.length > 0) expenseAttachments[expense.id] = docs;
    }

    const claimAttachments: Record<string, StoredDocument[]> = {};
    for (const claim of loadedClaims) {
      const docs = await listAttachments(tx, 'claim', claim.id);
      if (docs.length > 0) claimAttachments[claim.id] = docs;
    }

    const pettyCashAttachments: Record<string, StoredDocument[]> = {};
    for (const fund of loadedPettyCashFunds) {
      for (const entry of fund.entries) {
        const docs = await listAttachments(tx, 'petty_cash', entry.id);
        if (docs.length > 0) pettyCashAttachments[entry.id] = docs;
      }
    }

    const workflows: ApprovalWorkflow[] = APPROVAL_DOCUMENT_TYPES.map(({ value }) => {
      const configured = workflowRows.find((row) => row.documentType === value);
      return {
        documentType: value,
        steps: configured?.steps ?? DEFAULT_APPROVAL_STEPS,
        configured: Boolean(configured),
      };
    });

    const auditEntries: SyncedAuditRecord[] = auditRows.map((row) => ({
      id: row.id,
      entityType: row.entityType as AuditEntityType,
      entityId: row.entityId,
      entry: {
        id: row.id,
        action: row.action,
        actorName: row.actorName,
        occurredAt: row.occurredAt.toISOString(),
        changes: row.changes,
        summary: row.summary,
      },
    }));

    return scopeCompanyDataToProjects({
      summary,
      profile: toCompany(companyRow),
      assignedProjectIds,
      ledgerGroups: groupRows.map(toLedgerGroup),
      ledgers: ledgerRows.map((row) => toLedger(row, balances.get(row.id) ?? 0)),
      financialYears: years,
      periodCloses,
      numberingRules,
      openingBalances: openingBalancesData,
      dimensionValues: dimRows,
      projects: visibleProjects,
      people,
      parties: partyRows.map(toParty),
      partyDocuments,
      vouchers: loadedVouchers,
      bills: loadedBills,
      billAttachments,
      payments: loadedPayments,
      recurringBills: loadedTemplates,
      invoices: loadedInvoices,
      invoiceAttachments,
      retentionReleases: loadedReleases,
      receipts: loadedReceipts,
      nettings: loadedNettings,
      expenseCategories: loadedExpenseCategories,
      expensePolicies: loadedExpensePolicies,
      employeeGrades: loadedEmployeeGrades,
      officeExpenses: loadedExpenses,
      expenseAttachments,
      expenseClaims: loadedClaims,
      claimAttachments,
      employeeAdvances: loadedAdvances,
      reimbursementPayments: loadedReimbursements,
      pettyCashFunds: loadedPettyCashFunds,
      pettyCashAttachments,
      approvalWorkflows: workflows,
      approvalRequests: requests,
      auditEntries,
    });
  });
}

function toSyncedAuditRecord(row: typeof auditLog.$inferSelect): SyncedAuditRecord {
  return {
    id: row.id,
    entityType: row.entityType as AuditEntityType,
    entityId: row.entityId,
    entry: {
      id: row.id,
      action: row.action,
      actorName: row.actorName,
      occurredAt: row.occurredAt.toISOString(),
      changes: row.changes,
      summary: row.summary,
    },
  };
}

async function computeInScopeSetsForProjectUser(
  tx: Transaction,
  assigned: ReadonlySet<string>,
): Promise<{
  billIds: Set<string>;
  debitNoteIds: Set<string>;
  invoiceIds: Set<string>;
  creditNoteIds: Set<string>;
  recurringIds: Set<string>;
  paymentIds: Set<string>;
  releaseIds: Set<string>;
  receiptIds: Set<string>;
  nettingIds: Set<string>;
  expenseIds: Set<string>;
  claimIds: Set<string>;
  advanceIds: Set<string>;
  reimbursementIds: Set<string>;
  pettyCashFundIds: Set<string>;
  pettyCashEntryIds: Set<string>;
  voucherIds: Set<string>;
}> {
  const [
    allBillLines,
    allBills,
    allDebitNotes,
    allInvoices,
    allCreditNotes,
    allRecurring,
    allPayments,
    allReleases,
    allReceipts,
    allNettings,
    allExpenses,
    allClaims,
    allAdvances,
    allAdvanceSettlements,
    allAdvanceReturns,
    allReimbursements,
    allReimbursementClaims,
    allPettyCashFunds,
    allPettyCashEntries,
    allPettyCashReconciliations,
    allVoucherLines,
  ] = await Promise.all([
    tx.select({ billId: billLines.billId, projectId: billLines.projectId }).from(billLines),
    tx.select({ id: bills.id, voucherId: bills.voucherId }).from(bills),
    tx
      .select({ id: debitNotes.id, billId: debitNotes.billId, voucherId: debitNotes.voucherId })
      .from(debitNotes),
    tx
      .select({
        id: invoices.id,
        projectId: invoices.projectId,
        voucherId: invoices.voucherId,
      })
      .from(invoices),
    tx
      .select({
        id: creditNotes.id,
        invoiceId: creditNotes.invoiceId,
        voucherId: creditNotes.voucherId,
      })
      .from(creditNotes),
    tx.select({ id: recurringBills.id, projectId: recurringBills.projectId }).from(recurringBills),
    tx
      .select({ id: supplierPayments.id })
      .from(supplierPayments)
      .then((rows) => Promise.all(rows.map((r) => loadPayment(tx, r.id)))),
    tx
      .select({
        id: retentionReleases.id,
        invoiceId: retentionReleases.invoiceId,
        voucherId: retentionReleases.voucherId,
      })
      .from(retentionReleases),
    tx
      .select({ id: customerReceipts.id })
      .from(customerReceipts)
      .then((rows) => Promise.all(rows.map((r) => loadReceipt(tx, r.id)))),
    tx
      .select({
        id: partyNettings.id,
        billId: partyNettings.billId,
        payableVoucherId: partyNettings.payableVoucherId,
        invoiceId: partyNettings.invoiceId,
        receivableVoucherId: partyNettings.receivableVoucherId,
        voucherId: partyNettings.voucherId,
      })
      .from(partyNettings),
    tx
      .select({
        id: officeExpenses.id,
        projectId: officeExpenses.projectId,
        voucherId: officeExpenses.voucherId,
      })
      .from(officeExpenses),
    tx
      .select({
        id: expenseClaims.id,
        projectId: expenseClaims.projectId,
        voucherId: expenseClaims.voucherId,
        settlementVoucherId: expenseClaims.settlementVoucherId,
      })
      .from(expenseClaims),
    tx
      .select({
        id: employeeAdvances.id,
        projectId: employeeAdvances.projectId,
        voucherId: employeeAdvances.voucherId,
      })
      .from(employeeAdvances),
    tx
      .select({
        advanceId: advanceSettlements.advanceId,
        voucherId: advanceSettlements.voucherId,
      })
      .from(advanceSettlements),
    tx
      .select({
        advanceId: advanceReturns.advanceId,
        voucherId: advanceReturns.voucherId,
      })
      .from(advanceReturns),
    tx
      .select({
        id: reimbursementPayments.id,
        voucherId: reimbursementPayments.voucherId,
      })
      .from(reimbursementPayments),
    tx
      .select({
        reimbursementId: reimbursementPaymentClaims.reimbursementId,
        claimId: reimbursementPaymentClaims.claimId,
      })
      .from(reimbursementPaymentClaims),
    tx
      .select({
        id: pettyCashFunds.id,
        projectId: pettyCashFunds.projectId,
      })
      .from(pettyCashFunds),
    tx
      .select({
        id: pettyCashEntries.id,
        fundId: pettyCashEntries.fundId,
        projectId: pettyCashEntries.projectId,
        voucherId: pettyCashEntries.voucherId,
      })
      .from(pettyCashEntries),
    tx
      .select({
        fundId: pettyCashReconciliations.fundId,
        voucherId: pettyCashReconciliations.voucherId,
      })
      .from(pettyCashReconciliations),
    tx
      .select({ voucherId: voucherLines.voucherId, projectId: voucherLines.projectId })
      .from(voucherLines),
  ]);

  const linesByBill = new Map<string, { projectId: string | null }[]>();
  for (const line of allBillLines) {
    const list = linesByBill.get(line.billId) ?? [];
    list.push({ projectId: line.projectId });
    linesByBill.set(line.billId, list);
  }
  const billIds = new Set<string>();
  const linkedVoucherIds = new Set<string>();
  for (const bill of allBills) {
    const lines = linesByBill.get(bill.id) ?? [];
    if (
      lines.some((line) => line.projectId !== null && assigned.has(line.projectId)) &&
      lines.every((line) => line.projectId === null || assigned.has(line.projectId))
    ) {
      billIds.add(bill.id);
      if (bill.voucherId) linkedVoucherIds.add(bill.voucherId);
    }
  }

  const debitNoteIds = new Set<string>();
  for (const note of allDebitNotes) {
    if (billIds.has(note.billId)) {
      debitNoteIds.add(note.id);
      linkedVoucherIds.add(note.voucherId);
    }
  }

  const invoiceIds = new Set<string>();
  for (const invoice of allInvoices) {
    if (invoice.projectId !== null && assigned.has(invoice.projectId)) {
      invoiceIds.add(invoice.id);
      if (invoice.voucherId) linkedVoucherIds.add(invoice.voucherId);
    }
  }

  const creditNoteIds = new Set<string>();
  for (const note of allCreditNotes) {
    if (invoiceIds.has(note.invoiceId)) {
      creditNoteIds.add(note.id);
      linkedVoucherIds.add(note.voucherId);
    }
  }

  const recurringIds = new Set<string>();
  for (const template of allRecurring) {
    if (template.projectId !== null && assigned.has(template.projectId)) {
      recurringIds.add(template.id);
    }
  }

  const paymentIds = new Set<string>();
  for (const payment of allPayments) {
    if (!payment) continue;
    if (
      payment.allocations.length > 0 &&
      payment.allocations.every((alloc) => billIds.has(alloc.billId))
    ) {
      paymentIds.add(payment.id);
      linkedVoucherIds.add(payment.voucher.id);
    }
  }

  const releaseIds = new Set<string>();
  for (const release of allReleases) {
    if (invoiceIds.has(release.invoiceId)) {
      releaseIds.add(release.id);
      linkedVoucherIds.add(release.voucherId);
    }
  }

  const receiptIds = new Set<string>();
  for (const receipt of allReceipts) {
    if (!receipt) continue;
    if (
      receipt.allocations.length > 0 &&
      receipt.allocations.every((alloc) => invoiceIds.has(alloc.invoiceId))
    ) {
      receiptIds.add(receipt.id);
      linkedVoucherIds.add(receipt.voucher.id);
    }
  }

  const linesByVoucher = new Map<string, { projectId: string | null }[]>();
  for (const line of allVoucherLines) {
    const list = linesByVoucher.get(line.voucherId) ?? [];
    list.push({ projectId: line.projectId });
    linesByVoucher.set(line.voucherId, list);
  }
  const directlyScopedVoucherIds = new Set<string>();
  for (const [voucherId, lines] of linesByVoucher) {
    if (
      lines.some((line) => line.projectId !== null && assigned.has(line.projectId)) &&
      lines.every((line) => line.projectId === null || assigned.has(line.projectId))
    ) {
      directlyScopedVoucherIds.add(voucherId);
      linkedVoucherIds.add(voucherId);
    }
  }

  const nettingIds = new Set<string>();
  for (const netting of allNettings) {
    const payableInScope = netting.billId
      ? billIds.has(netting.billId)
      : netting.payableVoucherId !== null && directlyScopedVoucherIds.has(netting.payableVoucherId);
    const receivableInScope = netting.invoiceId
      ? invoiceIds.has(netting.invoiceId)
      : netting.receivableVoucherId !== null &&
        directlyScopedVoucherIds.has(netting.receivableVoucherId);
    if (payableInScope && receivableInScope) {
      nettingIds.add(netting.id);
      if (netting.voucherId) linkedVoucherIds.add(netting.voucherId);
    }
  }

  const expenseIds = new Set<string>();
  for (const expense of allExpenses) {
    if (expense.projectId !== null && assigned.has(expense.projectId)) {
      expenseIds.add(expense.id);
      if (expense.voucherId) linkedVoucherIds.add(expense.voucherId);
    }
  }

  const claimIds = new Set<string>();
  for (const claim of allClaims) {
    if (claim.projectId !== null && assigned.has(claim.projectId)) {
      claimIds.add(claim.id);
      if (claim.voucherId) linkedVoucherIds.add(claim.voucherId);
      if (claim.settlementVoucherId) linkedVoucherIds.add(claim.settlementVoucherId);
    }
  }

  const advanceIds = new Set<string>();
  for (const advance of allAdvances) {
    if (advance.projectId !== null && assigned.has(advance.projectId)) {
      advanceIds.add(advance.id);
      linkedVoucherIds.add(advance.voucherId);
    }
  }
  for (const settlement of allAdvanceSettlements) {
    if (advanceIds.has(settlement.advanceId)) {
      linkedVoucherIds.add(settlement.voucherId);
    }
  }
  for (const ret of allAdvanceReturns) {
    if (advanceIds.has(ret.advanceId)) {
      linkedVoucherIds.add(ret.voucherId);
    }
  }

  const claimIdsByReimbursement = new Map<string, string[]>();
  for (const link of allReimbursementClaims) {
    const list = claimIdsByReimbursement.get(link.reimbursementId) ?? [];
    list.push(link.claimId);
    claimIdsByReimbursement.set(link.reimbursementId, list);
  }
  const reimbursementIds = new Set<string>();
  for (const reimbursement of allReimbursements) {
    const linkedClaims = claimIdsByReimbursement.get(reimbursement.id) ?? [];
    if (linkedClaims.length > 0 && linkedClaims.every((id) => claimIds.has(id))) {
      reimbursementIds.add(reimbursement.id);
      linkedVoucherIds.add(reimbursement.voucherId);
    }
  }

  const entriesByFund = new Map<string, typeof allPettyCashEntries>();
  for (const entry of allPettyCashEntries) {
    const list = entriesByFund.get(entry.fundId) ?? [];
    list.push(entry);
    entriesByFund.set(entry.fundId, list);
  }
  const pettyCashFundIds = new Set<string>();
  const pettyCashEntryIds = new Set<string>();
  for (const fund of allPettyCashFunds) {
    const fundEntries = entriesByFund.get(fund.id) ?? [];
    const inScope =
      (fund.projectId !== null && assigned.has(fund.projectId)) ||
      fundEntries.some((entry) => entry.projectId !== null && assigned.has(entry.projectId));
    if (inScope) {
      pettyCashFundIds.add(fund.id);
      for (const entry of fundEntries) {
        pettyCashEntryIds.add(entry.id);
        linkedVoucherIds.add(entry.voucherId);
      }
    }
  }
  for (const rec of allPettyCashReconciliations) {
    if (pettyCashFundIds.has(rec.fundId) && rec.voucherId) {
      linkedVoucherIds.add(rec.voucherId);
    }
  }

  return {
    billIds,
    debitNoteIds,
    invoiceIds,
    creditNoteIds,
    recurringIds,
    paymentIds,
    releaseIds,
    receiptIds,
    nettingIds,
    expenseIds,
    claimIds,
    advanceIds,
    reimbursementIds,
    pettyCashFundIds,
    pettyCashEntryIds,
    voucherIds: linkedVoucherIds,
  };
}

async function loadCompanyMetaInTx(
  tx: Transaction,
  summary: CompanySummary,
  assigned: ReadonlySet<string> | null,
  inScopeBillIds: ReadonlySet<string> | null,
  inScopeInvoiceIds: ReadonlySet<string> | null,
  inScopeExpenseIds: ReadonlySet<string> | null,
  inScopeClaimIds: ReadonlySet<string> | null,
  inScopePettyCashEntryIds: ReadonlySet<string> | null,
): Promise<SyncCompanyMeta> {
  const [companyRow] = await tx.select().from(companies).where(eq(companies.id, summary.id));
  if (!companyRow) {
    throw new Error(`Permitted company ${summary.id} was not found.`);
  }
  const canViewAccounting = can(summary.role, 'accounting', 'view');
  const canViewDocuments = can(summary.role, 'documents', 'view');
  if (!canViewAccounting) {
    return {
      profile: toCompany(companyRow),
      openingBalances: { year: null, lines: [] },
      numberingRules: {},
      partyDocuments: {},
      billAttachments: {},
      invoiceAttachments: {},
      expenseAttachments: {},
      claimAttachments: {},
      pettyCashAttachments: {},
      approvalWorkflows: [],
    };
  }

  const [
    yearRows,
    openingBalancesRaw,
    partyRows,
    billIdRows,
    invoiceIdRows,
    expenseIdRows,
    claimIdRows,
    pettyCashEntryIdRows,
    workflowRows,
  ] = await Promise.all([
    tx.select().from(financialYears).orderBy(asc(financialYears.startDate)),
    loadOpeningBalances(tx),
    tx.select({ id: parties.id }).from(parties),
    tx.select({ id: bills.id }).from(bills),
    tx.select({ id: invoices.id }).from(invoices),
    tx.select({ id: officeExpenses.id }).from(officeExpenses),
    tx.select({ id: expenseClaims.id }).from(expenseClaims),
    tx.select({ id: pettyCashEntries.id }).from(pettyCashEntries),
    tx.select().from(approvalWorkflows),
  ]);

  const numberingRules: Record<string, NumberingRule[]> = {};
  for (const yearRow of yearRows) {
    numberingRules[yearRow.id] = await listRules(tx, yearRow);
  }

  const openingBalances = assigned
    ? {
        year: openingBalancesRaw.year,
        lines: openingBalancesRaw.lines.filter(
          (line) => line.projectId !== null && assigned.has(line.projectId),
        ),
      }
    : openingBalancesRaw;

  const partyDocuments: Record<string, StoredDocument[]> = {};
  if (canViewDocuments) {
    for (const partyRow of partyRows) {
      const docs = await listAttachments(tx, 'party', partyRow.id);
      if (docs.length > 0) partyDocuments[partyRow.id] = docs;
    }
  }

  const billAttachments: Record<string, StoredDocument[]> = {};
  for (const row of billIdRows) {
    if (inScopeBillIds && !inScopeBillIds.has(row.id)) continue;
    const docs = await listAttachments(tx, 'bill', row.id);
    if (docs.length > 0) billAttachments[row.id] = docs;
  }

  const invoiceAttachments: Record<string, StoredDocument[]> = {};
  for (const row of invoiceIdRows) {
    if (inScopeInvoiceIds && !inScopeInvoiceIds.has(row.id)) continue;
    const docs = await listAttachments(tx, 'invoice', row.id);
    if (docs.length > 0) invoiceAttachments[row.id] = docs;
  }

  const expenseAttachments: Record<string, StoredDocument[]> = {};
  for (const row of expenseIdRows) {
    if (inScopeExpenseIds && !inScopeExpenseIds.has(row.id)) continue;
    const docs = await listAttachments(tx, 'expense', row.id);
    if (docs.length > 0) expenseAttachments[row.id] = docs;
  }

  const claimAttachments: Record<string, StoredDocument[]> = {};
  for (const row of claimIdRows) {
    if (inScopeClaimIds && !inScopeClaimIds.has(row.id)) continue;
    const docs = await listAttachments(tx, 'claim', row.id);
    if (docs.length > 0) claimAttachments[row.id] = docs;
  }

  const pettyCashAttachments: Record<string, StoredDocument[]> = {};
  for (const row of pettyCashEntryIdRows) {
    if (inScopePettyCashEntryIds && !inScopePettyCashEntryIds.has(row.id)) continue;
    const docs = await listAttachments(tx, 'petty_cash', row.id);
    if (docs.length > 0) pettyCashAttachments[row.id] = docs;
  }

  const workflows: ApprovalWorkflow[] = APPROVAL_DOCUMENT_TYPES.map(({ value }) => {
    const configured = workflowRows.find((row) => row.documentType === value);
    return {
      documentType: value,
      steps: configured?.steps ?? DEFAULT_APPROVAL_STEPS,
      configured: Boolean(configured),
    };
  });

  return {
    profile: toCompany(companyRow),
    openingBalances,
    numberingRules,
    partyDocuments,
    billAttachments,
    invoiceAttachments,
    expenseAttachments,
    claimAttachments,
    pettyCashAttachments,
    approvalWorkflows: workflows,
  };
}

async function collectCompanyIncrementalChanges(
  db: Database,
  summary: CompanySummary,
  userId: string,
  since: number,
  targetSeq: number,
): Promise<
  | { kind: 'full-refresh' }
  | {
      kind: 'delta';
      companyUpdate: SyncCompanyMembershipUpdate;
      changes: SyncEntityChange[];
    }
> {
  return withCompany(db, summary.id, async (tx) => {
    const changeRows = await tx
      .select()
      .from(syncChanges)
      .where(and(gt(syncChanges.seq, since), lte(syncChanges.seq, targetSeq)))
      .orderBy(asc(syncChanges.seq));

    // Role or project assignment changes for this user require a full snapshot refresh so newly
    // assigned projects backfill historical records and unassigned projects are purged cleanly.
    if (changeRows.some((row) => row.collection === 'people' && row.entityId === userId)) {
      return { kind: 'full-refresh' };
    }

    const canViewAccounting = can(summary.role, 'accounting', 'view');
    const canViewProjects = can(summary.role, 'projects', 'view');
    const canEditProjects = can(summary.role, 'projects', 'edit');
    const projectScoped = isProjectScoped(summary.role);

    const allProjects = canViewProjects ? await loadProjectsForSync(tx) : [];
    const visibleProjects = projectScoped
      ? allProjects.filter((project) => project.members.some((member) => member.userId === userId))
      : allProjects;
    const assignedProjectIds = projectScoped ? visibleProjects.map((project) => project.id) : null;
    const assignedSet = assignedProjectIds ? new Set(assignedProjectIds) : null;

    let metaChanged = false;
    const collapsed = new Map<
      string,
      {
        collection: SyncEntityCollection;
        entityId: string;
        createdSinceLastSync: boolean;
      }
    >();

    for (const row of changeRows) {
      if (row.collection === 'meta') {
        metaChanged = true;
        continue;
      }
      if (!isSyncEntityCollection(row.collection)) continue;
      const key = `${row.collection}:${row.entityId}`;
      const existing = collapsed.get(key);
      if (!existing) {
        collapsed.set(key, {
          collection: row.collection,
          entityId: row.entityId,
          createdSinceLastSync: row.op === 'insert',
        });
      }
    }

    const scopeSets =
      assignedSet && (metaChanged || collapsed.size > 0)
        ? await computeInScopeSetsForProjectUser(tx, assignedSet)
        : null;

    const companyUpdate: SyncCompanyMembershipUpdate = {
      summary,
      assignedProjectIds,
      ...(metaChanged
        ? {
            meta: await loadCompanyMetaInTx(
              tx,
              summary,
              assignedSet,
              scopeSets?.billIds ?? null,
              scopeSets?.invoiceIds ?? null,
              scopeSets?.expenseIds ?? null,
              scopeSets?.claimIds ?? null,
              scopeSets?.pettyCashEntryIds ?? null,
            ),
          }
        : {}),
    };

    if (collapsed.size === 0) {
      return { kind: 'delta', companyUpdate, changes: [] };
    }

    let cachedBalances: Map<string, number> | null = null;
    let cachedYears: FinancialYear[] | null = null;
    let cachedPeople: ProjectMember[] | null = null;
    let cachedApprovalRequests: ApprovalRequest[] | null = null;

    const getBalances = async () => {
      cachedBalances ??= await ledgerBalances(tx);
      return cachedBalances;
    };
    const getYears = async () => {
      cachedYears ??= await listFinancialYears(tx);
      return cachedYears;
    };
    const getPeople = async () => {
      cachedPeople ??= await companyPeople(tx, summary.id);
      return cachedPeople;
    };
    const getApprovalRequests = async () => {
      cachedApprovalRequests ??= await allRequests(tx);
      return cachedApprovalRequests;
    };

    const changes: SyncEntityChange[] = [];
    const emitUnavailable = (
      collection: SyncEntityCollection,
      entityId: string,
      createdSinceLastSync: boolean,
    ) => {
      if (createdSinceLastSync) return;
      changes.push({
        companyId: summary.id,
        collection,
        entityId,
        op: 'delete',
      });
    };

    const emitUpsert = (collection: SyncEntityCollection, entityId: string, record: unknown) => {
      changes.push({
        companyId: summary.id,
        collection,
        entityId,
        op: 'upsert',
        record,
      });
    };

    for (const item of collapsed.values()) {
      const { collection, entityId, createdSinceLastSync } = item;

      if (collection === 'projects') {
        if (!canViewProjects) {
          emitUnavailable(collection, entityId, createdSinceLastSync);
          continue;
        }
        const project = allProjects.find((candidate) => candidate.id === entityId);
        if (!project || (assignedSet && !assignedSet.has(project.id))) {
          emitUnavailable(collection, entityId, createdSinceLastSync);
        } else {
          emitUpsert(collection, entityId, project);
        }
        continue;
      }

      if (collection === 'people') {
        if (!canEditProjects) {
          emitUnavailable(collection, entityId, createdSinceLastSync);
          continue;
        }
        const person = (await getPeople()).find((candidate) => candidate.userId === entityId);
        if (!person) {
          emitUnavailable(collection, entityId, createdSinceLastSync);
        } else {
          emitUpsert(collection, entityId, person);
        }
        continue;
      }

      if (!canViewAccounting) {
        emitUnavailable(collection, entityId, createdSinceLastSync);
        continue;
      }

      switch (collection) {
        case 'ledgerGroups': {
          const [row] = await tx.select().from(ledgerGroups).where(eq(ledgerGroups.id, entityId));
          if (!row) emitUnavailable(collection, entityId, createdSinceLastSync);
          else emitUpsert(collection, entityId, toLedgerGroup(row));
          break;
        }
        case 'ledgers': {
          const [row] = await tx.select().from(ledgers).where(eq(ledgers.id, entityId));
          if (!row) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            const balances = await getBalances();
            emitUpsert(collection, entityId, toLedger(row, balances.get(row.id) ?? 0));
          }
          break;
        }
        case 'financialYears': {
          const year = (await getYears()).find((candidate) => candidate.id === entityId);
          if (!year) emitUnavailable(collection, entityId, createdSinceLastSync);
          else emitUpsert(collection, entityId, year);
          break;
        }
        case 'periodCloses': {
          const [periodRow] = await tx
            .select()
            .from(accountingPeriods)
            .where(eq(accountingPeriods.id, entityId));
          if (!periodRow) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, await loadPeriodClose(tx, periodRow));
          }
          break;
        }
        case 'dimensionValues': {
          const [row] = await tx
            .select({
              value: dimensionValues,
              managerName: users.displayName,
            })
            .from(dimensionValues)
            .leftJoin(users, eq(users.id, dimensionValues.managerUserId))
            .where(eq(dimensionValues.id, entityId));
          if (
            !row ||
            (assignedSet && row.value.projectId && !assignedSet.has(row.value.projectId))
          ) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, {
              ...toValue(row.value),
              ...(row.value.kind === 'site' ? { managerName: row.managerName ?? null } : {}),
            });
          }
          break;
        }
        case 'parties': {
          const [row] = await tx.select().from(parties).where(eq(parties.id, entityId));
          if (!row) emitUnavailable(collection, entityId, createdSinceLastSync);
          else emitUpsert(collection, entityId, toParty(row));
          break;
        }
        case 'vouchers': {
          const voucher = await loadVoucher(tx, entityId);
          if (
            !voucher ||
            (assignedSet &&
              !isVoucherDirectlyInProjectScope(voucher, assignedSet) &&
              !scopeSets?.voucherIds.has(voucher.id))
          ) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, voucher);
          }
          break;
        }
        case 'bills': {
          const bill = await loadBill(tx, entityId);
          if (!bill || (assignedSet && !isBillInProjectScope(bill, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, bill);
          }
          break;
        }
        case 'payments': {
          const payment = await loadPayment(tx, entityId);
          if (!payment || (scopeSets && !scopeSets.paymentIds.has(payment.id))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, payment);
          }
          break;
        }
        case 'recurringBills': {
          const template = await loadTemplate(tx, entityId);
          if (!template || (assignedSet && !isRecurringBillInProjectScope(template, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, template);
          }
          break;
        }
        case 'invoices': {
          const invoice = await loadInvoice(tx, entityId);
          if (!invoice || (assignedSet && !isInvoiceInProjectScope(invoice, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, invoice);
          }
          break;
        }
        case 'retentionReleases': {
          const release = await loadRetentionRelease(tx, entityId);
          if (!release || (scopeSets && !scopeSets.releaseIds.has(release.id))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, release);
          }
          break;
        }
        case 'receipts': {
          const receipt = await loadReceipt(tx, entityId);
          if (!receipt || (scopeSets && !scopeSets.receiptIds.has(receipt.id))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, receipt);
          }
          break;
        }
        case 'nettings': {
          const netting = await loadNetting(tx, entityId);
          if (!netting || (scopeSets && !scopeSets.nettingIds.has(netting.id))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, netting);
          }
          break;
        }
        case 'expenseCategories': {
          const category = await loadExpenseCategory(tx, entityId);
          if (!category) emitUnavailable(collection, entityId, createdSinceLastSync);
          else emitUpsert(collection, entityId, category);
          break;
        }
        case 'expensePolicies': {
          const policy = await loadExpensePolicy(tx, entityId);
          if (!policy) emitUnavailable(collection, entityId, createdSinceLastSync);
          else emitUpsert(collection, entityId, policy);
          break;
        }
        case 'employeeGrades': {
          const grade = await loadEmployeeGrade(tx, entityId);
          if (!grade) emitUnavailable(collection, entityId, createdSinceLastSync);
          else emitUpsert(collection, entityId, grade);
          break;
        }
        case 'officeExpenses': {
          const expense = await loadOfficeExpense(tx, entityId);
          if (!expense || (assignedSet && !isExpenseInProjectScope(expense, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, expense);
          }
          break;
        }
        case 'expenseClaims': {
          const claim = await loadExpenseClaim(tx, entityId);
          if (!claim || (assignedSet && !isClaimInProjectScope(claim, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, claim);
          }
          break;
        }
        case 'employeeAdvances': {
          const advance = await loadEmployeeAdvance(tx, entityId);
          if (!advance || (assignedSet && !isAdvanceInProjectScope(advance, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, advance);
          }
          break;
        }
        case 'reimbursementPayments': {
          const reimbursement = await loadEmployeeReimbursement(tx, entityId);
          if (
            !reimbursement ||
            (assignedSet &&
              scopeSets &&
              !isReimbursementInProjectScope(reimbursement, scopeSets.claimIds))
          ) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, reimbursement);
          }
          break;
        }
        case 'pettyCashFunds': {
          const fund = await loadPettyCashFund(tx, entityId);
          if (!fund || (assignedSet && !isPettyCashFundInProjectScope(fund, assignedSet))) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
          } else {
            emitUpsert(collection, entityId, fund);
          }
          break;
        }
        case 'approvalRequests': {
          const approvalReq = (await getApprovalRequests()).find(
            (candidate) => candidate.id === entityId,
          );
          if (!approvalReq) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
            break;
          }
          if (assignedSet && scopeSets) {
            const reqInScope =
              approvalReq.documentType === 'bill'
                ? scopeSets.billIds.has(approvalReq.documentId)
                : approvalReq.documentType === 'invoice'
                  ? scopeSets.invoiceIds.has(approvalReq.documentId)
                  : approvalReq.documentType === 'netting'
                    ? scopeSets.nettingIds.has(approvalReq.documentId)
                    : approvalReq.documentType === 'journal'
                      ? scopeSets.voucherIds.has(approvalReq.documentId)
                      : approvalReq.documentType === 'payment'
                        ? scopeSets.paymentIds.has(approvalReq.documentId)
                        : approvalReq.documentType === 'expense'
                          ? scopeSets.expenseIds.has(approvalReq.documentId)
                          : scopeSets.claimIds.has(approvalReq.documentId);
            if (!reqInScope) {
              emitUnavailable(collection, entityId, createdSinceLastSync);
              break;
            }
          }
          emitUpsert(collection, entityId, approvalReq);
          break;
        }
        case 'auditEntries': {
          const [auditRow] = await tx.select().from(auditLog).where(eq(auditLog.id, entityId));
          if (!auditRow) {
            emitUnavailable(collection, entityId, createdSinceLastSync);
            break;
          }
          const record = toSyncedAuditRecord(auditRow);
          if (assignedSet && scopeSets) {
            const auditInScope = (() => {
              switch (record.entityType) {
                case 'project':
                  return assignedSet.has(record.entityId);
                case 'bill':
                  return scopeSets.billIds.has(record.entityId);
                case 'debit_note':
                  return scopeSets.debitNoteIds.has(record.entityId);
                case 'invoice':
                  return scopeSets.invoiceIds.has(record.entityId);
                case 'credit_note':
                  return scopeSets.creditNoteIds.has(record.entityId);
                case 'recurring_bill':
                  return scopeSets.recurringIds.has(record.entityId);
                case 'payment':
                  return scopeSets.paymentIds.has(record.entityId);
                case 'retention_release':
                  return scopeSets.releaseIds.has(record.entityId);
                case 'receipt':
                  return scopeSets.receiptIds.has(record.entityId);
                case 'netting':
                  return scopeSets.nettingIds.has(record.entityId);
                case 'expense':
                  return scopeSets.expenseIds.has(record.entityId);
                case 'claim':
                  return scopeSets.claimIds.has(record.entityId);
                case 'employee_advance':
                  return scopeSets.advanceIds.has(record.entityId);
                case 'reimbursement_payment':
                  return scopeSets.reimbursementIds.has(record.entityId);
                case 'petty_cash':
                  return (
                    scopeSets.pettyCashFundIds.has(record.entityId) ||
                    scopeSets.pettyCashEntryIds.has(record.entityId)
                  );
                case 'voucher':
                  return scopeSets.voucherIds.has(record.entityId);
                case 'opening_balances':
                case 'intercompany':
                  return false;
                case 'accounting_period':
                case 'approval_workflow':
                case 'company':
                case 'dimension_value':
                case 'employee_grade':
                case 'expense_category':
                case 'expense_policy':
                case 'financial_year':
                case 'ledger':
                case 'ledger_group':
                case 'party':
                case 'tax_code':
                case 'tds_section':
                case 'voucher_series':
                  return true;
              }
            })();
            if (!auditInScope) {
              emitUnavailable(collection, entityId, createdSinceLastSync);
              break;
            }
          }
          emitUpsert(collection, entityId, record);
          break;
        }
      }
    }

    return { kind: 'delta', companyUpdate, changes };
  });
}

type SyncCommandRow = typeof syncCommands.$inferSelect;

function toCommandResult(row: SyncCommandRow, idempotent: boolean): SyncCommandResult {
  const result: SyncCommandResult = {
    commandId: row.commandId,
    companyId: row.companyId,
    commandType: row.commandType as OutboxCommand['commandType'],
    entityId: row.entityId,
    status: row.status,
    idempotent,
    result: row.resultJson,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    appliedAt: row.appliedAt.toISOString(),
  };
  if (row.fieldErrors) result.fieldErrors = row.fieldErrors;
  return result;
}

class DraftConflictError extends Error {
  constructor(
    message: string,
    readonly snapshot: unknown,
  ) {
    super(message);
  }
}

class SyncForbiddenError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function classifyCommandError(error: unknown): {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  snapshot?: unknown;
} | null {
  if (error instanceof DraftConflictError) {
    return {
      code: 'DRAFT_CONFLICT',
      message: error.message,
      snapshot: error.snapshot,
    };
  }
  if (error instanceof SyncForbiddenError) {
    return {
      code: 'FORBIDDEN',
      message: error.message,
    };
  }
  if (
    error instanceof BillError ||
    error instanceof InvoiceError ||
    error instanceof PartyError ||
    error instanceof ExpenseError ||
    error instanceof ExpensePolicyError ||
    error instanceof ClaimError ||
    error instanceof AttendanceError
  ) {
    return {
      code: error.body.code,
      message: error.body.message,
      ...(error.body.fieldErrors ? { fieldErrors: error.body.fieldErrors } : {}),
    };
  }
  if (error instanceof VoucherValidationError) {
    return {
      code: 'VALIDATION_FAILED',
      message: error.message,
      fieldErrors: error.fieldErrors,
    };
  }
  if (error instanceof PostingError) {
    return { code: error.code, message: error.message };
  }
  const pgCode = (error as { cause?: { code?: string } }).cause?.code;
  if (pgCode === '23505') {
    return {
      code: 'CONFLICT',
      message: 'A record with this identifier or number already exists.',
    };
  }
  if (pgCode === '23503') {
    return {
      code: 'VALIDATION_FAILED',
      message: 'One or more referenced records no longer exist in this company.',
    };
  }
  return null;
}

async function checkBaseUpdatedAtConflict(
  tx: Transaction,
  command: OutboxCommand,
  skipCheck: boolean,
): Promise<void> {
  if (skipCheck || !command.payload || typeof command.payload !== 'object') return;
  const rawBase = (command.payload as { baseUpdatedAt?: unknown }).baseUpdatedAt;
  const baseUpdatedAt = typeof rawBase === 'string' && rawBase.length > 0 ? rawBase : null;
  if (!baseUpdatedAt) return;

  if (command.commandType === 'bill.update' || command.commandType === 'bill.submit') {
    const [row] = await tx.select().from(bills).where(eq(bills.id, command.entityId)).for('update');
    if (!row) return;
    if (row.status !== 'draft') {
      throw new DraftConflictError(
        `This bill was already ${row.status} on the server while this device was offline.`,
        await loadBill(tx, row.id),
      );
    }
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This draft bill was edited on the server while this device was offline.',
        await loadBill(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'voucher.update' || command.commandType === 'voucher.submit') {
    const [row] = await tx
      .select()
      .from(vouchers)
      .where(eq(vouchers.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.status !== 'draft') {
      throw new DraftConflictError(
        `This voucher was already ${row.status} on the server while this device was offline.`,
        await loadVoucher(tx, row.id),
      );
    }
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This draft voucher was edited on the server while this device was offline.',
        await loadVoucher(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'invoice.update' || command.commandType === 'invoice.submit') {
    const [row] = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.status !== 'draft') {
      throw new DraftConflictError(
        `This invoice was already ${row.status} on the server while this device was offline.`,
        await loadInvoice(tx, row.id),
      );
    }
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This draft invoice was edited on the server while this device was offline.',
        await loadInvoice(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'party.update') {
    const [row] = await tx
      .select()
      .from(parties)
      .where(eq(parties.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This party was edited on the server while this device was offline.',
        toParty(row),
      );
    }
    return;
  }

  if (command.commandType === 'expense_category.update') {
    const [row] = await tx
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This expense category was edited on the server while this device was offline.',
        await loadExpenseCategory(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'expense_policy.update') {
    const [row] = await tx
      .select()
      .from(expensePolicyRules)
      .where(eq(expensePolicyRules.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This expense policy rule was edited on the server while this device was offline.',
        await loadExpensePolicy(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'employee_grade.update') {
    const [row] = await tx
      .select()
      .from(employeeGrades)
      .where(eq(employeeGrades.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This TA/DA grade was edited on the server while this device was offline.',
        await loadEmployeeGrade(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'expense.update' || command.commandType === 'expense.submit') {
    const [row] = await tx
      .select()
      .from(officeExpenses)
      .where(eq(officeExpenses.id, command.entityId))
      .for('update');
    if (!row) return;
    if (row.status !== 'draft') {
      throw new DraftConflictError(
        `This office expense was already ${row.status} on the server while this device was offline.`,
        await loadOfficeExpense(tx, row.id),
      );
    }
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This draft office expense was edited on the server while this device was offline.',
        await loadOfficeExpense(tx, row.id),
      );
    }
    return;
  }

  if (command.commandType === 'claim.update' || command.commandType === 'claim.submit') {
    const [row] = await tx
      .select()
      .from(expenseClaims)
      .where(eq(expenseClaims.id, command.entityId))
      .for('update');
    if (!row) return;
    if (!isClaimEditable(row.status)) {
      throw new DraftConflictError(
        `This TA/DA claim was already ${row.status} on the server while this device was offline.`,
        await loadExpenseClaim(tx, row.id),
      );
    }
    if (row.updatedAt.toISOString() !== baseUpdatedAt) {
      throw new DraftConflictError(
        'This TA/DA claim was edited on the server while this device was offline.',
        await loadExpenseClaim(tx, row.id),
      );
    }
  }
}

async function loadCurrentEntitySnapshot(
  tx: Transaction,
  command: OutboxCommand,
): Promise<unknown> {
  if (command.commandType.startsWith('bill.') && command.commandType !== 'bill.create') {
    return loadBill(tx, command.entityId);
  }
  if (command.commandType.startsWith('voucher.') && command.commandType !== 'voucher.create') {
    return loadVoucher(tx, command.entityId);
  }
  if (command.commandType.startsWith('invoice.') && command.commandType !== 'invoice.create') {
    return loadInvoice(tx, command.entityId);
  }
  if (command.commandType.startsWith('expense.') && command.commandType !== 'expense.create') {
    return loadOfficeExpense(tx, command.entityId);
  }
  if (command.commandType.startsWith('claim.') && command.commandType !== 'claim.create') {
    return loadExpenseClaim(tx, command.entityId);
  }
  if (command.commandType === 'expense_category.update') {
    return loadExpenseCategory(tx, command.entityId);
  }
  if (command.commandType === 'expense_policy.update') {
    return loadExpensePolicy(tx, command.entityId);
  }
  if (command.commandType === 'employee_grade.update') {
    return loadEmployeeGrade(tx, command.entityId);
  }
  if (command.commandType === 'party.update') {
    const [row] = await tx.select().from(parties).where(eq(parties.id, command.entityId));
    return row ? toParty(row) : null;
  }
  return null;
}

async function executeOutboxCommand(
  tx: Transaction,
  command: OutboxCommand,
  actor: AuthUser,
  membership: CompanySummary,
  device: { id: string; numberPrefix: string | null },
): Promise<unknown> {
  switch (command.commandType) {
    case 'bill.create':
      return createDraftBillInTx(tx, command.companyId, actor, command.payload, command.entityId);
    case 'bill.update':
      return updateDraftBillInTx(tx, command.companyId, command.entityId, actor, command.payload);
    case 'bill.submit':
      return submitDraftBillInTx(tx, command.companyId, command.entityId, actor);
    case 'voucher.create':
      return createDraftVoucherInTx(
        tx,
        command.companyId,
        actor,
        command.payload,
        command.entityId,
      );
    case 'voucher.update':
      return updateDraftVoucherInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        command.payload,
      );
    case 'voucher.delete':
      await deleteDraftVoucherInTx(tx, command.companyId, command.entityId, actor);
      return { deleted: true, id: command.entityId };
    case 'voucher.post':
      return postVoucherFromDeviceInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        membership,
        device,
        command.payload,
      );
    case 'voucher.submit':
      return submitDraftVoucherInTx(tx, command.companyId, command.entityId, actor);
    case 'invoice.create':
      return createDraftInvoiceInTx(
        tx,
        command.companyId,
        actor,
        command.payload,
        command.entityId,
      );
    case 'invoice.update':
      return updateDraftInvoiceInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        command.payload,
      );
    case 'invoice.submit':
      return submitDraftInvoiceInTx(tx, command.companyId, command.entityId, actor);
    case 'party.create':
      return createPartyInTx(tx, command.companyId, actor, command.payload, command.entityId);
    case 'party.update':
      return updatePartyInTx(tx, command.companyId, command.entityId, actor, command.payload);
    case 'expense_category.create':
      return createExpenseCategoryInTx(
        tx,
        command.companyId,
        actor,
        command.payload,
        command.entityId,
      );
    case 'expense_category.update':
      return updateExpenseCategoryInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        command.payload,
      );
    case 'expense_policy.create':
      return createExpensePolicyInTx(
        tx,
        command.companyId,
        actor,
        command.payload,
        command.entityId,
      );
    case 'expense_policy.update':
      return updateExpensePolicyInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        command.payload,
      );
    case 'employee_grade.create':
      return createEmployeeGradeInTx(
        tx,
        command.companyId,
        actor,
        command.payload,
        command.entityId,
      );
    case 'employee_grade.update':
      return updateEmployeeGradeInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        command.payload,
      );
    case 'expense.create':
      return createDraftExpenseInTx(
        tx,
        command.companyId,
        actor,
        command.payload,
        command.entityId,
      );
    case 'expense.update':
      return updateDraftExpenseInTx(
        tx,
        command.companyId,
        command.entityId,
        actor,
        command.payload,
      );
    case 'expense.submit':
      return submitDraftExpenseInTx(tx, command.companyId, command.entityId, actor);
    case 'claim.create':
      return createDraftClaimInTx(tx, command.companyId, actor, command.payload, command.entityId);
    case 'claim.update':
      return updateDraftClaimInTx(tx, command.companyId, command.entityId, actor, command.payload);
    case 'claim.submit':
      return submitDraftClaimInTx(tx, command.companyId, command.entityId, actor);
    case 'attendance.create':
      return createAttendanceInTx(tx, membership, actor, command.payload, command.entityId);
  }
}

async function verifyApprovedDevice(db: Database, request: FastifyRequest, reply: FastifyReply) {
  const parsedHeaders = syncHeaders.safeParse(request.headers);
  if (!parsedHeaders.success) {
    await reply.code(403).send({
      code: 'FORBIDDEN',
      message: 'Only an approved LedgerWorks desktop installation can sync offline data.',
    } satisfies ApiErrorBody);
    return null;
  }

  const deviceId = parsedHeaders.data[DEVICE_ID_HEADER];
  const tokenHash = hashToken(parsedHeaders.data[DEVICE_TOKEN_HEADER]);

  const [deviceRow] = await db
    .select({ device: devices, requestedByName: requester.displayName })
    .from(devices)
    .leftJoin(requester, eq(requester.id, devices.requestedBy))
    .where(eq(devices.id, deviceId));

  if (!deviceRow) {
    await reply.code(403).send({
      code: 'DEVICE_NOT_APPROVED',
      message: 'An administrator needs to approve this computer before it can work offline.',
    } satisfies ApiErrorBody);
    return null;
  }
  if (!sameHash(deviceRow.device.tokenHash, tokenHash)) {
    await reply.code(403).send({
      code: 'FORBIDDEN',
      message: 'This device ID belongs to another installation.',
    } satisfies ApiErrorBody);
    return null;
  }
  if (deviceRow.device.status === 'deregistered') {
    await reply.code(403).send({
      code: 'DEVICE_DEREGISTERED',
      message:
        'This computer has been de-registered by an administrator. Local offline data must be wiped.',
    } satisfies ApiErrorBody);
    return null;
  }
  if (deviceRow.device.status === 'revoked') {
    await reply.code(403).send({
      code: 'FORBIDDEN',
      message: 'This computer is no longer allowed to work offline. Contact your administrator.',
    } satisfies ApiErrorBody);
    return null;
  }
  if (deviceRow.device.status !== 'approved') {
    await reply.code(403).send({
      code: 'DEVICE_NOT_APPROVED',
      message: 'An administrator needs to approve this computer before it can work offline.',
    } satisfies ApiErrorBody);
    return null;
  }

  const now = new Date();
  await db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, deviceId));
  return { deviceRow, now };
}

export function registerSyncRoutes(app: FastifyInstance, options: SyncRouteOptions) {
  const { db, requireSession, sessionPolicy, files } = options;
  const idleTimeoutMinutes = Math.round(sessionPolicy.idleTimeoutMs / 60_000);

  /**
   * Resumes a server session when an approved desktop installation reconnects after the user
   * authenticated locally against their Argon2id hash while offline.
   */
  app.post('/sync/session', async (request, reply) => {
    const verified = await verifyApprovedDevice(db, request, reply);
    if (!verified) return reply;

    const parsedBody = resumeSessionBody.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose the signed-in offline user to resume.',
      } satisfies ApiErrorBody);
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, parsedBody.data.userId))
      .limit(1);
    if (
      !userRow ||
      userRow.status !== 'active' ||
      userRow.passwordResetRequired ||
      !userRow.passwordHash
    ) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Account is not eligible to resume an offline session.',
      } satisfies ApiErrorBody);
    }

    const authUser = toAuthUser(userRow);
    if (authUser.mfaSetupRequired) {
      return reply.code(403).send({
        code: 'MFA_SETUP_REQUIRED',
        message: 'Your administrator requires two-step verification. Set it up to continue.',
      } satisfies ApiErrorBody);
    }

    const { token, expiresAt } = await createSession(
      db,
      {
        userId: userRow.id,
        client: 'desktop',
        deviceId: verified.deviceRow.device.id,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      },
      sessionPolicy,
      verified.now,
    );
    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
    const session: SessionInfo = {
      user: authUser,
      expiresAt: expiresAt.toISOString(),
      idleTimeoutMinutes,
    };
    return reply.header('cache-control', 'no-store').send(session);
  });

  /**
   * Replays queued offline outbox commands in order through full server validation and records
   * each outcome keyed by `(deviceId, commandId)` so retries are strictly idempotent.
   */
  app.post('/sync/push', { preHandler: requireSession }, async (request, reply) => {
    const verified = await verifyApprovedDevice(db, request, reply);
    if (!verified) return reply;

    const parsedBody = pushBody.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the queued sync commands payload.',
      } satisfies ApiErrorBody);
    }

    const authUser = request.auth!.user;
    const deviceId = verified.deviceRow.device.id;

    if (parsedBody.data.commands.some((command) => command.userId !== authUser.id)) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Outbox commands can only be replayed for the signed-in user.',
      } satisfies ApiErrorBody);
    }

    const groups: OutboxCommand[][] = [];
    for (const command of parsedBody.data.commands) {
      const prevGroup = groups.at(-1);
      const prev = prevGroup?.at(-1);
      if (
        prevGroup &&
        prev &&
        prev.companyId === command.companyId &&
        prev.entityId === command.entityId
      ) {
        prevGroup.push(command);
      } else {
        groups.push([command]);
      }
    }

    const entitiesModifiedInBatch = new Set<string>();
    const results: SyncCommandResult[] = [];

    for (const group of groups) {
      const first = group[0]!;
      const companyId = first.companyId;
      const entityKey = `${companyId}:${first.entityId}`;

      const [companyExists] = await db
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.id, companyId))
        .limit(1);
      if (!companyExists) {
        const appliedAt = new Date().toISOString();
        for (const command of group) {
          results.push({
            commandId: command.commandId,
            companyId: command.companyId,
            commandType: command.commandType,
            entityId: command.entityId,
            status: 'rejected',
            idempotent: false,
            result: null,
            errorCode: 'NOT_FOUND',
            errorMessage: 'Company not found.',
            appliedAt,
          });
        }
        continue;
      }

      const [membership] = await accessibleCompanies(db, authUser, companyId);
      const groupOutcomes = await withCompany(db, companyId, async (tx) => {
        const sortedIds = [...new Set(group.map((cmd) => cmd.commandId))].sort();
        for (const cmdId of sortedIds) {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`sync-cmd:${deviceId}:${cmdId}`}))`,
          );
        }

        const existingByCmdId = new Map<string, SyncCommandRow>();
        for (const cmd of group) {
          const [existing] = await tx
            .select()
            .from(syncCommands)
            .where(
              and(eq(syncCommands.deviceId, deviceId), eq(syncCommands.commandId, cmd.commandId)),
            );
          if (existing) {
            existingByCmdId.set(cmd.commandId, existing);
          }
        }

        const pendingGroup = group.filter((cmd) => !existingByCmdId.has(cmd.commandId));
        if (pendingGroup.length === 0) {
          return group.map((cmd) => toCommandResult(existingByCmdId.get(cmd.commandId)!, true));
        }

        const processedByCmdId = new Map<string, SyncCommandResult>();
        try {
          const appliedOutputs = await tx.transaction(async (subTx) => {
            const outputs: { cmd: OutboxCommand; appliedResult: unknown }[] = [];
            let modifiedInGroup = false;
            for (const cmd of pendingGroup) {
              const { area, action } = syncCommandPermission(cmd.commandType);
              if (!membership || !canExecuteSyncCommand(membership.role, cmd.commandType)) {
                const errorMessage = membership
                  ? forbiddenMessage(membership.role!, area, action)
                  : 'You do not have access to this company.';
                throw new SyncForbiddenError(errorMessage);
              }

              await checkBaseUpdatedAtConflict(
                subTx,
                cmd,
                entitiesModifiedInBatch.has(entityKey) || modifiedInGroup,
              );

              const appliedResult = await executeOutboxCommand(subTx, cmd, authUser, membership, {
                id: deviceId,
                numberPrefix: verified.deviceRow.device.numberPrefix,
              });
              modifiedInGroup = true;
              outputs.push({ cmd, appliedResult });
            }
            return outputs;
          });

          entitiesModifiedInBatch.add(entityKey);
          for (const { cmd, appliedResult } of appliedOutputs) {
            const [applied] = await tx
              .insert(syncCommands)
              .values({
                id: uuidv7(),
                companyId: cmd.companyId,
                deviceId,
                commandId: cmd.commandId,
                userId: authUser.id,
                commandType: cmd.commandType,
                entityId: cmd.entityId,
                status: 'applied',
                payload: cmd.payload,
                resultJson: appliedResult,
                errorCode: null,
                errorMessage: null,
                fieldErrors: null,
              })
              .returning();
            processedByCmdId.set(cmd.commandId, toCommandResult(applied!, false));
          }
        } catch (error) {
          const classified = classifyCommandError(error);
          if (!classified) throw error;

          const canViewAccounting = Boolean(
            membership && can(membership.role, 'accounting', 'view'),
          );
          const serverSnapshot = canViewAccounting
            ? classified.snapshot !== undefined
              ? classified.snapshot
              : await loadCurrentEntitySnapshot(tx, pendingGroup.at(-1)!)
            : null;

          for (const cmd of pendingGroup) {
            const [rejected] = await tx
              .insert(syncCommands)
              .values({
                id: uuidv7(),
                companyId: cmd.companyId,
                deviceId,
                commandId: cmd.commandId,
                userId: authUser.id,
                commandType: cmd.commandType,
                entityId: cmd.entityId,
                status: 'rejected',
                payload: cmd.payload,
                resultJson: serverSnapshot,
                errorCode: classified.code,
                errorMessage: classified.message,
                fieldErrors: classified.fieldErrors ?? null,
              })
              .returning();
            processedByCmdId.set(cmd.commandId, toCommandResult(rejected!, false));
          }
        }

        return group.map((cmd) => {
          const existing = existingByCmdId.get(cmd.commandId);
          if (existing) return toCommandResult(existing, true);
          return processedByCmdId.get(cmd.commandId)!;
        });
      });

      results.push(...groupOutcomes);
    }

    const response: SyncPushResponse = { results };
    return reply.header('cache-control', 'no-store').send(response);
  });

  /**
   * Uploads a locally queued attachment idempotently by client-assigned `attachmentId` after
   * parent outbox commands have been replayed.
   */
  app.post(
    '/sync/attachments',
    { preHandler: requireSession, bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      if (!files) {
        return reply.code(503).send({
          code: 'OFFLINE_UNAVAILABLE',
          message: 'Attachment storage is not available.',
        } satisfies ApiErrorBody);
      }

      const verified = await verifyApprovedDevice(db, request, reply);
      if (!verified) return reply;

      const parsedBody = syncAttachmentBody.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the queued attachment upload payload.',
        } satisfies ApiErrorBody);
      }

      const authUser = request.auth!.user;
      const { attachmentId, companyId, userId, entityType, entityId } = parsedBody.data;
      if (userId !== authUser.id) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'Queued attachments can only be uploaded for the signed-in user.',
        } satisfies ApiErrorBody);
      }

      const [companyExists] = await db
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.id, companyId))
        .limit(1);
      if (!companyExists) {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Company not found.',
        } satisfies ApiErrorBody);
      }

      const [membership] = await accessibleCompanies(db, authUser, companyId);
      if (!membership) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'You do not have access to this company.',
        } satisfies ApiErrorBody);
      }

      if (entityType === 'party') {
        if (!can(membership.role, 'accounting', 'view')) {
          return reply.code(403).send({
            code: 'FORBIDDEN',
            message: forbiddenMessage(membership.role!, 'accounting', 'view'),
          } satisfies ApiErrorBody);
        }
        if (!can(membership.role, 'documents', 'create')) {
          return reply.code(403).send({
            code: 'FORBIDDEN',
            message: forbiddenMessage(membership.role!, 'documents', 'create'),
          } satisfies ApiErrorBody);
        }
      } else if (!can(membership.role, 'accounting', 'create')) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: forbiddenMessage(membership.role!, 'accounting', 'create'),
        } satisfies ApiErrorBody);
      }

      const upload = decodeUpload(
        parsedBody.data,
        reply,
        entityType === 'party' ? undefined : 'invoice',
      );
      if (!upload) return reply;

      try {
        const outcome = await withCompany(db, companyId, async (tx) => {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`sync-att:${companyId}:${attachmentId}`}))`,
          );

          const [existingRow] = await tx
            .select()
            .from(attachments)
            .where(eq(attachments.id, attachmentId));
          if (existingRow) {
            if (existingRow.entityType !== entityType || existingRow.entityId !== entityId) {
              return { kind: 'conflict' as const };
            }
            const [existingDoc] = await listAttachments(tx, entityType, entityId, attachmentId);
            if (existingDoc) {
              return { kind: 'idempotent' as const, document: existingDoc };
            }
          }

          const parentExists =
            entityType === 'bill'
              ? (await tx.select({ id: bills.id }).from(bills).where(eq(bills.id, entityId)))
                  .length > 0
              : entityType === 'invoice'
                ? (
                    await tx
                      .select({ id: invoices.id })
                      .from(invoices)
                      .where(eq(invoices.id, entityId))
                  ).length > 0
                : entityType === 'expense'
                  ? (
                      await tx
                        .select({ id: officeExpenses.id })
                        .from(officeExpenses)
                        .where(eq(officeExpenses.id, entityId))
                    ).length > 0
                  : entityType === 'claim'
                    ? (
                        await tx
                          .select({ id: expenseClaims.id })
                          .from(expenseClaims)
                          .where(eq(expenseClaims.id, entityId))
                      ).length > 0
                    : entityType === 'petty_cash'
                      ? (
                          await tx
                            .select({ id: pettyCashEntries.id })
                            .from(pettyCashEntries)
                            .where(eq(pettyCashEntries.id, entityId))
                        ).length > 0
                      : (
                          await tx
                            .select({ id: parties.id })
                            .from(parties)
                            .where(eq(parties.id, entityId))
                        ).length > 0;
          if (!parentExists) {
            return { kind: 'not-found' as const };
          }

          const stored = await storeAttachment(
            tx,
            files,
            { id: attachmentId, companyId, entityType, entityId, actor: authUser },
            upload,
          );
          if (entityType === 'claim') {
            await tx
              .update(expenseClaims)
              .set({ updatedAt: new Date() })
              .where(eq(expenseClaims.id, entityId));
          }
          await recordAudit(tx, {
            companyId,
            entityType,
            entityId,
            action: 'upload',
            actor: authUser,
            summary:
              entityType === 'party'
                ? `${documentCategoryLabel(upload.category)} document added`
                : `Attached ${upload.fileName}`,
          });
          return { kind: 'uploaded' as const, document: stored };
        });

        if (outcome.kind === 'conflict') {
          return reply.code(409).send({
            code: 'CONFLICT',
            message: 'Attachment identifier already belongs to another record.',
          } satisfies ApiErrorBody);
        }
        if (outcome.kind === 'not-found') {
          const label =
            entityType === 'bill'
              ? 'Bill'
              : entityType === 'invoice'
                ? 'Invoice'
                : entityType === 'expense'
                  ? 'Office expense'
                  : entityType === 'claim'
                    ? 'TA/DA claim'
                    : entityType === 'petty_cash'
                      ? 'Petty cash voucher'
                      : 'Party';
          return reply.code(404).send({
            code: 'NOT_FOUND',
            message: `${label} not found.`,
          } satisfies ApiErrorBody);
        }

        const body: SyncAttachmentUploadResponse = {
          status: 'uploaded',
          idempotent: outcome.kind === 'idempotent',
          document: outcome.document,
        };
        return reply
          .code(outcome.kind === 'idempotent' ? 200 : 201)
          .header('cache-control', 'no-store')
          .send(body);
      } catch (error) {
        const pgCode = (error as { cause?: { code?: string } }).cause?.code;
        if (pgCode === '23505') {
          return reply.code(409).send({
            code: 'CONFLICT',
            message: 'Attachment identifier already belongs to another record.',
          } satisfies ApiErrorBody);
        }
        throw error;
      }
    },
  );

  /**
   * Browser sessions execute mutations directly against the server, so their sync issues inbox is empty.
   * Desktop installations intercept `/sync/issues` locally in the Electron main process.
   */
  app.get('/sync/issues', { preHandler: requireSession }, async (_request, reply) => {
    return reply.header('cache-control', 'no-store').send([]);
  });

  /**
   * Downloads the signed-in user's permitted companies and Argon2id password hash to an
   * approved Electron desktop installation so it can authenticate and work offline.
   */
  app.get('/sync/bootstrap', { preHandler: requireSession }, async (request, reply) => {
    const verified = await verifyApprovedDevice(db, request, reply);
    if (!verified) return reply;
    const { deviceRow, now } = verified;

    const authUser = request.auth!.user;
    const [userRow] = await db.select().from(users).where(eq(users.id, authUser.id));
    if (!userRow || userRow.status !== 'active' || !userRow.passwordHash) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Account is not eligible for offline sign-in.',
      } satisfies ApiErrorBody);
    }

    const [serverSeq, offlineLimits, alertPreferences, permitted] = await Promise.all([
      currentSyncSeq(db),
      loadOfflineTimeLimits(db),
      loadUserAlertPreferences(db, authUser.id),
      accessibleCompanies(db, authUser),
    ]);
    // Bound concurrency below the pg.Pool size so owners with many companies never hit connection timeouts.
    const companyPayloads = await mapWithConcurrency(permitted, 4, (summary) =>
      loadCompanySyncData(db, summary, authUser.id),
    );

    const deviceInfo: DeviceInfo = {
      id: deviceRow.device.id,
      name: deviceRow.device.name,
      platform: deviceRow.device.platform,
      status: deviceRow.device.status,
      numberPrefix: deviceRow.device.numberPrefix,
      requestedByName: deviceRow.requestedByName,
      requestedAt: deviceRow.device.requestedAt.toISOString(),
      approvedAt: deviceRow.device.approvedAt?.toISOString() ?? null,
      deregisteredAt: deviceRow.device.deregisteredAt?.toISOString() ?? null,
      wipedAt: deviceRow.device.wipedAt?.toISOString() ?? null,
      lastSeenAt: now.toISOString(),
    };

    const response: SyncBootstrapResponse = {
      syncedAt: now.toISOString(),
      serverSeq,
      user: {
        id: authUser.id,
        email: authUser.email,
        displayName: authUser.displayName,
        isOwner: authUser.isOwner,
        mfaEnabled: authUser.mfaEnabled,
        mfaSetupRequired: authUser.mfaSetupRequired,
        passwordHash: userRow.passwordHash,
      },
      device: deviceInfo,
      offlineLimits,
      alertPreferences,
      companies: companyPayloads,
    };

    return reply.header('cache-control', 'no-store').send(response);
  });

  /**
   * Pulls incremental changes since `since` for the signed-in user's permitted companies and
   * assigned projects only. Any previously cached company the user is no longer permitted to open
   * is returned in `removedCompanyIds`, and newly granted companies are returned in `addedCompanies`.
   */
  app.get('/sync/changes', { preHandler: requireSession }, async (request, reply) => {
    const verified = await verifyApprovedDevice(db, request, reply);
    if (!verified) return reply;
    const { deviceRow, now } = verified;

    const parsedQuery = changesQuery.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Provide a valid non-negative sync sequence.',
      } satisfies ApiErrorBody);
    }

    const rawKnown = parsedQuery.data.knownCompanies
      ? parsedQuery.data.knownCompanies
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    if (rawKnown.some((id) => !uuidSchema.safeParse(id).success)) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Known company identifiers must be valid UUIDs.',
      } satisfies ApiErrorBody);
    }
    const knownCompanyIds = [...new Set(rawKnown)];

    const authUser = request.auth!.user;
    const [userRow] = await db.select().from(users).where(eq(users.id, authUser.id));
    if (!userRow || userRow.status !== 'active' || !userRow.passwordHash) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Account is not eligible for offline sign-in.',
      } satisfies ApiErrorBody);
    }

    const [targetSeq, offlineLimits, alertPreferences, permitted] = await Promise.all([
      currentSyncSeq(db),
      loadOfflineTimeLimits(db),
      loadUserAlertPreferences(db, authUser.id),
      accessibleCompanies(db, authUser),
    ]);
    const { since } = parsedQuery.data;
    const permittedById = new Map(permitted.map((summary) => [summary.id, summary]));
    const knownSet = new Set(knownCompanyIds);

    const removedCompanyIds = knownCompanyIds.filter((id) => !permittedById.has(id));
    const addedCompanies: SyncCompanyData[] = [];
    const companyUpdates: SyncCompanyMembershipUpdate[] = [];
    const changes: SyncEntityChange[] = [];

    if (since > targetSeq) {
      // Server sequence reset (e.g. fresh environment): re-hydrate all permitted companies cleanly.
      const snapshots = await mapWithConcurrency(permitted, 4, (summary) =>
        loadCompanySyncData(db, summary, authUser.id),
      );
      addedCompanies.push(...snapshots);
    } else {
      for (const summary of permitted) {
        if (!knownSet.has(summary.id)) {
          addedCompanies.push(await loadCompanySyncData(db, summary, authUser.id));
          continue;
        }

        const delta = await collectCompanyIncrementalChanges(
          db,
          summary,
          authUser.id,
          since,
          targetSeq,
        );
        if (delta.kind === 'full-refresh') {
          addedCompanies.push(await loadCompanySyncData(db, summary, authUser.id));
        } else {
          companyUpdates.push(delta.companyUpdate);
          changes.push(...delta.changes);
        }
      }
    }

    const deviceInfo: DeviceInfo = {
      id: deviceRow.device.id,
      name: deviceRow.device.name,
      platform: deviceRow.device.platform,
      status: deviceRow.device.status,
      numberPrefix: deviceRow.device.numberPrefix,
      requestedByName: deviceRow.requestedByName,
      requestedAt: deviceRow.device.requestedAt.toISOString(),
      approvedAt: deviceRow.device.approvedAt?.toISOString() ?? null,
      deregisteredAt: deviceRow.device.deregisteredAt?.toISOString() ?? null,
      wipedAt: deviceRow.device.wipedAt?.toISOString() ?? null,
      lastSeenAt: now.toISOString(),
    };

    const response: SyncChangesResponse = {
      syncedAt: now.toISOString(),
      serverSeq: targetSeq,
      user: {
        id: authUser.id,
        email: authUser.email,
        displayName: authUser.displayName,
        isOwner: authUser.isOwner,
        mfaEnabled: authUser.mfaEnabled,
        mfaSetupRequired: authUser.mfaSetupRequired,
        passwordHash: userRow.passwordHash,
      },
      device: deviceInfo,
      offlineLimits,
      alertPreferences,
      addedCompanies,
      removedCompanyIds,
      companyUpdates,
      changes,
    };

    return reply.header('cache-control', 'no-store').send(response);
  });
}
