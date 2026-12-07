import { deflateSync, inflateSync } from 'node:zlib';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { and, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import {
  clientBills,
  companies,
  customerReceipts,
  parties,
  projects,
  uuidv7,
  editRequests,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  buildClientStatement,
  clientBillToDocumentPdf,
  documentTemplateToPdfTemplate,
  EQUIPMENT_DURATION_UNITS,
  formatHoursCenti,
  formatPaise,
  formatQuantity,
  isEquipmentRateBasis,
  partyLabel,
  paymentModeLabel,
  validateClientBillRequest,
  type ClientBill,
  type ClientBillRequest,
  type ClientReceiptItem,
  type ClientStatement,
  type ClientWorkItem,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { toCompany } from '../companies/routes';
import { loadDocumentTemplateInTx, loadPrimaryBankDetailsInTx } from '../documents/templates';
import { loadProjectDetailsInTx } from '../projects/routes';

export interface ClientBillRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

class ClientBillError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Client bill not found.' };

function parseRequest(body: unknown): ClientBillRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const override = b.cpPaiseOverride;
  return {
    partyId: String(b.partyId ?? ''),
    projectId: typeof b.projectId === 'string' && b.projectId ? b.projectId : null,
    from: String(b.from ?? ''),
    to: String(b.to ?? ''),
    detail:
      b.detail === 'item'
        ? 'item'
        : b.detail === 'day' || b.detail === undefined
          ? 'day'
          : ('' as 'day'),
    cpRateBp: b.cpRateBp === undefined ? 1000 : Number(b.cpRateBp),
    cpPaiseOverride:
      override === null || override === undefined || override === '' ? null : Number(override),
  };
}

const invalid = (fieldErrors: Record<string, string>) =>
  new ClientBillError(400, {
    code: 'VALIDATION_FAILED',
    message: Object.values(fieldErrors)[0] ?? 'Check the highlighted fields.',
    fieldErrors,
  });

/** Works out the statement for a request (nothing is saved). */
async function computeInTx(tx: Transaction, request: ClientBillRequest) {
  const errors = validateClientBillRequest(request);
  if (Object.keys(errors).length > 0) throw invalid(errors);
  const [party] = UUID_RE.test(request.partyId)
    ? await tx.select().from(parties).where(eq(parties.id, request.partyId))
    : [];
  if (!party || party.type !== 'customer') throw invalid({ partyId: 'Choose a client.' });

  let projectIds: string[];
  let projectLabel: string | null = null;
  if (request.projectId) {
    const [project] = UUID_RE.test(request.projectId)
      ? await tx.select().from(projects).where(eq(projects.id, request.projectId))
      : [];
    if (!project) throw invalid({ projectId: 'Choose a project.' });
    if (project.clientId !== party.id)
      throw invalid({ projectId: 'This project belongs to another client.' });
    projectIds = [project.id];
    projectLabel = `${project.code} · ${project.name}`;
  } else {
    projectIds = (
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.clientId, party.id))
    ).map((p) => p.id);
  }

  const details = await loadProjectDetailsInTx(tx, projectIds);
  const work: ClientWorkItem[] = [];
  for (const p of details) {
    for (const a of p.attendance ?? []) {
      const ot = a.otWorkers
        ? ` + OT ${a.otWorkers} × ${formatHoursCenti(a.otHoursCenti ?? 0)} hrs @ ${formatPaise(a.otRatePaise ?? 0)}/hr`
        : '';
      work.push({
        date: a.workDate,
        projectCode: p.code,
        siteCode: a.siteCode,
        kind: 'labour',
        description: `${a.contractorName} · ${a.activity} · ${a.workers} @ ${formatPaise(a.ratePaise ?? 0)}${ot}`,
        amountPaise: a.amountPaise ?? 0,
      });
    }
    for (const m of p.materialMovements ?? []) {
      if (m.kind !== 'receipt') continue;
      work.push({
        date: m.movementDate,
        projectCode: p.code,
        siteCode: m.siteCode,
        kind: 'material',
        description: `${m.materialName} · ${formatQuantity(m.quantityMilli)} ${m.unit} @ ${formatPaise(m.ratePaise)}`,
        amountPaise: m.valuePaise,
      });
    }
    for (const h of p.equipmentHires ?? []) {
      const basis = isEquipmentRateBasis(h.rateBasis) ? h.rateBasis : 'day';
      work.push({
        date: h.startDate,
        projectCode: p.code,
        siteCode: h.siteCode,
        kind: 'equipment',
        description: `${h.equipment} · ${formatQuantity(h.durationMilli)} ${EQUIPMENT_DURATION_UNITS[basis]} @ ${formatPaise(h.ratePaise)}`,
        amountPaise: h.amountPaise,
      });
    }
  }

  const receiptRows = await tx
    .select({ receipt: customerReceipts, projectCode: projects.code })
    .from(customerReceipts)
    .leftJoin(projects, eq(projects.id, customerReceipts.projectId))
    .where(
      and(
        sql`not exists (select 1 from ${vouchers} reversal where reversal.reversal_of_id = ${customerReceipts.voucherId})`,
        eq(customerReceipts.partyId, party.id),
        lte(customerReceipts.receiptDate, request.to),
        request.projectId ? eq(customerReceipts.projectId, request.projectId) : undefined,
      ),
    );
  const receipts: ClientReceiptItem[] = receiptRows.map(({ receipt, projectCode }) => ({
    date: receipt.receiptDate,
    projectCode,
    description: `${paymentModeLabel(receipt.mode)}${receipt.reference ? ` ${receipt.reference}` : ''}`,
    amountPaise: receipt.amountPaise,
  }));

  const scope = request.projectId
    ? eq(clientBills.projectId, request.projectId)
    : eq(clientBills.partyId, party.id);
  const [prior] = await tx
    .select({ cp: sql<string>`coalesce(sum(${clientBills.cpPaise}), 0)` })
    .from(clientBills)
    .where(and(scope, lt(clientBills.periodTo, request.from)));

  const statement = buildClientStatement({
    from: request.from,
    to: request.to,
    detail: request.detail,
    work,
    receipts,
    priorCpPaise: Number(prior?.cp ?? 0),
    cpRateBp: request.cpRateBp,
    cpPaiseOverride: request.cpPaiseOverride,
  });
  return { party, projectLabel, statement };
}

function toClientBill(
  row: typeof clientBills.$inferSelect,
  partyName: string,
  projectLabel: string | null,
): ClientBill {
  return {
    id: row.id,
    number: row.number,
    partyId: row.partyId,
    partyName,
    projectId: row.projectId,
    projectLabel,
    from: row.periodFrom,
    to: row.periodTo,
    cpRateBp: row.cpRateBp,
    cpPaise: row.cpPaise,
    workPaise: row.workPaise,
    receivedPaise: row.receivedPaise,
    openingPaise: row.openingPaise,
    closingPaise: row.closingPaise,
    createdAt: row.createdAt.toISOString(),
    statement: row.statement as ClientStatement,
  };
}

export async function loadClientBills(tx: Transaction, where: ReturnType<typeof and>) {
  const rows = await tx
    .select({
      bill: clientBills,
      partyCode: parties.code,
      partyName: parties.name,
      projectCode: projects.code,
      projectName: projects.name,
    })
    .from(clientBills)
    .innerJoin(parties, eq(parties.id, clientBills.partyId))
    .leftJoin(projects, eq(projects.id, clientBills.projectId))
    .where(where)
    .orderBy(desc(clientBills.periodTo), desc(clientBills.createdAt));
  const active = rows.length
    ? await tx
        .select({ billId: editRequests.documentId, status: editRequests.status })
        .from(editRequests)
        .where(
          and(
            eq(editRequests.documentType, 'client_bill'),
            inArray(editRequests.status, ['pending', 'approved']),
          ),
        )
    : [];
  return rows.map((r) => {
    const status = active.find((a) => a.billId === r.bill.id)?.status;
    return {
      ...toClientBill(
        r.bill,
        partyLabel({ code: r.partyCode, name: r.partyName }),
        r.projectCode ? `${r.projectCode} · ${r.projectName}` : null,
      ),
      editStatus: status === 'pending' || status === 'approved' ? status : null,
    };
  });
}

export function registerClientBillRoutes(app: FastifyInstance, options: ClientBillRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'create' | 'edit') => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });
  const base = '/c/:companyId/client-bills';
  const fail = (
    reply: { code: (n: number) => { send: (b: unknown) => unknown } },
    error: unknown,
  ) => {
    if (error instanceof ClientBillError) return reply.code(error.status).send(error.body);
    throw error;
  };

  /** Statement for a period without saving it. */
  app.post(`${base}/preview`, allowed('view'), async (request, reply) => {
    try {
      const { statement } = await withCompany(db, request.company!.id, (tx) =>
        computeInTx(tx, parseRequest(request.body)),
      );
      return statement;
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Saves the client bill (its statement snapshot) for the period. */
  app.post(base, allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    const input = parseRequest(request.body);
    try {
      const bill = await withCompany(db, companyId, async (tx) => {
        const { party, projectLabel, statement } = await computeInTx(tx, input);
        // Lock the company row: bill numbers are company-wide and periods must not overlap.
        await tx
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.id, companyId))
          .for('update');
        const overlapping = await tx
          .select({ number: clientBills.number })
          .from(clientBills)
          .where(
            and(
              eq(clientBills.partyId, party.id),
              input.projectId
                ? eq(clientBills.projectId, input.projectId)
                : sql`${clientBills.projectId} is null`,
              lte(clientBills.periodFrom, input.to),
              gte(clientBills.periodTo, input.from),
            ),
          );
        if (overlapping.length > 0) {
          throw new ClientBillError(409, {
            code: 'CONFLICT',
            message: `Bill ${overlapping[0]!.number} already covers part of this period.`,
          });
        }
        const [count] = await tx
          .select({ n: sql<string>`count(*)` })
          .from(clientBills)
          .where(eq(clientBills.companyId, companyId));
        const number = `CB-${input.to.slice(0, 7).replace('-', '')}-${String(Number(count?.n ?? 0) + 1).padStart(4, '0')}`;
        const id = uuidv7();
        await tx.insert(clientBills).values({
          id,
          companyId,
          number,
          partyId: party.id,
          projectId: input.projectId,
          periodFrom: input.from,
          periodTo: input.to,
          detail: input.detail,
          cpRateBp: input.cpRateBp,
          cpPaise: statement.cpPaise,
          workPaise: statement.workPaise,
          receivedPaise: statement.receivedPaise,
          openingPaise: statement.openingPaise,
          closingPaise: statement.closingPaise,
          statement,
          createdBy: actor.id,
        });
        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: party.id,
          action: 'create',
          actor,
          summary: `Client bill ${number} for ${input.from} to ${input.to}${projectLabel ? ` (${projectLabel})` : ''}: work ${formatPaise(statement.workPaise)}, CP ${formatPaise(statement.cpPaise)}, received ${formatPaise(statement.receivedPaise)}, closing ${formatPaise(statement.closingPaise)}.`,
        });
        return (await loadClientBills(tx, and(eq(clientBills.id, id))))[0]!;
      });
      return reply.code(201).send(bill);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Recalculates a saved bill from the corrected entries and locks them again. */
  app.post(`${base}/:billId/update`, allowed('edit'), async (request, reply) => {
    const { billId } = request.params as { billId: string };
    if (!UUID_RE.test(billId)) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      return await withCompany(db, companyId, async (tx) => {
        const [row] = await tx
          .select()
          .from(clientBills)
          .where(eq(clientBills.id, billId))
          .for('update');
        if (!row) throw new ClientBillError(404, NOT_FOUND);
        const now = new Date();
        const unlocked = await tx
          .update(editRequests)
          .set({ status: 'completed', completedAt: now, updatedAt: now })
          .where(
            and(
              eq(editRequests.documentType, 'client_bill'),
              eq(editRequests.documentId, billId),
              eq(editRequests.status, 'approved'),
            ),
          )
          .returning({ id: editRequests.id });
        if (request.company!.role !== null && unlocked.length === 0) {
          throw new ClientBillError(403, {
            code: 'FORBIDDEN',
            message: 'The Owner must approve an edit request before this bill can be updated.',
          });
        }
        const previous = row.statement as ClientStatement;
        const body = (request.body ?? {}) as Record<string, unknown>;
        const { party, statement } = await computeInTx(
          tx,
          parseRequest({
            cpRateBp: row.cpRateBp,
            cpPaiseOverride: previous.cpOverridden ? row.cpPaise : null,
            ...('cpRateBp' in body
              ? { cpRateBp: body.cpRateBp, cpPaiseOverride: body.cpPaiseOverride }
              : {}),
            partyId: row.partyId,
            projectId: row.projectId,
            from: row.periodFrom,
            to: row.periodTo,
            detail: row.detail,
          }),
        );
        await tx
          .update(clientBills)
          .set({
            cpRateBp: statement.cpRateBp,
            cpPaise: statement.cpPaise,
            workPaise: statement.workPaise,
            receivedPaise: statement.receivedPaise,
            openingPaise: statement.openingPaise,
            closingPaise: statement.closingPaise,
            statement,
          })
          .where(eq(clientBills.id, billId));
        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: party.id,
          action: 'edit',
          actor,
          summary: `Client bill ${row.number} updated: closing ${formatPaise(row.closingPaise)} → ${formatPaise(statement.closingPaise)}.`,
        });
        return (await loadClientBills(tx, and(eq(clientBills.id, billId))))[0]!;
      });
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get(base, allowed('view'), async (request) => {
    const q = (request.query ?? {}) as { partyId?: string; projectId?: string };
    const filters = [
      q.partyId && UUID_RE.test(q.partyId) ? eq(clientBills.partyId, q.partyId) : undefined,
      q.projectId && UUID_RE.test(q.projectId) ? eq(clientBills.projectId, q.projectId) : undefined,
    ];
    return withCompany(db, request.company!.id, (tx) => loadClientBills(tx, and(...filters)));
  });

  app.get(`${base}/:billId/pdf`, allowed('view'), async (request, reply) => {
    const { billId } = request.params as { billId: string };
    if (!UUID_RE.test(billId)) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const file = await withCompany(db, companyId, async (tx) => {
      const [bill] = await loadClientBills(tx, and(eq(clientBills.id, billId)));
      if (!bill) return null;
      const [[companyRow], [partyRow], template, bankDetails] = await Promise.all([
        tx.select().from(companies).where(eq(companies.id, companyId)),
        tx.select().from(parties).where(eq(parties.id, bill.partyId)),
        loadDocumentTemplateInTx(tx, companyId, 'invoice'),
        loadPrimaryBankDetailsInTx(tx),
      ]);
      return clientBillToDocumentPdf(
        bill,
        { ...toCompany(companyRow!), bankDetails },
        {
          party: partyRow ?? null,
          template: documentTemplateToPdfTemplate(template, {
            inflateZlib: inflateSync,
            deflateZlib: deflateSync,
          }),
        },
      );
    });
    if (!file) return reply.code(404).send(NOT_FOUND);
    if ((request.query as { delivery?: string } | undefined)?.delivery === 'base64') {
      return {
        filename: file.filename,
        contentType: file.contentType,
        contentBase64: Buffer.from(file.bytes).toString('base64'),
      };
    }
    return reply
      .header('content-type', file.contentType)
      .header('content-disposition', `attachment; filename="${file.filename}"`)
      .header('cache-control', 'no-store')
      .send(Buffer.from(file.bytes));
  });
}
