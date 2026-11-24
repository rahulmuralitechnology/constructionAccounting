import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { ledgers, parties, uuidv7, voucherLines, vouchers } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  describeDuplicate,
  diffRecords,
  duplicatePartyMessage,
  buildPartyLedger,
  EMPTY_PARTY,
  findPartyDuplicates,
  formatPartyField,
  normalizePartyInput,
  PARTY_FIELD_LABELS,
  validateParty,
  type Party,
  type PartyInput,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';

export interface PartyRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const text = (max: number) => z.string().max(max).default('');

const partyBody = z.object({
  code: text(100),
  name: text(500),
  type: text(30),
  contactName: text(500),
  phone: text(100),
  email: text(500),
  address: text(2000),
  stateCode: text(10),
  pincode: text(20),
  pan: text(30),
  gstin: text(30),
  paymentTermsDays: z.number().nullable().default(null),
  creditLimitPaise: z.number().nullable().default(null),
  /** Set once the user has reviewed the possible duplicates and wants to save anyway. */
  allowDuplicate: z.boolean().default(false),
});
const duplicateBody = z.object({
  name: text(500),
  pan: text(30),
  gstin: text(30),
  phone: text(100),
  excludeId: z.uuid().optional(),
});
const partyParams = z.object({ partyId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Party not found.' };

type PartyRow = typeof parties.$inferSelect;

const toParty = (row: PartyRow): Party => ({
  id: row.id,
  code: row.code,
  name: row.name,
  type: row.type,
  contactName: row.contactName,
  phone: row.phone,
  email: row.email,
  address: row.address,
  stateCode: row.stateCode,
  pincode: row.pincode,
  pan: row.pan,
  gstin: row.gstin,
  paymentTermsDays: row.paymentTermsDays,
  creditLimitPaise: row.creditLimitPaise,
  active: row.active,
  createdAt: row.createdAt.toISOString(),
});

const partyChanges = (before: PartyInput | null, after: PartyInput) =>
  diffRecords(before, after, PARTY_FIELD_LABELS, formatPartyField);

function parseParty(
  body: unknown,
  reply: FastifyReply,
): { input: PartyInput; allowDuplicate: boolean } | null {
  const parsed = partyBody.safeParse(body);
  const { allowDuplicate, ...fields } = parsed.success
    ? parsed.data
    : { ...EMPTY_PARTY, type: '', allowDuplicate: false };
  const input = normalizePartyInput(fields as PartyInput);
  const fieldErrors = validateParty(input);
  if (Object.keys(fieldErrors).length === 0) return { input, allowDuplicate };
  void reply.code(400).send({
    code: 'VALIDATION_FAILED',
    message: 'Check the highlighted fields.',
    fieldErrors,
  } satisfies ApiErrorBody);
  return null;
}

function sendConflict(reply: FastifyReply, error: unknown, code: string) {
  if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
  const message = `This company already has a party with code ${code}.`;
  return reply.code(409).send({
    code: 'CONFLICT',
    message,
    fieldErrors: { code: message },
  } satisfies ApiErrorBody);
}

async function duplicatesOf(tx: Transaction, input: PartyInput, excludeId?: string) {
  const all = (await tx.select().from(parties)).map(toParty);
  return findPartyDuplicates(input, all, excludeId);
}

class DuplicateError extends Error {}

export function registerPartyRoutes(app: FastifyInstance, options: PartyRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/parties', allowed('view'), async (request) =>
    withCompany(db, request.company!.id, async (tx) =>
      (await tx.select().from(parties).orderBy(asc(parties.code))).map(toParty),
    ),
  );

  app.post('/c/:companyId/parties/duplicates', allowed('view'), async (request) => {
    const parsed = duplicateBody.safeParse(request.body);
    if (!parsed.success) return [];
    const { excludeId, ...fields } = parsed.data;
    const input = normalizePartyInput({ ...EMPTY_PARTY, ...fields });
    return withCompany(db, request.company!.id, (tx) => duplicatesOf(tx, input, excludeId));
  });

  /** Refuses likely duplicates until the user confirms; returns a note for the history. */
  async function checkDuplicates(
    tx: Transaction,
    input: PartyInput,
    allowDuplicate: boolean,
    excludeId?: string,
  ) {
    const duplicates = await duplicatesOf(tx, input, excludeId);
    if (duplicates.length === 0) return undefined;
    if (!allowDuplicate) throw new DuplicateError(duplicatePartyMessage(duplicates));
    return `Saved after reviewing possible duplicates: ${duplicates.map(describeDuplicate).join('; ')}`;
  }

  const sendDuplicate = (reply: FastifyReply, error: DuplicateError) =>
    reply
      .code(409)
      .send({ code: 'POSSIBLE_DUPLICATE', message: error.message } satisfies ApiErrorBody);

  app.post('/c/:companyId/parties', allowed('create'), async (request, reply) => {
    const parsed = parseParty(request.body, reply);
    if (!parsed) return reply;
    const { input, allowDuplicate } = parsed;
    const companyId = request.company!.id;
    try {
      const created = await withCompany(db, companyId, async (tx) => {
        const note = await checkDuplicates(tx, input, allowDuplicate);
        const [row] = await tx
          .insert(parties)
          .values({ id: uuidv7(), companyId, ...input })
          .returning();
        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: row!.id,
          action: 'create',
          actor: request.auth!.user,
          changes: partyChanges(null, input),
          summary: note,
        });
        return toParty(row!);
      });
      return reply.code(201).send(created);
    } catch (error) {
      if (error instanceof DuplicateError) return sendDuplicate(reply, error);
      return sendConflict(reply, error, input.code);
    }
  });

  app.get('/c/:companyId/parties/:partyId', allowed('view'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const [row] = await withCompany(db, request.company!.id, (tx) =>
      tx.select().from(parties).where(eq(parties.id, params.data.partyId)),
    );
    return row ? toParty(row) : reply.code(404).send(NOT_FOUND);
  });

  app.get('/c/:companyId/parties/:partyId/ledger', allowed('view'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const ledger = await withCompany(db, request.company!.id, async (tx) => {
      const [party] = await tx
        .select({ id: parties.id })
        .from(parties)
        .where(eq(parties.id, params.data.partyId));
      if (!party) return null;
      const lines = await tx
        .select({
          voucherId: vouchers.id,
          voucherNumber: vouchers.number,
          voucherType: vouchers.type,
          voucherDate: vouchers.voucherDate,
          narration: vouchers.narration,
          lineNo: voucherLines.lineNo,
          ledgerName: ledgers.name,
          ledgerNature: ledgers.nature,
          debitPaise: voucherLines.debitPaise,
          creditPaise: voucherLines.creditPaise,
        })
        .from(voucherLines)
        .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
        .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
        .where(and(eq(voucherLines.partyId, party.id), eq(vouchers.status, 'posted')));
      return buildPartyLedger(lines);
    });
    return ledger ?? reply.code(404).send(NOT_FOUND);
  });

  app.get('/c/:companyId/parties/:partyId/history', allowed('view'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'party', params.data.partyId),
    );
  });

  app.put('/c/:companyId/parties/:partyId', allowed('edit'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const parsed = parseParty(request.body, reply);
    if (!parsed) return reply;
    const { input, allowDuplicate } = parsed;
    const companyId = request.company!.id;
    try {
      const row = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(parties)
          .where(eq(parties.id, params.data.partyId))
          .for('update');
        if (!current) return null;
        const changes = partyChanges(toParty(current), input);
        if (changes.length === 0) return current;
        const note = await checkDuplicates(tx, input, allowDuplicate, current.id);
        const [updated] = await tx
          .update(parties)
          .set({ ...input, updatedAt: new Date() })
          .where(eq(parties.id, current.id))
          .returning();
        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: current.id,
          action: 'edit',
          actor: request.auth!.user,
          changes,
          summary: note,
        });
        return updated!;
      });
      return row ? toParty(row) : reply.code(404).send(NOT_FOUND);
    } catch (error) {
      if (error instanceof DuplicateError) return sendDuplicate(reply, error);
      return sendConflict(reply, error, input.code);
    }
  });

  for (const [action, active] of [
    ['deactivate', false],
    ['reactivate', true],
  ] as const) {
    app.post(
      `/c/:companyId/parties/:partyId/${action}`,
      allowed('edit'),
      async (request, reply) => {
        const params = partyParams.safeParse(request.params);
        if (!params.success) return reply.code(404).send(NOT_FOUND);
        const companyId = request.company!.id;
        const row = await withCompany(db, companyId, async (tx) => {
          const [updated] = await tx
            .update(parties)
            .set({ active, updatedAt: new Date() })
            .where(and(eq(parties.id, params.data.partyId), ne(parties.active, active)))
            .returning();
          if (updated) {
            await recordAudit(tx, {
              companyId,
              entityType: 'party',
              entityId: updated.id,
              action,
              actor: request.auth!.user,
            });
            return updated;
          }
          const [unchanged] = await tx
            .select()
            .from(parties)
            .where(eq(parties.id, params.data.partyId));
          return unchanged ?? null;
        });
        return row ? toParty(row) : reply.code(404).send(NOT_FOUND);
      },
    );
  }
}
