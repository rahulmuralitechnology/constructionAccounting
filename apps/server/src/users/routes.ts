import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { companies, companyMembers, projectMembers, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  COMPANY_ROLES,
  roleLabel,
  type CompanyMembership,
  type CompanyRole,
  type ManagedUser,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import type { Mailer } from '../mailer';
import { revokeAllSessions } from '../auth/sessions';
import { withCompany } from '../companies/context';
import { validatePasswordPolicy } from '../auth/password';
import {
  acceptInvitation,
  findInvitation,
  invitationEmail,
  invitationLink,
  issueInvitation,
} from './invitations';

export interface UserRouteOptions {
  db: Database;
  mailer: Mailer;
  publicUrl: string;
  requireSession: preHandlerHookHandler;
}

const roleValues = COMPANY_ROLES.map((role) => role.value) as [CompanyRole, ...CompanyRole[]];

const approvalLimitSchema = z.number().int().min(0).max(10_000_000_000_000).nullable().optional();

const inviteBody = z.object({
  email: z
    .email()
    .max(254)
    .transform((value) => value.trim().toLowerCase()),
  displayName: z.string().trim().min(1).max(200),
  companyId: z.uuid(),
  role: z.enum(roleValues),
  approvalLimitPaise: approvalLimitSchema,
});
const membershipBody = z.object({
  companyId: z.uuid(),
  role: z.enum(roleValues),
  approvalLimitPaise: approvalLimitSchema,
});
const idParams = z.object({ id: z.uuid() });
const membershipParams = z.object({ id: z.uuid(), companyId: z.uuid() });
const tokenParams = z.object({ token: z.string().min(20).max(200) });
const acceptBody = z.object({ token: z.string().min(20).max(200), password: z.string().max(1024) });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'User not found.' };
const INVALID_INVITATION =
  'This invitation link is invalid, has expired or has already been used. Ask your administrator to send a new one.';

function sendError(reply: FastifyReply, status: number, body: ApiErrorBody) {
  return reply.code(status).send(body);
}

/**
 * Companies whose users the viewer may manage: every company for the owner, otherwise the
 * companies where the viewer is a Company Administrator.
 */
async function managedCompanyIds(db: Database, viewer: AuthUser): Promise<string[] | 'all'> {
  if (viewer.isOwner) return 'all';
  const rows = await db
    .select({ companyId: companyMembers.companyId })
    .from(companyMembers)
    .where(and(eq(companyMembers.userId, viewer.id), eq(companyMembers.role, 'company_admin')));
  return rows.map((row) => row.companyId);
}

const canManage = (scope: string[] | 'all', companyId: string) =>
  scope === 'all' || scope.includes(companyId);

async function loadUsers(
  db: Database,
  scope: string[] | 'all',
  userId?: string,
): Promise<ManagedUser[]> {
  if (scope !== 'all' && scope.length === 0) return [];

  const memberships = await db
    .select({
      userId: companyMembers.userId,
      companyId: companies.id,
      companyCode: companies.code,
      companyName: companies.legalName,
      role: companyMembers.role,
      approvalLimitPaise: companyMembers.approvalLimitPaise,
    })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(
      and(
        scope === 'all' ? undefined : inArray(companyMembers.companyId, scope),
        userId ? eq(companyMembers.userId, userId) : undefined,
      ),
    )
    .orderBy(asc(companies.legalName));

  const byUser = new Map<string, CompanyMembership[]>();
  for (const { userId: memberId, ...membership } of memberships) {
    byUser.set(memberId, [...(byUser.get(memberId) ?? []), membership]);
  }

  // A company administrator only sees people who belong to one of their companies.
  const visibleIds = scope === 'all' ? undefined : [...byUser.keys()];
  if (visibleIds?.length === 0) return [];

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      status: users.status,
      isOwner: users.isOwner,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(
      and(
        visibleIds ? inArray(users.id, visibleIds) : undefined,
        userId ? eq(users.id, userId) : undefined,
      ),
    )
    .orderBy(asc(users.displayName));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    memberships: byUser.get(row.id) ?? [],
  }));
}

export function registerUserRoutes(app: FastifyInstance, options: UserRouteOptions) {
  const { db, mailer, publicUrl, requireSession } = options;

  async function requireUserManager(request: FastifyRequest, reply: FastifyReply) {
    const scope = await managedCompanyIds(db, request.auth!.user);
    if (scope !== 'all' && scope.length === 0) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'Only the owner and company administrators can manage users.',
      });
    }
    request.userScope = scope;
  }

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth!.user.isOwner) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'Only the owner can deactivate or reactivate users.',
      });
    }
  }

  const managers = { preHandler: [requireSession, requireUserManager] };
  const ownerOnly = { preHandler: [requireSession, requireOwner] };

  /** Loads a user the viewer can see, or sends 404. */
  async function visibleUser(request: FastifyRequest, reply: FastifyReply, id: string) {
    const [user] = await loadUsers(db, request.userScope!, id);
    if (!user) void sendError(reply, 404, NOT_FOUND);
    return user ?? null;
  }

  function sendInvitation(
    request: FastifyRequest,
    user: { email: string; displayName: string },
    company: { legalName: string },
    role: CompanyRole,
    token: string,
  ) {
    mailer
      .send(
        invitationEmail({
          to: user.email,
          displayName: user.displayName,
          invitedBy: request.auth!.user.displayName,
          companyName: company.legalName,
          roleLabel: roleLabel(role),
          link: invitationLink(publicUrl, token),
        }),
      )
      .catch((error: unknown) => request.log.error({ err: error }, 'Invitation email failed'));
  }

  app.get('/users', managers, async (request) => loadUsers(db, request.userScope!));

  app.get('/users/:id', managers, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    return (await visibleUser(request, reply, params.data.id)) ?? reply;
  });

  app.post('/users/invitations', managers, async (request, reply) => {
    const parsed = inviteBody.safeParse(request.body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        fieldErrors[field] ??=
          field === 'email'
            ? 'Enter a valid email address.'
            : field === 'displayName'
              ? 'Enter the person’s name.'
              : field === 'companyId'
                ? 'Choose a company.'
                : 'Choose a role.';
      }
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      });
    }
    const input = parsed.data;
    if (!canManage(request.userScope!, input.companyId)) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'You cannot invite users to this company.',
      });
    }
    const [company] = await db.select().from(companies).where(eq(companies.id, input.companyId));
    if (!company) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors: { companyId: 'Choose a company.' },
      });
    }
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email));
    if (existing) {
      const message = 'A user with this email already exists. Add company access from their page.';
      return sendError(reply, 409, { code: 'CONFLICT', message, fieldErrors: { email: message } });
    }

    const userId = uuidv7();
    const token = await db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        email: input.email,
        displayName: input.displayName,
        status: 'invited',
      });
      await tx.insert(companyMembers).values({
        userId,
        companyId: input.companyId,
        role: input.role,
        approvalLimitPaise: input.approvalLimitPaise ?? null,
      });
      return issueInvitation(tx, userId, request.auth!.user.id);
    });
    sendInvitation(request, input, company, input.role, token);

    const [created] = await loadUsers(db, request.userScope!, userId);
    return reply.code(201).send(created);
  });

  app.post('/users/:id/resend-invitation', managers, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    const user = await visibleUser(request, reply, params.data.id);
    if (!user) return reply;
    if (user.status !== 'invited') {
      return sendError(reply, 409, {
        code: 'CONFLICT',
        message: 'This user has already accepted their invitation.',
      });
    }
    const membership = user.memberships[0];
    const token = await issueInvitation(db, user.id, request.auth!.user.id);
    if (membership) {
      sendInvitation(request, user, { legalName: membership.companyName }, membership.role, token);
    }
    return reply.code(204).send();
  });

  app.put('/users/:id/memberships', managers, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    const body = membershipBody.safeParse(request.body);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    if (!body.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Choose a company and a role.',
      });
    }
    if (params.data.id === request.auth!.user.id) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'You cannot change your own access.',
      });
    }
    if (!canManage(request.userScope!, body.data.companyId)) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'You cannot manage access to this company.',
      });
    }
    const [target] = await db
      .select({ isOwner: users.isOwner })
      .from(users)
      .where(eq(users.id, params.data.id));
    // An administrator may add someone from another company of theirs, so look up by id.
    if (!target) return sendError(reply, 404, NOT_FOUND);
    if (target.isOwner) {
      return sendError(reply, 409, {
        code: 'CONFLICT',
        message: 'The owner already has access to every company.',
      });
    }
    await db
      .insert(companyMembers)
      .values({
        userId: params.data.id,
        companyId: body.data.companyId,
        role: body.data.role,
        approvalLimitPaise: body.data.approvalLimitPaise ?? null,
      })
      .onConflictDoUpdate({
        target: [companyMembers.userId, companyMembers.companyId],
        set: {
          role: body.data.role,
          ...(body.data.approvalLimitPaise !== undefined
            ? { approvalLimitPaise: body.data.approvalLimitPaise }
            : {}),
        },
      });
    const [user] = await loadUsers(db, request.userScope!, params.data.id);
    return user;
  });

  app.delete('/users/:id/memberships/:companyId', managers, async (request, reply) => {
    const params = membershipParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    if (params.data.id === request.auth!.user.id) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'You cannot change your own access.',
      });
    }
    if (!canManage(request.userScope!, params.data.companyId)) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'You cannot manage access to this company.',
      });
    }
    const { id: userId, companyId } = params.data;
    await withCompany(db, companyId, async (tx) => {
      await tx.delete(projectMembers).where(eq(projectMembers.userId, userId));
      await tx
        .delete(companyMembers)
        .where(and(eq(companyMembers.userId, userId), eq(companyMembers.companyId, companyId)));
    });
    return reply.code(204).send();
  });

  for (const [action, status] of [
    ['deactivate', 'disabled'],
    ['reactivate', 'active'],
  ] as const) {
    app.post(`/users/:id/${action}`, ownerOnly, async (request, reply) => {
      const params = idParams.safeParse(request.params);
      if (!params.success) return sendError(reply, 404, NOT_FOUND);
      if (params.data.id === request.auth!.user.id) {
        return sendError(reply, 403, {
          code: 'FORBIDDEN',
          message: 'You cannot deactivate your own account.',
        });
      }
      const now = new Date();
      const [updated] = await db
        .update(users)
        .set({ status, updatedAt: now })
        .where(
          and(
            eq(users.id, params.data.id),
            eq(users.status, status === 'disabled' ? 'active' : 'disabled'),
          ),
        )
        .returning({ id: users.id });
      if (!updated) {
        const [exists] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, params.data.id));
        if (!exists) return sendError(reply, 404, NOT_FOUND);
        return sendError(reply, 409, {
          code: 'CONFLICT',
          message:
            status === 'disabled'
              ? 'Only active users can be deactivated.'
              : 'Only deactivated users can be reactivated.',
        });
      }
      if (status === 'disabled') await revokeAllSessions(db, params.data.id, 'user-disabled', now);
      const [user] = await loadUsers(db, 'all', params.data.id);
      return user;
    });
  }

  app.get('/auth/invitations/:token', async (request, reply) => {
    const params = tokenParams.safeParse(request.params);
    const invitation = params.success ? await findInvitation(db, params.data.token) : null;
    if (!invitation) {
      return sendError(reply, 404, { code: 'INVALID_INVITATION', message: INVALID_INVITATION });
    }
    return invitation;
  });

  app.post('/auth/invitations/accept', async (request, reply) => {
    const parsed = acceptBody.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, { code: 'INVALID_INVITATION', message: INVALID_INVITATION });
    }
    const policyError = validatePasswordPolicy(parsed.data.password);
    if (policyError) {
      return sendError(reply, 400, { code: 'VALIDATION_FAILED', message: policyError });
    }
    const outcome = await acceptInvitation(db, parsed.data.token, parsed.data.password, request.ip);
    if (outcome === 'invalid-token') {
      return sendError(reply, 400, { code: 'INVALID_INVITATION', message: INVALID_INVITATION });
    }
    return reply.code(204).send();
  });
}

declare module 'fastify' {
  interface FastifyRequest {
    userScope?: string[] | 'all';
  }
}
