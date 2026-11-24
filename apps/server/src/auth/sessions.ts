import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { sessions, users, uuidv7 } from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { Database } from '../services';

export interface SessionPolicy {
  idleTimeoutMs: number;
  absoluteTimeoutMs: number;
}

/** `last_seen_at` is written at most this often to avoid a database write on every request. */
const TOUCH_INTERVAL_MS = 60_000;

export type SessionState = 'active' | 'idle-timeout' | 'absolute-timeout';

export function evaluateSession(
  session: { lastSeenAt: Date; expiresAt: Date },
  now: Date,
  policy: SessionPolicy,
): SessionState {
  if (now.getTime() >= session.expiresAt.getTime()) return 'absolute-timeout';
  if (now.getTime() - session.lastSeenAt.getTime() >= policy.idleTimeoutMs) return 'idle-timeout';
  return 'active';
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(
  db: Database,
  input: {
    userId: string;
    client: 'web' | 'desktop';
    deviceId?: string | null;
    ipAddress: string;
    userAgent: string | null;
  },
  policy: SessionPolicy,
  now = new Date(),
) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + policy.absoluteTimeoutMs);
  await db.insert(sessions).values({
    id: uuidv7(),
    tokenHash: hashToken(token),
    userId: input.userId,
    client: input.client,
    deviceId: input.deviceId ?? null,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

export type ResolvedSession =
  | { status: 'active'; sessionId: string; user: AuthUser; expiresAt: Date }
  | { status: 'expired' }
  | { status: 'missing' };

export async function resolveSession(
  db: Database,
  token: string | undefined,
  policy: SessionPolicy,
  now = new Date(),
): Promise<ResolvedSession> {
  if (!token) return { status: 'missing' };

  const [row] = await db
    .select({
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      userStatus: users.status,
      mfaEnabledAt: users.mfaEnabledAt,
      mfaRequired: users.mfaRequired,
      isOwner: users.isOwner,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), isNull(sessions.revokedAt)))
    .limit(1);

  if (!row) return { status: 'missing' };

  if (row.userStatus !== 'active') {
    await revokeSession(db, row.sessionId, 'user-disabled', now);
    return { status: 'missing' };
  }

  const state = evaluateSession(row, now, policy);
  if (state !== 'active') {
    await revokeSession(db, row.sessionId, state, now);
    return { status: 'expired' };
  }

  if (now.getTime() - row.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.sessionId));
  }

  return {
    status: 'active',
    sessionId: row.sessionId,
    user: toAuthUser({ ...row, id: row.userId }),
    expiresAt: row.expiresAt,
  };
}

export function toAuthUser(user: {
  id: string;
  email: string;
  displayName: string;
  mfaEnabledAt: Date | null;
  mfaRequired: boolean;
  isOwner: boolean;
}): AuthUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    mfaEnabled: user.mfaEnabledAt !== null,
    mfaSetupRequired: user.mfaRequired && user.mfaEnabledAt === null,
    isOwner: user.isOwner,
  };
}

export async function revokeSession(
  db: Database,
  sessionId: string,
  reason: string,
  now = new Date(),
) {
  await db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: reason })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

export async function revokeAllSessions(
  db: Database,
  userId: string,
  reason: string,
  now = new Date(),
) {
  await db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: reason })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function revokeDeviceSessions(
  db: Database,
  deviceId: string,
  reason: string,
  now = new Date(),
) {
  await db
    .update(sessions)
    .set({ revokedAt: now, revokedReason: reason })
    .where(and(eq(sessions.deviceId, deviceId), isNull(sessions.revokedAt)));
}
