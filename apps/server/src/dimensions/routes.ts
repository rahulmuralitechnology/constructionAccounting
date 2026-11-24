import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { dimensionValues, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  dimensionLabel,
  isProjectScoped,
  normalizeDimensionValue,
  validateDimensionValue,
  type DimensionKind,
  type DimensionValue,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { recordAudit } from '../audit/audit';
import { assignedProjectSet } from '../projects/routes';

export interface DimensionRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const valueBody = z.object({
  kind: z.string().max(30).default(''),
  code: z.string().max(100).default(''),
  name: z.string().max(500).default(''),
});

export const toValue = (row: typeof dimensionValues.$inferSelect): DimensionValue => ({
  id: row.id,
  kind: row.kind,
  code: row.code,
  name: row.name,
  active: row.active,
  ...(row.kind === 'site'
    ? {
        projectId: row.projectId,
        location: row.location,
        managerUserId: row.managerUserId,
        managerName: null,
        status: row.status,
      }
    : {}),
});

export async function loadDimensionValuesInTx(
  tx: Transaction,
  assignedProjects?: ReadonlySet<string> | null,
): Promise<DimensionValue[]> {
  const rows = await tx
    .select({
      value: dimensionValues,
      managerName: users.displayName,
    })
    .from(dimensionValues)
    .leftJoin(users, eq(users.id, dimensionValues.managerUserId))
    .orderBy(asc(dimensionValues.kind), asc(dimensionValues.code));

  return rows
    .filter(
      ({ value }) => !assignedProjects || !value.projectId || assignedProjects.has(value.projectId),
    )
    .map(({ value, managerName }) => ({
      ...toValue(value),
      ...(value.kind === 'site' ? { managerName: managerName ?? null } : {}),
    }));
}

export function registerDimensionRoutes(app: FastifyInstance, options: DimensionRouteOptions) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/dimensions',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request) =>
      withCompany(db, request.company!.id, async (tx) => {
        const assigned = isProjectScoped(request.company!.role)
          ? await assignedProjectSet(tx, request.auth!.user.id)
          : null;
        return loadDimensionValuesInTx(tx, assigned);
      }),
  );

  app.post(
    '/c/:companyId/dimensions',
    { preHandler: [...companyAccess, requirePermission('accounting', 'admin')] },
    async (request, reply) => {
      const parsed = valueBody.safeParse(request.body);
      const input = normalizeDimensionValue(
        (parsed.success ? parsed.data : { kind: '', code: '', name: '' }) as {
          kind: DimensionKind;
          code: string;
          name: string;
        },
      );
      const fieldErrors = validateDimensionValue(input);
      if (Object.keys(fieldErrors).length > 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Check the highlighted fields.',
          fieldErrors,
        } satisfies ApiErrorBody);
      }
      const companyId = request.company!.id;
      try {
        const created = await withCompany(db, companyId, async (tx) => {
          const [row] = await tx
            .insert(dimensionValues)
            .values({ id: uuidv7(), companyId, ...input })
            .returning();
          await recordAudit(tx, {
            companyId,
            entityType: 'dimension_value',
            entityId: row!.id,
            action: 'create',
            actor: request.auth!.user,
            summary: `${dimensionLabel(input.kind)} ${input.code} · ${input.name}`,
          });
          return toValue(row!);
        });
        return reply.code(201).send(created);
      } catch (error) {
        if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
        const message = `This company already has a ${dimensionLabel(input.kind).toLowerCase()} with code ${input.code}.`;
        return reply.code(409).send({
          code: 'CONFLICT',
          message,
          fieldErrors: { code: message },
        } satisfies ApiErrorBody);
      }
    },
  );
}
