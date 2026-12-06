import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import {
  employeeGrades,
  ledgers,
  parties,
  taxCodes,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  describeDuplicate,
  diffRecords,
  duplicatePartyMessage,
  buildPartyLedger,
  employeeGradeLabel,
  EMPTY_PARTY,
  findPartyDuplicates,
  formatPartyField,
  normalizePartyInput,
  PARTY_FIELD_LABELS,
  taxCodeLabel,
  validateParty,
  type Displayable,
  type Party,
  type PartyField,
  type PartyInput,
  type PermissionAction,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { checkDefaultTaxCodeRefInTx } from '../tax/tax-codes';
import { checkDefaultTdsSectionRefInTx } from '../tax/tds';
import { creditWorkInTx, loadWorkStatementInTx, WorkStatementError } from './work-statement';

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
  gradeId: z.string().max(100).nullable().optional(),
  defaultTaxCodeId: z.string().max(100).nullable().optional(),
  defaultTdsSection: z.string().max(40).nullable().optional(),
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

export const toParty = (row: PartyRow): Party => ({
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
  gradeId: row.gradeId,
  defaultTaxCodeId: row.defaultTaxCodeId,
  defaultTdsSection: row.defaultTdsSection,
  active: row.active,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const partyChanges = (
  before: PartyInput | null,
  after: PartyInput,
  gradeLabels: ReadonlyMap<string, string> = new Map(),
  taxCodeLabels: ReadonlyMap<string, string> = new Map(),
) =>
  diffRecords(before, after, PARTY_FIELD_LABELS, (field: PartyField, value: Displayable) => {
    if (field === 'gradeId') {
      if (value === null || value === undefined || value === '') return null;
      return gradeLabels.get(String(value)) ?? String(value);
    }
    if (field === 'defaultTaxCodeId') {
      if (value === null || value === undefined || value === '') return null;
      return taxCodeLabels.get(String(value)) ?? String(value);
    }
    return formatPartyField(field, value);
  });

export class PartyError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function validatedParty(body: unknown): { input: PartyInput; allowDuplicate: boolean } {
  const parsed = partyBody.safeParse(body);
  const { allowDuplicate, ...fields } = parsed.success
    ? parsed.data
    : { ...EMPTY_PARTY, type: '', allowDuplicate: false };
  const input = normalizePartyInput(fields as PartyInput);
  const fieldErrors = validateParty(input);
  if (Object.keys(fieldErrors).length === 0) return { input, allowDuplicate };
  throw new PartyError(400, {
    code: 'VALIDATION_FAILED',
    message: 'Check the highlighted fields.',
    fieldErrors,
  });
}

function partyCodeConflict(code: string) {
  const message = `This company already has a party with code ${code}.`;
  return new PartyError(409, {
    code: 'CONFLICT',
    message,
    fieldErrors: { code: message },
  });
}

function sendConflict(reply: FastifyReply, error: unknown, code: string) {
  if (error instanceof PartyError) return reply.code(error.status).send(error.body);
  if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
  const conflict = partyCodeConflict(code);
  return reply.code(conflict.status).send(conflict.body);
}

async function duplicatesOf(tx: Transaction, input: PartyInput, excludeId?: string) {
  const all = (await tx.select().from(parties)).map(toParty);
  return findPartyDuplicates(input, all, excludeId);
}

/** Refuses likely duplicates until the user confirms; returns a note for the history. */
async function checkPartyDuplicates(
  tx: Transaction,
  input: PartyInput,
  allowDuplicate: boolean,
  excludeId?: string,
) {
  const duplicates = await duplicatesOf(tx, input, excludeId);
  if (duplicates.length === 0) return undefined;
  if (!allowDuplicate) {
    throw new PartyError(409, {
      code: 'POSSIBLE_DUPLICATE',
      message: duplicatePartyMessage(duplicates),
    });
  }
  return `Saved after reviewing possible duplicates: ${duplicates.map(describeDuplicate).join('; ')}`;
}

async function validatePartyGrade(
  tx: Transaction,
  gradeId: string | null | undefined,
  currentGradeId?: string | null,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const idsToLoad = [gradeId, currentGradeId].filter(
    (id): id is string => Boolean(id) && z.uuid().safeParse(id).success,
  );
  if (gradeId && !z.uuid().safeParse(gradeId).success) {
    const message = 'Choose a TA/DA grade from this company.';
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: { gradeId: message },
    });
  }
  for (const id of new Set(idsToLoad)) {
    const [row] = await tx
      .select({
        id: employeeGrades.id,
        code: employeeGrades.code,
        name: employeeGrades.name,
        active: employeeGrades.active,
      })
      .from(employeeGrades)
      .where(eq(employeeGrades.id, id));
    if (row) {
      labels.set(row.id, employeeGradeLabel(row));
      if (id === gradeId && !row.active && id !== currentGradeId) {
        const message = `${employeeGradeLabel(row)} is inactive, so it cannot be assigned.`;
        throw new PartyError(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { gradeId: message },
        });
      }
    } else if (id === gradeId) {
      const message = 'Choose a TA/DA grade from this company.';
      throw new PartyError(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { gradeId: message },
      });
    }
  }
  return labels;
}

async function validatePartyTaxCode(
  tx: Transaction,
  defaultTaxCodeId: string | null | undefined,
  currentTaxCodeId?: string | null,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const { error, taxCode } = await checkDefaultTaxCodeRefInTx(
    tx,
    defaultTaxCodeId,
    currentTaxCodeId,
  );
  if (error) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: error,
      fieldErrors: { defaultTaxCodeId: error },
    });
  }
  if (taxCode) labels.set(taxCode.id, taxCodeLabel(taxCode));
  if (
    currentTaxCodeId &&
    currentTaxCodeId !== defaultTaxCodeId &&
    z.uuid().safeParse(currentTaxCodeId).success
  ) {
    const [prev] = await tx
      .select({ id: taxCodes.id, code: taxCodes.code, name: taxCodes.name })
      .from(taxCodes)
      .where(eq(taxCodes.id, currentTaxCodeId));
    if (prev) labels.set(prev.id, taxCodeLabel(prev));
  }
  return labels;
}

export async function createPartyInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  partyId?: string,
): Promise<Party> {
  const { input, allowDuplicate } = validatedParty(body);
  const [gradeLabels, taxCodeLabels, tdsCheck] = await Promise.all([
    validatePartyGrade(tx, input.gradeId),
    validatePartyTaxCode(tx, input.defaultTaxCodeId),
    checkDefaultTdsSectionRefInTx(tx, input.defaultTdsSection),
  ]);
  if (tdsCheck.error) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: tdsCheck.error,
      fieldErrors: { defaultTdsSection: tdsCheck.error },
    });
  }
  const normalizedInput: PartyInput = { ...input, defaultTdsSection: tdsCheck.section };
  const [sameCode] = await tx
    .select({ id: parties.id })
    .from(parties)
    .where(eq(parties.code, normalizedInput.code));
  if (sameCode) throw partyCodeConflict(normalizedInput.code);
  const note = await checkPartyDuplicates(tx, normalizedInput, allowDuplicate);
  const [row] = await tx
    .insert(parties)
    .values({
      id: partyId ?? uuidv7(),
      companyId,
      ...normalizedInput,
      gradeId: normalizedInput.gradeId ?? null,
      defaultTaxCodeId: normalizedInput.defaultTaxCodeId ?? null,
      defaultTdsSection: normalizedInput.defaultTdsSection ?? null,
    })
    .returning();
  await recordAudit(tx, {
    companyId,
    entityType: 'party',
    entityId: row!.id,
    action: 'create',
    actor,
    changes: partyChanges(null, normalizedInput, gradeLabels, taxCodeLabels),
    summary: note,
  });
  return toParty(row!);
}

export async function updatePartyInTx(
  tx: Transaction,
  companyId: string,
  partyId: string,
  actor: AuthUser,
  body: unknown,
): Promise<Party> {
  const { input, allowDuplicate } = validatedParty(body);
  const [current] = await tx.select().from(parties).where(eq(parties.id, partyId)).for('update');
  if (!current) throw new PartyError(404, NOT_FOUND);
  const [gradeLabels, taxCodeLabels, tdsCheck] = await Promise.all([
    validatePartyGrade(tx, input.gradeId, current.gradeId),
    validatePartyTaxCode(tx, input.defaultTaxCodeId, current.defaultTaxCodeId),
    checkDefaultTdsSectionRefInTx(tx, input.defaultTdsSection, current.defaultTdsSection),
  ]);
  if (tdsCheck.error) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: tdsCheck.error,
      fieldErrors: { defaultTdsSection: tdsCheck.error },
    });
  }
  const normalizedInput: PartyInput = { ...input, defaultTdsSection: tdsCheck.section };
  const changes = partyChanges(toParty(current), normalizedInput, gradeLabels, taxCodeLabels);
  if (changes.length === 0) return toParty(current);
  const [sameCode] = await tx
    .select({ id: parties.id })
    .from(parties)
    .where(and(eq(parties.code, normalizedInput.code), ne(parties.id, current.id)));
  if (sameCode) throw partyCodeConflict(normalizedInput.code);
  const note = await checkPartyDuplicates(tx, normalizedInput, allowDuplicate, current.id);
  const [updated] = await tx
    .update(parties)
    .set({
      ...normalizedInput,
      gradeId: normalizedInput.gradeId ?? null,
      defaultTaxCodeId: normalizedInput.defaultTaxCodeId ?? null,
      defaultTdsSection: normalizedInput.defaultTdsSection ?? null,
      updatedAt: new Date(),
    })
    .where(eq(parties.id, current.id))
    .returning();
  await recordAudit(tx, {
    companyId,
    entityType: 'party',
    entityId: current.id,
    action: 'edit',
    actor,
    changes,
    summary: note,
  });
  return toParty(updated!);
}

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

  app.post('/c/:companyId/parties', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    let code = '';
    try {
      code = validatedParty(request.body).input.code;
      const created = await withCompany(db, companyId, (tx) =>
        createPartyInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(created);
    } catch (error) {
      return sendConflict(reply, error, code);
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

  app.get(
    '/c/:companyId/parties/:partyId/work-statement',
    allowed('view'),
    async (request, reply) => {
      const params = partyParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const statement = await withCompany(db, request.company!.id, (tx) =>
        loadWorkStatementInTx(tx, params.data.partyId),
      );
      return statement ?? reply.code(404).send(NOT_FOUND);
    },
  );

  app.post(
    '/c/:companyId/parties/:partyId/work-credits',
    allowed('create'),
    async (request, reply) => {
      const params = partyParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      try {
        const result = await withCompany(db, request.company!.id, (tx) =>
          creditWorkInTx(
            tx,
            request.company!,
            request.auth!.user,
            params.data.partyId,
            request.body,
          ),
        );
        return reply.code(201).send(result);
      } catch (error) {
        if (error instanceof WorkStatementError) return reply.code(error.status).send(error.body);
        throw error;
      }
    },
  );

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
    const companyId = request.company!.id;
    let code = '';
    try {
      code = validatedParty(request.body).input.code;
      return await withCompany(db, companyId, (tx) =>
        updatePartyInTx(tx, companyId, params.data.partyId, request.auth!.user, request.body),
      );
    } catch (error) {
      return sendConflict(reply, error, code);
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
