import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { eq } from 'drizzle-orm';
import { bills, expenseClaims, invoices, officeExpenses, partyNettings } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import type { Database } from '../services';
import { requirePermission, withCompany } from '../companies/context';
import type { ApprovalEffect } from './engine';

const TABLES = {
  bills,
  invoices,
  netting: partyNettings,
  expenses: officeExpenses,
  claims: expenseClaims,
} as const;
type Kind = keyof typeof TABLES;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cancels an entry that is not in the accounts yet, releasing any work or costs it had billed. */
export function registerCancelRoutes(
  app: FastifyInstance,
  options: {
    db: Database;
    companyAccess: preHandlerHookHandler[];
    effects: Record<Kind, ApprovalEffect>;
  },
) {
  for (const kind of Object.keys(TABLES) as Kind[]) {
    const table = TABLES[kind];
    app.post(
      `/c/:companyId/${kind}/:documentId/cancel`,
      { preHandler: [...options.companyAccess, requirePermission('accounting', 'edit')] },
      async (request, reply) => {
        const { documentId } = request.params as { documentId: string };
        const companyId = request.company!.id;
        const problem = await withCompany(options.db, companyId, async (tx) => {
          const [row] = UUID_RE.test(documentId)
            ? await tx
                .select({ status: table.status })
                .from(table)
                .where(eq(table.id, documentId))
                .for('update')
            : [];
          if (!row) return { code: 'NOT_FOUND', message: 'Entry not found.' } as ApiErrorBody;
          if (['posted', 'settled', 'rejected'].includes(row.status)) {
            return {
              code: 'CONFLICT',
              message:
                row.status === 'rejected'
                  ? 'This entry is already cancelled.'
                  : 'This entry is in the accounts. Reverse it instead.',
            } as ApiErrorBody;
          }
          await options.effects[kind](tx, {
            companyId,
            documentId,
            outcome: 'rejected',
            stepName: 'Cancelled',
            comment: '',
            actor: request.auth!.user,
          });
          return null;
        });
        if (problem) return reply.code(problem.code === 'NOT_FOUND' ? 404 : 409).send(problem);
        return reply.code(204).send();
      },
    );
  }
}
