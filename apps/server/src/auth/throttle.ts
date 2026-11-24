import { and, count, eq, gt, max } from 'drizzle-orm';
import { loginAttempts, uuidv7 } from '@ledgerworks/db';
import type { Database } from '../services';

export interface ThrottlePolicy {
  maxFailures: number;
  lockoutMs: number;
  maxFailuresPerIp: number;
}

export type ThrottleDecision =
  { allowed: true } | { allowed: false; reason: 'account-locked' | 'ip-rate-limited' };

export function decideThrottle(
  counts: { emailFailures: number; ipFailures: number },
  policy: ThrottlePolicy,
): ThrottleDecision {
  if (counts.emailFailures >= policy.maxFailures) {
    return { allowed: false, reason: 'account-locked' };
  }
  if (counts.ipFailures >= policy.maxFailuresPerIp) {
    return { allowed: false, reason: 'ip-rate-limited' };
  }
  return { allowed: true };
}

/** Counts failures inside the lockout window; a successful sign-in resets the email's count. */
export async function checkLoginAllowed(
  db: Database,
  email: string,
  ipAddress: string,
  policy: ThrottlePolicy,
  now = new Date(),
): Promise<ThrottleDecision> {
  const windowStart = new Date(now.getTime() - policy.lockoutMs);

  const [lastSuccess] = await db
    .select({ at: max(loginAttempts.attemptedAt) })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.email, email), eq(loginAttempts.succeeded, true)));
  const emailSince =
    lastSuccess?.at && lastSuccess.at.getTime() > windowStart.getTime()
      ? lastSuccess.at
      : windowStart;

  const [emailFailures] = await db
    .select({ total: count() })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.email, email),
        eq(loginAttempts.succeeded, false),
        gt(loginAttempts.attemptedAt, emailSince),
      ),
    );

  const [ipFailures] = await db
    .select({ total: count() })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.ipAddress, ipAddress),
        eq(loginAttempts.succeeded, false),
        gt(loginAttempts.attemptedAt, windowStart),
      ),
    );

  return decideThrottle(
    { emailFailures: emailFailures?.total ?? 0, ipFailures: ipFailures?.total ?? 0 },
    policy,
  );
}

export async function recordLoginAttempt(
  db: Database,
  attempt: { email: string; ipAddress: string; succeeded: boolean },
  now = new Date(),
) {
  await db.insert(loginAttempts).values({ id: uuidv7(), ...attempt, attemptedAt: now });
}
