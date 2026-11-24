import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
} from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { Secret, TOTP } from 'otpauth';
import { mfaChallenges, mfaRecoveryCodes, users, uuidv7 } from '@ledgerworks/db';
import type { Database } from '../services';
import { hashToken } from './sessions';

export interface MfaPolicy {
  /** 32-byte key for encrypting authenticator secrets and keying recovery-code hashes. */
  key: Buffer;
  challengeTtlMs: number;
  maxChallengeAttempts: number;
}

const ISSUER = 'LedgerWorks';
const PERIOD_SECONDS = 30;
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function deriveMfaKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(key: Buffer, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64')}`;
}

export function decryptSecret(key: Buffer, payload: string): string {
  const [version, data] = payload.split(':');
  if (version !== 'v1' || !data) throw new Error('Unsupported MFA secret format');
  const raw = Buffer.from(data, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

function totp(secret: string, email: string) {
  return new TOTP({
    issuer: ISSUER,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: PERIOD_SECONDS,
    secret: Secret.fromBase32(secret),
  });
}

export function generateTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function otpauthUrl(secret: string, email: string): string {
  return totp(secret, email).toString();
}

/**
 * Returns the time step the code belongs to, allowing one step of clock drift either way,
 * or null when the code is wrong or its step was already used.
 */
export function matchTotp(
  secret: string,
  code: string,
  lastUsedStep: number | null,
  now = Date.now(),
): number | null {
  const token = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return null;
  const delta = totp(secret, '').validate({ token, timestamp: now, window: 1 });
  if (delta === null) return null;
  const step = Math.floor(now / 1000 / PERIOD_SECONDS) + delta;
  return lastUsedStep !== null && step <= lastUsedStep ? null : step;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function hashRecoveryCode(key: Buffer, code: string): string {
  return createHmac('sha256', key).update(normalizeRecoveryCode(code)).digest('hex');
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const pick = () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  const group = () => Array.from({ length: 5 }, pick).join('');
  return Array.from({ length: count }, () => `${group()}-${group()}`);
}

export async function startEnrolment(db: Database, key: Buffer, userId: string, email: string) {
  const secret = generateTotpSecret();
  await db
    .update(users)
    .set({ mfaPendingSecret: encryptSecret(key, secret), updatedAt: new Date() })
    .where(eq(users.id, userId));
  return { secret, otpauthUrl: otpauthUrl(secret, email) };
}

export async function confirmEnrolment(
  db: Database,
  key: Buffer,
  userId: string,
  code: string,
  now = new Date(),
): Promise<string[] | 'invalid-code'> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ pending: users.mfaPendingSecret })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    if (!user?.pending) return 'invalid-code';

    const step = matchTotp(decryptSecret(key, user.pending), code, null, now.getTime());
    if (step === null) return 'invalid-code';

    const recoveryCodes = generateRecoveryCodes();
    await tx
      .update(users)
      .set({
        mfaSecret: user.pending,
        mfaPendingSecret: null,
        mfaEnabledAt: now,
        mfaLastUsedStep: step,
        updatedAt: now,
      })
      .where(eq(users.id, userId));
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx.insert(mfaRecoveryCodes).values(
      recoveryCodes.map((recoveryCode) => ({
        id: uuidv7(),
        userId,
        codeHash: hashRecoveryCode(key, recoveryCode),
        createdAt: now,
      })),
    );
    return recoveryCodes;
  });
}

export async function disableMfa(db: Database, userId: string, now = new Date()) {
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        mfaSecret: null,
        mfaPendingSecret: null,
        mfaEnabledAt: null,
        mfaLastUsedStep: null,
        updatedAt: now,
      })
      .where(eq(users.id, userId));
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx
      .update(mfaChallenges)
      .set({ usedAt: now })
      .where(and(eq(mfaChallenges.userId, userId), isNull(mfaChallenges.usedAt)));
  });
}

export async function createChallenge(
  db: Database,
  input: { userId: string; client: 'web' | 'desktop' },
  policy: MfaPolicy,
  now = new Date(),
) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + policy.challengeTtlMs);
  await db.insert(mfaChallenges).values({
    id: uuidv7(),
    tokenHash: hashToken(token),
    ...input,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

export type ChallengeOutcome =
  | { status: 'verified'; userId: string; client: 'web' | 'desktop'; method: 'totp' | 'recovery' }
  | { status: 'invalid-code'; userId: string; email: string }
  | { status: 'expired' };

export async function verifyChallenge(
  db: Database,
  token: string,
  code: string,
  policy: MfaPolicy,
  now = new Date(),
): Promise<ChallengeOutcome> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        challengeId: mfaChallenges.id,
        client: mfaChallenges.client,
        expiresAt: mfaChallenges.expiresAt,
        failedAttempts: mfaChallenges.failedAttempts,
        usedAt: mfaChallenges.usedAt,
        userId: users.id,
        email: users.email,
        status: users.status,
        secret: users.mfaSecret,
        lastUsedStep: users.mfaLastUsedStep,
      })
      .from(mfaChallenges)
      .innerJoin(users, eq(users.id, mfaChallenges.userId))
      .where(eq(mfaChallenges.tokenHash, hashToken(token)))
      .for('update');

    if (
      !row ||
      row.usedAt ||
      row.expiresAt.getTime() <= now.getTime() ||
      row.failedAttempts >= policy.maxChallengeAttempts ||
      row.status !== 'active' ||
      !row.secret
    ) {
      return { status: 'expired' } as const;
    }

    const client = row.client === 'desktop' ? 'desktop' : 'web';
    const step = matchTotp(
      decryptSecret(policy.key, row.secret),
      code,
      row.lastUsedStep,
      now.getTime(),
    );
    if (step !== null) {
      await tx.update(users).set({ mfaLastUsedStep: step }).where(eq(users.id, row.userId));
      await tx
        .update(mfaChallenges)
        .set({ usedAt: now })
        .where(eq(mfaChallenges.id, row.challengeId));
      return { status: 'verified', userId: row.userId, client, method: 'totp' } as const;
    }

    const [recovery] = await tx
      .update(mfaRecoveryCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(mfaRecoveryCodes.userId, row.userId),
          eq(mfaRecoveryCodes.codeHash, hashRecoveryCode(policy.key, code)),
          isNull(mfaRecoveryCodes.usedAt),
        ),
      )
      .returning({ id: mfaRecoveryCodes.id });
    if (recovery) {
      await tx
        .update(mfaChallenges)
        .set({ usedAt: now })
        .where(eq(mfaChallenges.id, row.challengeId));
      return { status: 'verified', userId: row.userId, client, method: 'recovery' } as const;
    }

    await tx
      .update(mfaChallenges)
      .set({ failedAttempts: row.failedAttempts + 1 })
      .where(eq(mfaChallenges.id, row.challengeId));
    return { status: 'invalid-code', userId: row.userId, email: row.email } as const;
  });
}
