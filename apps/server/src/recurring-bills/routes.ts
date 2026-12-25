import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { bills, ledgers, parties, projects, recurringBills, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  BILL_STATUS_LABELS,
  billingPeriodLabel,
  diffRecords,
  dueDateFor,
  dueOccurrences,
  formatPaise,
  inactivePartyMessage,
  nextOccurrence,
  partyLabel,
  recurringBillDraft,
  recurringBillTotals,
  recurringCategoryLabel,
  recurringFrequencyLabel,
  recurringReminder,
  RECURRING_ACTION_LABELS,
  todayInIndia,
  validateRecurringBill,
  validateRunDate,
  type BillStatus,
  type GeneratedRecurringBill,
  type IsoDate,
  type PermissionAction,
  type RecurringBill,
  type RecurringBillInput,
  type RecurringBillDetail,
  type RecurringBillReminder,
  type RecurringRunResult,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { insertDraftBill } from '../bills/routes';
import { findClosedCostBlockInTx } from '../projects/routes';

export interface RecurringBillRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const templateBody = z.object({
  name: z.string().max(500).default(''),
  category: z.string().max(30).default(''),
  partyId: z.string().max(100).default(''),
  ledgerId: z.string().max(100).default(''),
  projectId: z.string().max(100).nullable().default(null),
  description: z.string().max(1000).default(''),
  amountPaise: z.number().default(Number.NaN),
  taxRate: z.number().default(Number.NaN),
  frequency: z.string().max(30).default(''),
  startDate: z.string().max(30).default(''),
  endDate: z.string().max(30).nullable().default(null),
  action: z.string().max(30).default(''),
  reminderDays: z.number().default(0),
  active: z.boolean().default(true),
});
const templateParams = z.object({ recurringBillId: z.uuid() });
const runBody = z.object({ asOf: z.string().max(30).default('') });
const remindersQuery = z.object({ asOf: z.string().max(30).optional() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Recurring bill not found.' };
const BILLABLE_TYPES = new Set(['supplier', 'subcontractor', 'labour_contractor', 'other']);

const FIELDS = {
  name: 'Name',
  category: 'Category',
  amount: 'Amount',
  frequency: 'Frequency',
  startDate: 'First bill date',
  endDate: 'End date',
  action: 'On each bill date',
  reminderDays: 'Reminder days',
  active: 'Active',
} as const;

class RecurringError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const invalid = (errors: Record<string, string>) =>
  new RecurringError(400, {
    code: 'VALIDATION_FAILED',
    message:
      Object.values(errors).length === 1
        ? Object.values(errors)[0]!
        : 'Check the highlighted fields.',
    fieldErrors: errors,
  });

function parseTemplate(body: unknown): RecurringBillInput {
  const parsed = templateBody.safeParse(body);
  const data = parsed.success ? parsed.data : templateBody.parse({});
  return {
    ...data,
    name: data.name.trim(),
    description: data.description.trim(),
    category: data.category as RecurringBillInput['category'],
    frequency: data.frequency as RecurringBillInput['frequency'],
    action: data.action as RecurringBillInput['action'],
    projectId: data.projectId || null,
    endDate: data.endDate || null,
  };
}

/** Foreign keys ignore row-level security, so references are checked against this company. */
async function checkReferences(
  tx: Transaction,
  input: RecurringBillInput,
  allowExistingInactiveProjectId?: string | null,
) {
  const uuid = z.uuid();
  const ids = [input.partyId, input.ledgerId, input.projectId].filter(Boolean) as string[];
  if (ids.some((id) => !uuid.safeParse(id).success)) {
    throw invalid({ partyId: 'Choose the supplier, ledger and project from this company.' });
  }
  const [party] = await tx.select().from(parties).where(eq(parties.id, input.partyId));
  if (!party) throw invalid({ partyId: 'Choose the supplier.' });
  if (!party.active) throw invalid({ partyId: inactivePartyMessage(party) });
  if (!BILLABLE_TYPES.has(party.type)) {
    throw invalid({ partyId: 'Bills are entered for suppliers, subcontractors and contractors.' });
  }
  const [ledger] = await tx.select().from(ledgers).where(eq(ledgers.id, input.ledgerId));
  if (!ledger || (ledger.nature !== 'expense' && ledger.nature !== 'asset')) {
    throw invalid({ ledgerId: 'Choose an expense or asset ledger.' });
  }
  if (input.projectId) {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.projectId));
    if (!project) throw invalid({ projectId: 'Choose a project from this company.' });
    if (input.active || input.projectId !== allowExistingInactiveProjectId) {
      const block = await findClosedCostBlockInTx(tx, { projectIds: [input.projectId] });
      if (block) {
        throw new RecurringError(409, {
          code: block.code,
          message: block.message,
          fieldErrors: { projectId: block.message },
        });
      }
    }
  }
}

const generatedCount =
  sql<number>`(select count(*) from bills b where b.recurring_bill_id = "recurring_bills"."id")`.mapWith(
    Number,
  );

const columns = {
  template: recurringBills,
  partyCode: parties.code,
  partyName: parties.name,
  ledgerName: ledgers.name,
  generatedCount,
};

type Row = {
  template: typeof recurringBills.$inferSelect;
  partyCode: string;
  partyName: string;
  ledgerName: string;
  generatedCount: number;
};

const toTemplate = ({
  template,
  partyCode,
  partyName,
  ledgerName,
  generatedCount,
}: Row): RecurringBill => ({
  id: template.id,
  name: template.name,
  category: template.category,
  partyId: template.partyId,
  partyName: partyLabel({ code: partyCode, name: partyName }),
  ledgerId: template.ledgerId,
  ledgerName,
  projectId: template.projectId,
  description: template.description,
  amountPaise: template.amountPaise,
  taxRate: template.taxRate,
  ...recurringBillTotals(template.amountPaise, template.taxRate),
  frequency: template.frequency,
  startDate: template.startDate,
  endDate: template.endDate,
  action: template.action,
  reminderDays: template.reminderDays,
  active: template.active,
  nextIndex: template.nextIndex,
  nextDate: nextOccurrence(template),
  generatedCount,
  createdAt: template.createdAt.toISOString(),
});

const selectTemplates = (tx: Transaction) =>
  tx
    .select(columns)
    .from(recurringBills)
    .innerJoin(parties, eq(parties.id, recurringBills.partyId))
    .innerJoin(ledgers, eq(ledgers.id, recurringBills.ledgerId));

export async function loadTemplate(tx: Transaction, id: string) {
  const [row] = await selectTemplates(tx).where(eq(recurringBills.id, id));
  return row ? toTemplate(row) : null;
}

const auditView = (template: RecurringBillInput) => ({
  name: template.name,
  category: recurringCategoryLabel(template.category),
  amount: `${formatPaise(template.amountPaise)} + ${template.taxRate}% GST`,
  frequency: recurringFrequencyLabel(template.frequency),
  startDate: template.startDate,
  endDate: template.endDate,
  action: RECURRING_ACTION_LABELS[template.action],
  reminderDays: template.reminderDays,
  active: template.active ? 'Yes' : 'No',
});

/**
 * Creates the draft bill for one occurrence of a template, records it in both histories, and
 * returns it. The unique (template, occurrence) index keeps a bill from being generated twice.
 */
async function generateBill(
  tx: Transaction,
  companyId: string,
  template: RecurringBill,
  occurrence: { index: number; date: IsoDate },
  actor: AuthUser,
): Promise<GeneratedRecurringBill> {
  const [party] = await tx
    .select({ paymentTermsDays: parties.paymentTermsDays })
    .from(parties)
    .where(eq(parties.id, template.partyId));
  const input = recurringBillDraft(
    template,
    occurrence.date,
    dueDateFor(occurrence.date, party?.paymentTermsDays ?? null),
  );
  const billId = await insertDraftBill(tx, companyId, input, actor.id, {
    recurringBillId: template.id,
    recurringIndex: occurrence.index,
  });
  const period = billingPeriodLabel(occurrence.date);
  await recordAudit(tx, {
    companyId,
    entityType: 'bill',
    entityId: billId,
    action: 'generate',
    actor,
    summary: `Draft generated from recurring bill "${template.name}" for ${period}`,
  });
  await recordAudit(tx, {
    companyId,
    entityType: 'recurring_bill',
    entityId: template.id,
    action: 'generate',
    actor,
    summary: `Draft bill ${input.supplierInvoiceNumber} generated for ${period}`,
  });
  return {
    billId,
    recurringBillId: template.id,
    name: template.name,
    supplierInvoiceNumber: input.supplierInvoiceNumber,
    invoiceDate: occurrence.date,
    totalPaise: template.totalPaise,
  };
}

/**
 * Generates the draft bills that have fallen due by `asOf` for every active template set to
 * create drafts, oldest first, and moves each template on to its next bill date.
 */
export async function runRecurringBills(
  tx: Transaction,
  companyId: string,
  asOf: IsoDate,
  actor: AuthUser,
): Promise<GeneratedRecurringBill[]> {
  const rows = await selectTemplates(tx)
    .where(and(eq(recurringBills.active, true), eq(recurringBills.action, 'draft')))
    .orderBy(asc(recurringBills.createdAt))
    .for('update', { of: recurringBills });
  const created: GeneratedRecurringBill[] = [];
  for (const row of rows) {
    const template = toTemplate(row);
    if (template.projectId) {
      const block = await findClosedCostBlockInTx(tx, { projectIds: [template.projectId] });
      if (block) continue;
    }
    const due = dueOccurrences(template, asOf);
    if (due.length === 0) continue;
    for (const occurrence of due) {
      created.push(await generateBill(tx, companyId, template, occurrence, actor));
    }
    await tx
      .update(recurringBills)
      .set({ nextIndex: due.at(-1)!.index + 1, updatedAt: new Date() })
      .where(eq(recurringBills.id, template.id));
  }
  return created;
}

export function registerRecurringBillRoutes(
  app: FastifyInstance,
  options: RecurringBillRouteOptions,
) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/recurring-bills';

  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof RecurringError) return reply.code(error.status).send(error.body);
    throw error;
  };

  function validated(body: unknown) {
    const input = parseTemplate(body);
    const errors = validateRecurringBill(input);
    if (Object.keys(errors).length > 0) throw invalid(errors);
    return input;
  }

  const lockTemplate = async (tx: Transaction, id: string) => {
    const [current] = await tx
      .select()
      .from(recurringBills)
      .where(eq(recurringBills.id, id))
      .for('update');
    if (!current) throw new RecurringError(404, NOT_FOUND);
    return current;
  };

  app.get(base, allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) =>
      (await selectTemplates(tx).orderBy(asc(recurringBills.name))).map(toTemplate),
    ),
  );

  /** Due and upcoming recurring bills as of a date (today in India by default). */
  app.get(`${base}/reminders`, allowed('view'), async (request, reply) => {
    const query = remindersQuery.safeParse(request.query);
    const today = todayInIndia();
    const asOf = query.success && query.data.asOf ? query.data.asOf : today;
    const problem = validateRunDate(asOf, today);
    if (problem) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: problem,
        fieldErrors: { asOf: problem },
      } satisfies ApiErrorBody);
    }
    return withCompany(db, request.company!.id, async (tx) =>
      (await selectTemplates(tx).orderBy(asc(recurringBills.name)))
        .map((row) => recurringReminder(toTemplate(row), asOf))
        .filter((reminder): reminder is RecurringBillReminder => reminder !== null)
        .sort((a, b) => a.date.localeCompare(b.date)),
    );
  });

  /**
   * Generates the draft bills due by `asOf`. The apps call this with the user's today when bills
   * are opened, so drafts appear on schedule; `asOf` may run ahead to prepare upcoming bills.
   */
  app.post(`${base}/run`, allowed('create'), async (request, reply) => {
    const parsed = runBody.safeParse(request.body);
    const asOf = parsed.success ? parsed.data.asOf : '';
    const problem = validateRunDate(asOf, todayInIndia());
    if (problem) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: problem,
        fieldErrors: { asOf: problem },
      } satisfies ApiErrorBody);
    }
    const created = await withCompany(db, request.company!.id, (tx) =>
      runRecurringBills(tx, request.company!.id, asOf, request.auth!.user),
    );
    return { asOf, created } satisfies RecurringRunResult;
  });

  app.post(base, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    try {
      const input = validated(request.body);
      const template = await withCompany(db, companyId, async (tx) => {
        await checkReferences(tx, input);
        const id = uuidv7();
        await tx.insert(recurringBills).values({
          id,
          companyId,
          ...input,
          createdBy: request.auth!.user.id,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'recurring_bill',
          entityId: id,
          action: 'create',
          actor: request.auth!.user,
          changes: diffRecords(null, auditView(input), FIELDS),
        });
        return (await loadTemplate(tx, id))!;
      });
      return reply.code(201).send(template);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(`${base}/:recurringBillId`, allowed('view'), async (request, reply) => {
    const params = templateParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const result = await withCompany(db, request.company!.id, async (tx) => {
      const template = await loadTemplate(tx, params.data.recurringBillId);
      if (!template) return null;
      const generated = await tx
        .select({
          id: bills.id,
          supplierInvoiceNumber: bills.supplierInvoiceNumber,
          invoiceDate: bills.invoiceDate,
          totalPaise: bills.totalPaise,
          status: bills.status,
        })
        .from(bills)
        .where(and(eq(bills.recurringBillId, template.id), isNotNull(bills.recurringIndex)))
        .orderBy(desc(bills.invoiceDate));
      const detail: RecurringBillDetail = {
        template,
        bills: generated.map((bill) => ({
          ...bill,
          statusLabel: BILL_STATUS_LABELS[bill.status as BillStatus],
        })),
        history: await listAudit(tx, 'recurring_bill', template.id),
      };
      return detail;
    });
    return result ?? reply.code(404).send(NOT_FOUND);
  });

  app.put(`${base}/:recurringBillId`, allowed('edit'), async (request, reply) => {
    const params = templateParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      const input = validated(request.body);
      return await withCompany(db, companyId, async (tx) => {
        const current = await lockTemplate(tx, params.data.recurringBillId);
        await checkReferences(tx, input, current.projectId);
        const scheduleChanged =
          current.startDate !== input.startDate || current.frequency !== input.frequency;
        if (scheduleChanged && current.nextIndex > 0) {
          throw invalid({
            startDate:
              'Bills have already been generated on this schedule. End this recurring bill and create a new one to change its dates or frequency.',
          });
        }
        await tx
          .update(recurringBills)
          .set({ ...input, updatedAt: new Date() })
          .where(eq(recurringBills.id, current.id));
        await recordAudit(tx, {
          companyId,
          entityType: 'recurring_bill',
          entityId: current.id,
          action: 'edit',
          actor: request.auth!.user,
          changes: diffRecords(auditView(current), auditView(input), FIELDS),
        });
        return (await loadTemplate(tx, current.id))!;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Creates the draft bill for the next due occurrence, typically from a reminder. */
  app.post(`${base}/:recurringBillId/bills`, allowed('create'), async (request, reply) => {
    const params = templateParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      const generated = await withCompany(db, companyId, async (tx) => {
        const current = await lockTemplate(tx, params.data.recurringBillId);
        const template = (await loadTemplate(tx, current.id))!;
        if (!template.active || !template.nextDate) {
          throw new RecurringError(409, {
            code: 'CONFLICT',
            message: template.active
              ? 'This recurring bill has ended.'
              : 'This recurring bill is paused.',
          });
        }
        if (template.projectId) {
          const block = await findClosedCostBlockInTx(tx, { projectIds: [template.projectId] });
          if (block) {
            throw new RecurringError(409, { code: block.code, message: block.message });
          }
        }
        const bill = await generateBill(
          tx,
          companyId,
          template,
          { index: template.nextIndex, date: template.nextDate },
          request.auth!.user,
        );
        await tx
          .update(recurringBills)
          .set({ nextIndex: template.nextIndex + 1, updatedAt: new Date() })
          .where(eq(recurringBills.id, template.id));
        return bill;
      });
      return reply.code(201).send(generated);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Skips the next occurrence without a bill, e.g. when the supplier waived a month. */
  app.delete(`${base}/:recurringBillId`, allowed('edit'), async (request, reply) => {
    const params = templateParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, async (tx) => {
        const current = await lockTemplate(tx, params.data.recurringBillId);
        await recordAudit(tx, {
          companyId,
          entityType: 'recurring_bill',
          entityId: current.id,
          action: 'delete',
          actor,
          summary: `Deleted recurring bill template ${current.name}`,
        });
        await tx.delete(recurringBills).where(eq(recurringBills.id, current.id));
        return { deleted: true as const, id: current.id };
      });
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post(`${base}/:recurringBillId/skip`, allowed('edit'), async (request, reply) => {
    const params = templateParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    try {
      return await withCompany(db, companyId, async (tx) => {
        const current = await lockTemplate(tx, params.data.recurringBillId);
        const date = nextOccurrence(current);
        if (!date) {
          throw new RecurringError(409, {
            code: 'CONFLICT',
            message: 'This recurring bill has ended.',
          });
        }
        await tx
          .update(recurringBills)
          .set({ nextIndex: current.nextIndex + 1, updatedAt: new Date() })
          .where(eq(recurringBills.id, current.id));
        await recordAudit(tx, {
          companyId,
          entityType: 'recurring_bill',
          entityId: current.id,
          action: 'skip',
          actor: request.auth!.user,
          summary: `Skipped the bill for ${billingPeriodLabel(date)}`,
        });
        return (await loadTemplate(tx, current.id))!;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });
}
