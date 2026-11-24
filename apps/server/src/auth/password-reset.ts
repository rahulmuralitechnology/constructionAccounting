import { randomBytes } from 'node:crypto';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { loginAttempts, passwordResetTokens, sessions, users, uuidv7 } from '@ledgerworks/db';
import type { Database } from '../services';
import type { MailMessage } from '../mailer';
import { hashPassword } from './password';
import { hashToken } from './sessions';

export interface PasswordResetPolicy {
  ttlMs: number;
  forcedTtlMs: number;
  maxRequestsPerHour: number;
}

export async function issueResetToken(
  db: Database,
  userId: string,
  ttlMs: number,
  requestedBy: string | null = null,
  now = new Date(),
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.insert(passwordResetTokens).values({
    id: uuidv7(),
    tokenHash: hashToken(token),
    userId,
    requestedBy,
    createdAt: now,
    expiresAt: new Date(now.getTime() + ttlMs),
  });
  return token;
}

export async function countRecentSelfServiceRequests(
  db: Database,
  userId: string,
  now = new Date(),
) {
  const [row] = await db
    .select({ total: count() })
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.userId, userId),
        isNull(passwordResetTokens.requestedBy),
        gt(passwordResetTokens.createdAt, new Date(now.getTime() - 60 * 60_000)),
      ),
    );
  return row?.total ?? 0;
}

/**
 * Sets the new password if the token is valid, unused and unexpired. Also clears any forced-reset
 * flag, invalidates the user's other reset links, ends all their sessions and lifts any lockout.
 */
export async function completePasswordReset(
  db: Database,
  token: string,
  newPassword: string,
  ipAddress: string,
  now = new Date(),
): Promise<'reset' | 'invalid-token'> {
  const passwordHash = await hashPassword(newPassword);

  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, hashToken(token)),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, now),
        ),
      )
      .returning({ userId: passwordResetTokens.userId });
    if (!claimed) return 'invalid-token';

    const [user] = await tx
      .update(users)
      .set({ passwordHash, passwordResetRequired: false, updatedAt: now })
      .where(and(eq(users.id, claimed.userId), eq(users.status, 'active')))
      .returning({ email: users.email });
    if (!user) return 'invalid-token';

    await tx
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(
        and(eq(passwordResetTokens.userId, claimed.userId), isNull(passwordResetTokens.usedAt)),
      );
    await tx
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'password-reset' })
      .where(and(eq(sessions.userId, claimed.userId), isNull(sessions.revokedAt)));
    await tx
      .insert(loginAttempts)
      .values({ id: uuidv7(), email: user.email, ipAddress, succeeded: true, attemptedAt: now });
    return 'reset';
  });
}

export function resetLink(publicUrl: string, token: string): string {
  const url = new URL('/reset-password', publicUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

export function resetEmail(input: {
  to: string;
  displayName: string;
  link: string;
  validFor: string;
  forced: boolean;
}): MailMessage {
  const intro = input.forced
    ? 'Your LedgerWorks administrator has asked you to set a new password.'
    : 'We received a request to reset your LedgerWorks password.';
  const ignore = input.forced
    ? 'You cannot sign in until you set a new password.'
    : 'If you did not ask for this, you can ignore this email; your password will not change.';

  return {
    to: input.to,
    subject: input.forced ? 'Set a new LedgerWorks password' : 'Reset your LedgerWorks password',
    text: [
      `Hello ${input.displayName},`,
      '',
      intro,
      `Open this link within ${input.validFor} to choose a new password:`,
      input.link,
      '',
      ignore,
    ].join('\n'),
    html: [
      `<p>Hello ${escapeHtml(input.displayName)},</p>`,
      `<p>${intro}</p>`,
      `<p><a href="${escapeHtml(input.link)}">Choose a new password</a> (valid for ${input.validFor}).</p>`,
      `<p>${ignore}</p>`,
    ].join(''),
  };
}
