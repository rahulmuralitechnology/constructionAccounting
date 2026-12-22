import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { devices, users } from '@ledgerworks/db';
import {
  CLIENT_HEADER,
  DEVICE_ID_HEADER,
  SESSION_COOKIE,
  type ApiErrorBody,
  type AuthUser,
  type LoginResponse,
  type MfaEnabled,
  type MfaSetup,
  type SessionInfo,
} from '@ledgerworks/core';
import type { Database } from '../services';
import type { Mailer } from '../mailer';
import {
  requestAccessChannel,
  verifyAuditorTunnelAccess,
  type RemoteAccessOptions,
} from '../operations/remote-access';
import {
  confirmEnrolment,
  createChallenge,
  disableMfa,
  startEnrolment,
  verifyChallenge,
  type MfaPolicy,
} from './mfa';
import { validatePasswordPolicy, verifyAgainstDummy, verifyPassword } from './password';
import {
  completePasswordReset,
  countRecentSelfServiceRequests,
  issueResetToken,
  resetEmail,
  resetLink,
  type PasswordResetPolicy,
} from './password-reset';
import {
  createSession,
  resolveSession,
  revokeAllSessions,
  revokeSession,
  toAuthUser,
  type SessionPolicy,
} from './sessions';
import { checkLoginAllowed, recordLoginAttempt, type ThrottlePolicy } from './throttle';
import { consumeInternalMcpAuth } from '../mcp/internal-auth';

export interface AuthOptions {
  db: Database;
  mailer: Mailer;
  publicUrl: string;
  sessionPolicy: SessionPolicy;
  throttlePolicy: ThrottlePolicy;
  resetPolicy: PasswordResetPolicy;
  mfaPolicy: MfaPolicy;
  remoteAccess?: RemoteAccessOptions;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: { sessionId: string; user: AuthUser; expiresAt: Date };
  }
}

const emailField = z.string().trim().toLowerCase().max(320).pipe(z.email());

const loginBody = z.object({ email: emailField, password: z.string().min(1).max(1024) });
const resetRequestBody = z.object({ email: emailField });
const resetConfirmBody = z.object({
  token: z.string().min(16).max(256),
  password: z.string().max(1024),
});
const mfaVerifyBody = z.object({
  challengeToken: z.string().min(16).max(256),
  code: z.string().trim().min(1).max(64),
});
const mfaCodeBody = z.object({ code: z.string().trim().min(1).max(64) });
const passwordBody = z.object({ password: z.string().min(1).max(1024) });

const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;

const INVALID_RESET_LINK = 'This reset link is invalid or has expired. Request a new one.';

function sendError(reply: FastifyReply, status: number, body: ApiErrorBody) {
  return reply.code(status).send(body);
}

/**
 * Triggers the Windows supervisor's daily DB+code backup check (at most once per 24h)
 * without blocking or failing sign-in if the supervisor is unavailable.
 */
function triggerDailyBackupOnLogin() {
  if (process.env.NODE_ENV !== 'production') return;
  void fetch('http://127.0.0.1:48081/backups/trigger-if-due', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'app-login' }),
    signal: AbortSignal.timeout(1500),
  }).catch(() => {});
}

const uuidField = z.uuid();

const DEVICE_DEREGISTERED_ERROR: ApiErrorBody = {
  code: 'DEVICE_DEREGISTERED',
  message:
    'This computer has been de-registered by an administrator. Local offline data must be wiped.',
};

function clientOf(request: FastifyRequest): 'web' | 'desktop' {
  return request.headers[CLIENT_HEADER] === 'desktop' ? 'desktop' : 'web';
}

function desktopDeviceIdOf(request: FastifyRequest): string | null {
  if (clientOf(request) !== 'desktop') return null;
  const parsed = uuidField.safeParse(request.headers[DEVICE_ID_HEADER]);
  return parsed.success ? parsed.data : null;
}

async function isDesktopDeviceDeregistered(
  db: Database,
  deviceId: string | null,
): Promise<boolean> {
  if (!deviceId) return false;
  const [row] = await db
    .select({ status: devices.status })
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);
  return row?.status === 'deregistered';
}

export function registerAuthRoutes(app: FastifyInstance, options: AuthOptions) {
  const {
    db,
    mailer,
    publicUrl,
    sessionPolicy,
    throttlePolicy,
    resetPolicy,
    mfaPolicy,
    remoteAccess = {},
  } = options;
  const idleTimeoutMinutes = Math.round(sessionPolicy.idleTimeoutMs / 60_000);
  const lockoutMinutes = Math.round(throttlePolicy.lockoutMs / 60_000);
  const resetMinutes = Math.round(resetPolicy.ttlMs / 60_000);

  function toSessionInfo(
    user: AuthUser,
    expiresAt: Date,
    request?: FastifyRequest,
  ): SessionInfo {
    const channel = request ? requestAccessChannel(request, remoteAccess) : 'lan';
    return {
      user,
      expiresAt: expiresAt.toISOString(),
      idleTimeoutMinutes,
      accessChannel: channel,
      tunnelReadOnly: channel === 'cloudflare_tunnel',
    };
  }

  async function loadUser(userId: string) {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return user;
  }

  async function startSession(
    request: FastifyRequest,
    reply: FastifyReply,
    userId: string,
    client: 'web' | 'desktop',
  ): Promise<SessionInfo> {
    const user = await loadUser(userId);
    if (!user) throw new Error(`User ${userId} disappeared during sign-in`);
    const { token, expiresAt } = await createSession(
      db,
      {
        userId,
        client,
        deviceId: client === 'desktop' ? desktopDeviceIdOf(request) : null,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      },
      sessionPolicy,
    );
    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, expires: expiresAt });
    return toSessionInfo(toAuthUser(user), expiresAt, request);
  }

  /** Accepts any signed-in user, including one who still has to enrol in required MFA. */
  async function requireAnySession(request: FastifyRequest, reply: FastifyReply) {
    const internalMcpAuth = consumeInternalMcpAuth(request);
    if (internalMcpAuth) {
      request.auth = internalMcpAuth;
      return;
    }
    const result = await resolveSession(db, request.cookies[SESSION_COOKIE], sessionPolicy);
    if (result.status === 'active') {
      if (await isDesktopDeviceDeregistered(db, desktopDeviceIdOf(request))) {
        await revokeSession(db, result.sessionId, 'device-deregistered');
        reply.clearCookie(SESSION_COOKIE, cookieOptions);
        return sendError(reply, 403, DEVICE_DEREGISTERED_ERROR);
      }
      if (requestAccessChannel(request, remoteAccess) === 'cloudflare_tunnel') {
        const decision = await verifyAuditorTunnelAccess(db, request, result.user, remoteAccess);
        if (!decision.allowed) {
          reply.clearCookie(SESSION_COOKIE, cookieOptions);
          return sendError(reply, 403, { code: decision.code, message: decision.message });
        }
      }
      request.auth = {
        sessionId: result.sessionId,
        user: result.user,
        expiresAt: result.expiresAt,
      };
      return;
    }
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return result.status === 'expired'
      ? sendError(reply, 401, {
          code: 'SESSION_EXPIRED',
          message: 'Your session has expired. Please sign in again.',
        })
      : sendError(reply, 401, { code: 'UNAUTHENTICATED', message: 'Please sign in.' });
  }

  /** For application routes: also blocks users who must enrol in MFA first. */
  async function requireSession(request: FastifyRequest, reply: FastifyReply) {
    await requireAnySession(request, reply);
    if (reply.sent) return;
    if (request.auth!.user.mfaSetupRequired) {
      return sendError(reply, 403, {
        code: 'MFA_SETUP_REQUIRED',
        message: 'Your administrator requires two-step verification. Set it up to continue.',
      });
    }
  }

  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/auth/')) reply.header('cache-control', 'no-store');
  });

  app.post('/auth/login', async (request, reply) => {
    if (await isDesktopDeviceDeregistered(db, desktopDeviceIdOf(request))) {
      return sendError(reply, 403, DEVICE_DEREGISTERED_ERROR);
    }
    const parsed = loginBody.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Enter a valid email address and your password.',
      });
    }
    const { email, password } = parsed.data;
    const ipAddress = request.ip;
    const now = new Date();

    const decision = await checkLoginAllowed(db, email, ipAddress, throttlePolicy, now);
    if (!decision.allowed) {
      return decision.reason === 'account-locked'
        ? sendError(reply, 429, {
            code: 'ACCOUNT_LOCKED',
            message: `Too many failed sign-in attempts. Try again in ${lockoutMinutes} minutes.`,
          })
        : sendError(reply, 429, {
            code: 'RATE_LIMITED',
            message: 'Too many sign-in attempts from this network. Try again later.',
          });
    }

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const passwordMatches = user
      ? await verifyPassword(user.passwordHash, password)
      : await verifyAgainstDummy(password);

    if (!user || !passwordMatches || user.status === 'invited') {
      await recordLoginAttempt(db, { email, ipAddress, succeeded: false }, now);
      return sendError(reply, 401, {
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect email or password.',
      });
    }

    // Only revealed to someone who knows the password.
    if (user.status === 'disabled') {
      return sendError(reply, 403, {
        code: 'ACCOUNT_DISABLED',
        message: 'This account has been deactivated. Contact your administrator.',
      });
    }

    if (user.passwordResetRequired) {
      return sendError(reply, 403, {
        code: 'PASSWORD_RESET_REQUIRED',
        message:
          'Your administrator has asked you to set a new password. Use the link in your email, or choose "Forgot password?".',
      });
    }

    if (requestAccessChannel(request, remoteAccess) === 'cloudflare_tunnel') {
      const decision = await verifyAuditorTunnelAccess(
        db,
        request,
        { id: user.id, email: user.email, isOwner: user.isOwner },
        remoteAccess,
      );
      if (!decision.allowed) {
        return sendError(reply, 403, { code: decision.code, message: decision.message });
      }
    }

    if (user.mfaEnabledAt) {
      const challenge = await createChallenge(
        db,
        { userId: user.id, client: clientOf(request) },
        mfaPolicy,
        now,
      );
      const body: LoginResponse = {
        mfaRequired: true,
        challengeToken: challenge.token,
        expiresAt: challenge.expiresAt.toISOString(),
      };
      return reply.send(body);
    }

    await recordLoginAttempt(db, { email, ipAddress, succeeded: true }, now);
    const body: LoginResponse = {
      mfaRequired: false,
      session: await startSession(request, reply, user.id, clientOf(request)),
    };
    triggerDailyBackupOnLogin();
    return reply.send(body);
  });

  app.post('/auth/mfa/verify', async (request, reply) => {
    if (await isDesktopDeviceDeregistered(db, desktopDeviceIdOf(request))) {
      return sendError(reply, 403, DEVICE_DEREGISTERED_ERROR);
    }
    const parsed = mfaVerifyBody.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, {
        code: 'MFA_INVALID_CODE',
        message: 'Enter the 6-digit code from your authenticator app or a recovery code.',
      });
    }

    const outcome = await verifyChallenge(
      db,
      parsed.data.challengeToken,
      parsed.data.code,
      mfaPolicy,
    );
    if (outcome.status === 'expired') {
      return sendError(reply, 401, {
        code: 'MFA_CHALLENGE_EXPIRED',
        message: 'Your sign-in attempt has expired. Please sign in again.',
      });
    }
    if (outcome.status === 'invalid-code') {
      await recordLoginAttempt(db, {
        email: outcome.email,
        ipAddress: request.ip,
        succeeded: false,
      });
      return sendError(reply, 401, {
        code: 'MFA_INVALID_CODE',
        message: 'That code is not correct. Try again.',
      });
    }

    const user = await loadUser(outcome.userId);
    if (user && requestAccessChannel(request, remoteAccess) === 'cloudflare_tunnel') {
      const decision = await verifyAuditorTunnelAccess(
        db,
        request,
        { id: user.id, email: user.email, isOwner: user.isOwner },
        remoteAccess,
      );
      if (!decision.allowed) {
        return sendError(reply, 403, { code: decision.code, message: decision.message });
      }
    }
    await recordLoginAttempt(db, { email: user!.email, ipAddress: request.ip, succeeded: true });
    const session = await startSession(request, reply, outcome.userId, outcome.client);
    triggerDailyBackupOnLogin();
    return reply.send(session);
  });

  app.get('/auth/session', { preHandler: requireAnySession }, async (request) => {
    const { user, expiresAt } = request.auth!;
    return toSessionInfo(user, expiresAt, request);
  });

  app.post('/auth/logout', { preHandler: requireAnySession }, async (request, reply) => {
    await revokeSession(db, request.auth!.sessionId, 'logout');
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return reply.code(204).send();
  });

  app.post('/auth/logout-all', { preHandler: requireAnySession }, async (request, reply) => {
    await revokeAllSessions(db, request.auth!.user.id, 'logout-all');
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return reply.code(204).send();
  });

  app.post('/auth/mfa/setup', { preHandler: requireAnySession }, async (request, reply) => {
    const { user } = request.auth!;
    if (user.mfaEnabled) {
      return sendError(reply, 409, {
        code: 'MFA_ALREADY_ENABLED',
        message: 'Two-step verification is already turned on.',
      });
    }
    const { secret, otpauthUrl } = await startEnrolment(db, mfaPolicy.key, user.id, user.email);
    const body: MfaSetup = {
      secret,
      otpauthUrl,
      qrCode: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 200 }),
    };
    return body;
  });

  app.post('/auth/mfa/enable', { preHandler: requireAnySession }, async (request, reply) => {
    const parsed = mfaCodeBody.safeParse(request.body);
    const result = parsed.success
      ? await confirmEnrolment(db, mfaPolicy.key, request.auth!.user.id, parsed.data.code)
      : 'invalid-code';
    if (result === 'invalid-code') {
      return sendError(reply, 400, {
        code: 'MFA_INVALID_CODE',
        message: 'That code is not correct. Check the time on your phone and try again.',
      });
    }
    const body: MfaEnabled = { recoveryCodes: result };
    return body;
  });

  app.post('/auth/mfa/disable', { preHandler: requireAnySession }, async (request, reply) => {
    const parsed = passwordBody.safeParse(request.body);
    const user = await loadUser(request.auth!.user.id);
    if (
      !user ||
      !parsed.success ||
      !(await verifyPassword(user.passwordHash, parsed.data.password))
    ) {
      return sendError(reply, 401, {
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect password.',
      });
    }
    if (user.mfaRequired) {
      return sendError(reply, 403, {
        code: 'MFA_REQUIRED_BY_ADMIN',
        message: 'Your administrator requires two-step verification, so it cannot be turned off.',
      });
    }
    await disableMfa(db, user.id);
    return reply.code(204).send();
  });

  // Always answers 202 so the response never reveals whether an account exists.
  app.post('/auth/password-reset/request', async (request, reply) => {
    const parsed = resetRequestBody.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Enter a valid email address.',
      });
    }

    const [user] = await db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);

    if (user?.status === 'active') {
      const recent = await countRecentSelfServiceRequests(db, user.id);
      if (recent < resetPolicy.maxRequestsPerHour) {
        const token = await issueResetToken(db, user.id, resetPolicy.ttlMs);
        // Sent in the background so response time is the same for unknown emails.
        mailer
          .send(
            resetEmail({
              to: user.email,
              displayName: user.displayName,
              link: resetLink(publicUrl, token),
              validFor: `${resetMinutes} minutes`,
              forced: false,
            }),
          )
          .catch((error: unknown) =>
            request.log.error({ err: error }, 'Password reset email failed'),
          );
      }
    }

    return reply.code(202).send({ validForMinutes: resetMinutes });
  });

  app.post('/auth/password-reset/confirm', async (request, reply) => {
    const parsed = resetConfirmBody.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, { code: 'INVALID_RESET_TOKEN', message: INVALID_RESET_LINK });
    }
    const policyError = validatePasswordPolicy(parsed.data.password);
    if (policyError) {
      return sendError(reply, 400, { code: 'VALIDATION_FAILED', message: policyError });
    }

    const outcome = await completePasswordReset(
      db,
      parsed.data.token,
      parsed.data.password,
      request.ip,
    );
    if (outcome === 'invalid-token') {
      return sendError(reply, 400, { code: 'INVALID_RESET_TOKEN', message: INVALID_RESET_LINK });
    }
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return reply.code(204).send();
  });

  return { requireSession };
}
