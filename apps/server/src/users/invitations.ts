import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { loginAttempts, userInvitations, users, uuidv7 } from '@ledgerworks/db';
import type { Database } from '../services';
import type { MailMessage } from '../mailer';
import { hashPassword } from '../auth/password';
import { hashToken } from '../auth/sessions';

export const INVITATION_TTL_DAYS = 7;
const INVITATION_TTL_MS = INVITATION_TTL_DAYS * 24 * 60 * 60_000;

type Executor = Pick<Database, 'insert' | 'update'>;

/** Revokes any outstanding invitation for the user and issues a new one. */
export async function issueInvitation(
  db: Executor,
  userId: string,
  invitedBy: string,
  now = new Date(),
): Promise<string> {
  await db
    .update(userInvitations)
    .set({ revokedAt: now })
    .where(
      and(
        eq(userInvitations.userId, userId),
        isNull(userInvitations.acceptedAt),
        isNull(userInvitations.revokedAt),
      ),
    );
  const token = randomBytes(32).toString('base64url');
  await db.insert(userInvitations).values({
    id: uuidv7(),
    tokenHash: hashToken(token),
    userId,
    invitedBy,
    createdAt: now,
    expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
  });
  return token;
}

const pendingInvitation = (token: string, now: Date) =>
  and(
    eq(userInvitations.tokenHash, hashToken(token)),
    isNull(userInvitations.acceptedAt),
    isNull(userInvitations.revokedAt),
    gt(userInvitations.expiresAt, now),
  );

/** The invited person's details, or null if the link is unknown, used, revoked or expired. */
export async function findInvitation(db: Database, token: string, now = new Date()) {
  const [row] = await db
    .select({ email: users.email, displayName: users.displayName })
    .from(userInvitations)
    .innerJoin(users, eq(users.id, userInvitations.userId))
    .where(and(pendingInvitation(token, now), eq(users.status, 'invited')))
    .limit(1);
  return row ?? null;
}

/** Sets the invited user's password and activates the account. The link works once. */
export async function acceptInvitation(
  db: Database,
  token: string,
  password: string,
  ipAddress: string,
  now = new Date(),
): Promise<'accepted' | 'invalid-token'> {
  const passwordHash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select({ id: userInvitations.id, userId: users.id, email: users.email })
      .from(userInvitations)
      .innerJoin(users, eq(users.id, userInvitations.userId))
      .where(and(pendingInvitation(token, now), eq(users.status, 'invited')))
      .for('update')
      .limit(1);
    if (!invitation) return 'invalid-token';

    await tx
      .update(userInvitations)
      .set({ acceptedAt: now })
      .where(eq(userInvitations.id, invitation.id));
    await tx
      .update(users)
      .set({ passwordHash, status: 'active', updatedAt: now })
      .where(eq(users.id, invitation.userId));
    await tx.insert(loginAttempts).values({
      id: uuidv7(),
      email: invitation.email,
      ipAddress,
      succeeded: true,
      attemptedAt: now,
    });
    return 'accepted';
  });
}

export function invitationLink(publicUrl: string, token: string): string {
  const url = new URL('/accept-invite', publicUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

export function invitationEmail(input: {
  to: string;
  displayName: string;
  invitedBy: string;
  companyName: string;
  roleLabel: string;
  link: string;
}): MailMessage {
  const intro = `${input.invitedBy} has invited you to LedgerWorks as ${input.roleLabel} for ${input.companyName}.`;
  const validFor = `${INVITATION_TTL_DAYS} days`;
  return {
    to: input.to,
    subject: 'You have been invited to LedgerWorks',
    text: [
      `Hello ${input.displayName},`,
      '',
      intro,
      `Open this link within ${validFor} to choose your password and sign in:`,
      input.link,
    ].join('\n'),
    html: [
      `<p>Hello ${escapeHtml(input.displayName)},</p>`,
      `<p>${escapeHtml(intro)}</p>`,
      `<p><a href="${escapeHtml(input.link)}">Accept the invitation</a> (valid for ${validFor}).</p>`,
    ].join(''),
  };
}
