import { randomBytes } from 'node:crypto';
import { desc, eq, and, isNull, sql } from 'drizzle-orm';
import { companies, mcpTokens, users, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  MCP_TOKEN_PREFIX,
  resolveMcpTokenStatus,
  validateCreateMcpTokenInput,
  type CompanySummary,
  type McpCompanyScopeItem,
  type McpTokenSummary,
} from '@ledgerworks/domain';
import { hashToken, toAuthUser } from '../auth/sessions';
import { accessibleCompanies } from '../companies/context';
import type { Database } from '../services';

export class McpTokenError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

export interface ResolvedMcpAuth {
  tokenId: string;
  tokenName: string;
  user: AuthUser;
  allowedCompanyIds: string[] | null;
  companies: CompanySummary[];
}

export function generateMcpToken() {
  const token = `${MCP_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return {
    token,
    tokenPrefix: token.slice(0, 14),
    tokenHash: hashToken(token),
  };
}

function toScopeItems(
  allowedCompanyIds: string[] | null,
  companyById: Map<string, McpCompanyScopeItem>,
): McpCompanyScopeItem[] {
  if (!allowedCompanyIds) return [];
  return allowedCompanyIds.map((id) => {
    const found = companyById.get(id);
    return found ?? { id, code: id.slice(0, 8), legalName: 'Company' };
  });
}

function toSummary(
  row: typeof mcpTokens.$inferSelect,
  companyById: Map<string, McpCompanyScopeItem>,
  now = new Date(),
): McpTokenSummary {
  const allowedCompanyIds = row.allowedCompanyIds ?? null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    tokenPrefix: row.tokenPrefix,
    allowedCompanyIds,
    allowedCompanies: toScopeItems(allowedCompanyIds, companyById),
    status: resolveMcpTokenStatus(row, now),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    usageCount: row.usageCount,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  };
}

export async function createMcpToken(
  db: Database,
  user: AuthUser,
  rawInput: unknown,
  now = new Date(),
): Promise<{ token: string; connection: McpTokenSummary }> {
  const { input, fieldErrors } = validateCreateMcpTokenInput(rawInput);
  if (Object.keys(fieldErrors).length > 0) {
    throw new McpTokenError(400, {
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors,
    });
  }

  const available = await accessibleCompanies(db, user);
  const availableById = new Map(
    available.map((company) => [
      company.id,
      { id: company.id, code: company.code, legalName: company.legalName },
    ]),
  );

  let allowedCompanyIds: string[] | null = null;
  if (input.companyIds !== null) {
    for (const companyId of input.companyIds) {
      if (!availableById.has(companyId)) {
        throw new McpTokenError(403, {
          code: 'FORBIDDEN',
          message: 'You can only scope an MCP connection to companies you have access to.',
        });
      }
    }
    allowedCompanyIds = input.companyIds;
  }

  const generated = generateMcpToken();
  const expiresAt =
    input.expiresInDays !== null
      ? new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

  const id = uuidv7();
  const [inserted] = await db
    .insert(mcpTokens)
    .values({
      id,
      userId: user.id,
      name: input.name,
      description: input.description,
      tokenPrefix: generated.tokenPrefix,
      tokenHash: generated.tokenHash,
      allowedCompanyIds,
      expiresAt,
      createdAt: now,
    })
    .returning();

  return {
    token: generated.token,
    connection: toSummary(inserted!, availableById, now),
  };
}

export async function listMcpTokens(
  db: Database,
  user: AuthUser,
  now = new Date(),
): Promise<McpTokenSummary[]> {
  const [rows, available, allCompanyRows] = await Promise.all([
    db
      .select()
      .from(mcpTokens)
      .where(eq(mcpTokens.userId, user.id))
      .orderBy(desc(mcpTokens.createdAt), desc(mcpTokens.id)),
    accessibleCompanies(db, user),
    db
      .select({ id: companies.id, code: companies.code, legalName: companies.legalName })
      .from(companies),
  ]);

  const companyById = new Map<string, McpCompanyScopeItem>();
  for (const company of allCompanyRows) {
    companyById.set(company.id, company);
  }
  for (const company of available) {
    companyById.set(company.id, {
      id: company.id,
      code: company.code,
      legalName: company.legalName,
    });
  }

  return rows.map((row) => toSummary(row, companyById, now));
}

export async function revokeMcpToken(
  db: Database,
  user: AuthUser,
  tokenId: string,
  reason = 'user-revoked',
  now = new Date(),
): Promise<boolean> {
  const [existing] = await db
    .select({ id: mcpTokens.id, revokedAt: mcpTokens.revokedAt })
    .from(mcpTokens)
    .where(and(eq(mcpTokens.id, tokenId), eq(mcpTokens.userId, user.id)))
    .limit(1);

  if (!existing) return false;
  if (existing.revokedAt === null) {
    await db
      .update(mcpTokens)
      .set({ revokedAt: now, revokedReason: reason })
      .where(
        and(eq(mcpTokens.id, tokenId), eq(mcpTokens.userId, user.id), isNull(mcpTokens.revokedAt)),
      );
  }
  return true;
}

export async function resolveMcpToken(
  db: Database,
  bearerToken: string | undefined,
  now = new Date(),
): Promise<ResolvedMcpAuth | null> {
  if (!bearerToken) return null;
  const trimmed = bearerToken.trim();
  if (!trimmed.startsWith(MCP_TOKEN_PREFIX) || trimmed.length < MCP_TOKEN_PREFIX.length + 16) {
    return null;
  }

  const [row] = await db
    .select({
      tokenId: mcpTokens.id,
      tokenName: mcpTokens.name,
      allowedCompanyIds: mcpTokens.allowedCompanyIds,
      expiresAt: mcpTokens.expiresAt,
      revokedAt: mcpTokens.revokedAt,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      userStatus: users.status,
      mfaEnabledAt: users.mfaEnabledAt,
      mfaRequired: users.mfaRequired,
      isOwner: users.isOwner,
    })
    .from(mcpTokens)
    .innerJoin(users, eq(users.id, mcpTokens.userId))
    .where(eq(mcpTokens.tokenHash, hashToken(trimmed)))
    .limit(1);

  if (!row) return null;
  if (row.revokedAt !== null) return null;
  if (row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime()) return null;
  if (row.userStatus !== 'active') return null;

  const authUser = toAuthUser({ ...row, id: row.userId });
  if (authUser.mfaSetupRequired) return null;

  const allAccessible = await accessibleCompanies(db, authUser);
  const allowedSet = row.allowedCompanyIds ? new Set(row.allowedCompanyIds) : null;
  const scopedCompanies = allowedSet
    ? allAccessible.filter((company) => allowedSet.has(company.id))
    : allAccessible;

  await db
    .update(mcpTokens)
    .set({
      lastUsedAt: now,
      usageCount: sql`${mcpTokens.usageCount} + 1`,
    })
    .where(eq(mcpTokens.id, row.tokenId));

  return {
    tokenId: row.tokenId,
    tokenName: row.tokenName,
    user: authUser,
    allowedCompanyIds: row.allowedCompanyIds ?? null,
    companies: scopedCompanies,
  };
}
