import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { companyMembers, projectMembers, projects, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  diffRecords,
  isProjectScoped,
  normalizeProjectInput,
  validateProject,
  type PermissionAction,
  type Project,
  type ProjectDetail,
  type ProjectMember,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';

const PROJECT_FIELDS = { code: 'Project code', name: 'Project name' } as const;

export interface ProjectRouteOptions {
  db: Database;
  /** requireSession followed by the company context check. */
  companyAccess: preHandlerHookHandler[];
}

const projectBody = z.object({
  code: z.string().max(100).default(''),
  name: z.string().max(500).default(''),
});
const projectParams = z.object({ companyId: z.uuid(), projectId: z.uuid() });
const memberParams = projectParams.extend({ userId: z.uuid() });
const memberBody = z.object({ userId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Project not found.' };
const NOT_ASSIGNED: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'You are not assigned to this project.',
};

function toProject(row: typeof projects.$inferSelect): Project {
  return {
    id: row.id,
    companyId: row.companyId,
    code: row.code,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

const memberColumns = {
  userId: users.id,
  displayName: users.displayName,
  email: users.email,
  role: companyMembers.role,
};

/** People with access to the current company who can be added to a project team. */
function companyPeople(tx: Transaction, companyId: string) {
  return tx
    .select(memberColumns)
    .from(companyMembers)
    .innerJoin(users, eq(users.id, companyMembers.userId))
    .where(and(eq(companyMembers.companyId, companyId), ne(users.status, 'disabled')))
    .orderBy(asc(users.displayName));
}

export function registerProjectRoutes(app: FastifyInstance, options: ProjectRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('projects', action)],
  });

  /** Loads the project with its team, enforcing assignment for project-scoped roles. */
  async function loadProject(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<ProjectDetail | null> {
    const params = projectParams.safeParse(request.params);
    if (!params.success) {
      void reply.code(404).send(NOT_FOUND);
      return null;
    }
    const company = request.company!;
    const detail = await withCompany(db, company.id, async (tx) => {
      const [row] = await tx.select().from(projects).where(eq(projects.id, params.data.projectId));
      if (!row) return null;
      const members: ProjectMember[] = await tx
        .select(memberColumns)
        .from(projectMembers)
        .innerJoin(users, eq(users.id, projectMembers.userId))
        .innerJoin(
          companyMembers,
          and(
            eq(companyMembers.userId, projectMembers.userId),
            eq(companyMembers.companyId, projectMembers.companyId),
          ),
        )
        .where(eq(projectMembers.projectId, row.id))
        .orderBy(asc(users.displayName));
      return { ...toProject(row), members };
    });
    if (!detail) {
      void reply.code(404).send(NOT_FOUND);
      return null;
    }
    if (
      isProjectScoped(company.role) &&
      !detail.members.some((member) => member.userId === request.auth!.user.id)
    ) {
      void reply.code(403).send(NOT_ASSIGNED);
      return null;
    }
    return detail;
  }

  app.get('/c/:companyId/projects', allowed('view'), async (request) => {
    const company = request.company!;
    const rows = await withCompany(db, company.id, (tx) =>
      isProjectScoped(company.role)
        ? tx
            .select({ project: projects })
            .from(projects)
            .innerJoin(
              projectMembers,
              and(
                eq(projectMembers.projectId, projects.id),
                eq(projectMembers.userId, request.auth!.user.id),
              ),
            )
            .orderBy(asc(projects.code))
            .then((joined) => joined.map(({ project }) => project))
        : tx.select().from(projects).orderBy(asc(projects.code)),
    );
    return rows.map(toProject);
  });

  app.post('/c/:companyId/projects', allowed('create'), async (request, reply) => {
    const parsed = projectBody.safeParse(request.body);
    const input = normalizeProjectInput(parsed.success ? parsed.data : { code: '', name: '' });
    const fieldErrors = validateProject(input);
    if (Object.keys(fieldErrors).length > 0) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the highlighted fields.',
        fieldErrors,
      } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    try {
      const row = await withCompany(db, companyId, async (tx) => {
        const [created] = await tx
          .insert(projects)
          .values({ id: uuidv7(), companyId, ...input })
          .returning();
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: created!.id,
          action: 'create',
          actor: request.auth!.user,
          changes: diffRecords(null, input, PROJECT_FIELDS),
        });
        return created!;
      });
      return reply.code(201).send(toProject(row));
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
      const message = 'This company already has a project with this code.';
      return reply.code(409).send({
        code: 'CONFLICT',
        message,
        fieldErrors: { code: message },
      } satisfies ApiErrorBody);
    }
  });

  app.get('/c/:companyId/projects/:projectId', allowed('view'), async (request, reply) => {
    return (await loadProject(request, reply)) ?? reply;
  });

  app.get('/c/:companyId/projects/:projectId/history', allowed('view'), async (request, reply) => {
    const project = await loadProject(request, reply);
    if (!project) return reply;
    return withCompany(db, request.company!.id, (tx) => listAudit(tx, 'project', project.id));
  });

  app.get('/c/:companyId/people', allowed('admin'), async (request) =>
    withCompany(db, request.company!.id, (tx) => companyPeople(tx, request.company!.id)),
  );

  app.put('/c/:companyId/projects/:projectId/members', allowed('admin'), async (request, reply) => {
    const project = await loadProject(request, reply);
    if (!project) return reply;
    const body = memberBody.safeParse(request.body);
    if (!body.success) {
      return reply
        .code(400)
        .send({ code: 'VALIDATION_FAILED', message: 'Choose a person.' } satisfies ApiErrorBody);
    }
    const companyId = request.company!.id;
    const added = await withCompany(db, companyId, async (tx) => {
      const people = await companyPeople(tx, companyId);
      const person = people.find((candidate) => candidate.userId === body.data.userId);
      if (!person) return false;
      const inserted = await tx
        .insert(projectMembers)
        .values({ projectId: project.id, userId: person.userId, companyId })
        .onConflictDoNothing()
        .returning();
      if (inserted.length > 0) {
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: project.id,
          action: 'assign',
          actor: request.auth!.user,
          summary: `Added ${person.displayName} to the project team.`,
        });
      }
      return true;
    });
    if (!added) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Only people with access to this company can join its projects.',
      } satisfies ApiErrorBody);
    }
    return loadProject(request, reply);
  });

  app.delete(
    '/c/:companyId/projects/:projectId/members/:userId',
    allowed('admin'),
    async (request, reply) => {
      const params = memberParams.safeParse(request.params);
      if (!params.success) return reply.code(404).send(NOT_FOUND);
      const companyId = request.company!.id;
      await withCompany(db, companyId, async (tx) => {
        const removed = await tx
          .delete(projectMembers)
          .where(
            and(
              eq(projectMembers.projectId, params.data.projectId),
              eq(projectMembers.userId, params.data.userId),
            ),
          )
          .returning();
        if (removed.length === 0) return;
        const [person] = await tx
          .select({ displayName: users.displayName })
          .from(users)
          .where(eq(users.id, params.data.userId));
        await recordAudit(tx, {
          companyId,
          entityType: 'project',
          entityId: params.data.projectId,
          action: 'unassign',
          actor: request.auth!.user,
          summary: `Removed ${person?.displayName ?? 'a user'} from the project team.`,
        });
      });
      return reply.code(204).send();
    },
  );
}
