import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { dimensionValues, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  dimensionLabel,
  normalizeDimensionValue,
  validateDimensionValue,
  type DimensionKind,
  type DimensionValue,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany } from '../companies/context';
import { recordAudit } from '../audit/audit';

export interface DimensionRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const valueBody = z.object({
  kind: z.string().max(30).default(''),
  code: z.string().max(100).default(''),
  name: z.string().max(500).default(''),
});

const toValue = (row: typeof dimensionValues.$inferSelect): DimensionValue => ({
  id: row.id,
  kind: row.kind,
  code: row.code,
  name: row.name,
  active: row.active,
});

export function registerDimensionRoutes(app: FastifyInstance, options: DimensionRouteOptions) {
  const { db, companyAccess } = options;

  app.get(
    '/c/:companyId/dimensions',
    { preHandler: [...companyAccess, requirePermission('accounting', 'view')] },
    async (request) =>
      withCompany(db, request.company!.id, async (tx) =>
        (
          await tx
            .select()
            .from(dimensionValues)
            .orderBy(asc(dimensionValues.kind), asc(dimensionValues.code))
        ).map(toValue),
      ),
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
