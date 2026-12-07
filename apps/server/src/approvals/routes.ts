import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ApiErrorBody } from '@ledgerworks/core';
import type { EditRequest } from '@ledgerworks/domain';
import type { Database } from '../services';
import { accessibleCompanies, mapWithConcurrency, withCompany } from '../companies/context';
import { listEditRequestsInTx } from './edit-request-store';

export interface ApprovalRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
}

/** The Owner's list of bill edit requests across every company. */
export function registerApprovalRoutes(app: FastifyInstance, options: ApprovalRouteOptions) {
  const { db, requireSession } = options;
  app.get('/owner/approvals', { preHandler: [requireSession] }, async (request, reply) => {
    const user = request.auth!.user;
    if (!user.isOwner) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'Only the Owner can access edit requests across companies.',
      } satisfies ApiErrorBody);
    }
    const active = (await accessibleCompanies(db, user)).filter((c) => c.status === 'active');
    const perCompany = await mapWithConcurrency(active, 4, (company) =>
      withCompany(db, company.id, async (tx) =>
        (await listEditRequestsInTx(tx)).map((edit): EditRequest => ({
          ...edit,
          companyCode: company.code,
          companyName: company.legalName,
        })),
      ),
    );
    return {
      editRequests: perCompany.flat().sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
    };
  });
}
