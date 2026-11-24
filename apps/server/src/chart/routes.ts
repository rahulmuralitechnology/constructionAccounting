import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { ledgerGroups, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import { validateLedgerGroup, type LedgerGroupInput } from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { findGroup, toLedgerGroup } from './chart';

export interface ChartRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const groupBody = z.object({
  name: z.string().max(500).default(''),
  parentId: z.string().max(100).default(''),
});

const DUPLICATE_NAME = 'This company already has a group with this name.';
const UNKNOWN_PARENT = 'Choose a group from this company.';

export function registerChartRoutes(app: FastifyInstance, options: ChartRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: 'view' | 'create') => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/ledger-groups', allowed('view'), async (request) => {
    const rows = await withCompany(db, request.company!.id, (tx) =>
      tx.select().from(ledgerGroups).orderBy(asc(ledgerGroups.name)),
    );
    return rows.map(toLedgerGroup);
  });

  app.post('/c/:companyId/ledger-groups', allowed('create'), async (request, reply) => {
    const parsed = groupBody.safeParse(request.body);
    const input: LedgerGroupInput = parsed.success
      ? { name: parsed.data.name.trim(), parentId: parsed.data.parentId }
      : { name: '', parentId: '' };
    const fieldErrors = validateLedgerGroup(input);
    const invalid = (errors: Record<string, string>, status = 400) =>
      reply.code(status).send({
        code: status === 409 ? 'CONFLICT' : 'VALIDATION_FAILED',
        message: status === 409 ? DUPLICATE_NAME : 'Check the highlighted fields.',
        fieldErrors: errors,
      } satisfies ApiErrorBody);
    if (Object.keys(fieldErrors).length > 0) return invalid(fieldErrors);
    if (!z.uuid().safeParse(input.parentId).success) return invalid({ parentId: UNKNOWN_PARENT });

    const companyId = request.company!.id;
    try {
      const row = await withCompany(db, companyId, async (tx) => {
        const parent = await findGroup(tx, input.parentId);
        if (!parent) return null;
        const [created] = await tx
          .insert(ledgerGroups)
          .values({
            id: uuidv7(),
            companyId,
            parentId: parent.id,
            name: input.name,
            nature: parent.nature,
          })
          .returning();
        await recordAudit(tx, {
          companyId,
          entityType: 'ledger_group',
          entityId: created!.id,
          action: 'create',
          actor: request.auth!.user,
          changes: [
            { field: 'name', label: 'Group name', before: null, after: input.name },
            { field: 'parent', label: 'Under', before: null, after: parent.name },
          ],
        });
        return created!;
      });
      return row ? reply.code(201).send(toLedgerGroup(row)) : invalid({ parentId: UNKNOWN_PARENT });
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
      return invalid({ name: DUPLICATE_NAME }, 409);
    }
  });
}
