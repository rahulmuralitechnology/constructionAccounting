import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { companies, companyMembers, devices, offlineSettings, users } from '@ledgerworks/db';
import {
  DEVICE_ID_HEADER,
  DEVICE_NAME_HEADER,
  DEVICE_PLATFORM_HEADER,
  DEVICE_TOKEN_HEADER,
  type ApiErrorBody,
} from '@ledgerworks/core';
import {
  DEFAULT_OFFLINE_LIMITS,
  isDeviceWipeRequired,
  normalizeNumberPrefix,
  normalizeOfflineTimeLimits,
  validateNumberPrefix,
  validateOfflineTimeLimits,
  type DeviceCheckResponse,
  type DeviceInfo,
  type OfflineTimeLimits,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { hashToken, revokeDeviceSessions } from '../auth/sessions';

export interface DeviceRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
}

const deviceHeaders = z.object({
  [DEVICE_ID_HEADER]: z.uuid(),
  [DEVICE_TOKEN_HEADER]: z.string().regex(/^[\w-]{43}$/),
  [DEVICE_NAME_HEADER]: z.string().min(1).max(300).optional(),
  [DEVICE_PLATFORM_HEADER]: z.string().min(1).max(50).optional(),
});
const idParams = z.object({ id: z.uuid() });
const approveBody = z.object({ numberPrefix: z.string().max(20) });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Device not found.' };
const DEVICE_DEREGISTERED: ApiErrorBody = {
  code: 'DEVICE_DEREGISTERED',
  message:
    'This computer has been de-registered by an administrator. Local offline data must be wiped.',
};

function sendError(reply: FastifyReply, status: number, body: ApiErrorBody) {
  return reply.code(status).send(body);
}

function decodeName(value: string | undefined): string {
  try {
    return value ? decodeURIComponent(value).slice(0, 100) : 'Unnamed computer';
  } catch {
    return 'Unnamed computer';
  }
}

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const requester = alias(users, 'requester');

export async function loadOfflineTimeLimits(db: Database): Promise<OfflineTimeLimits> {
  const [row] = await db.select().from(offlineSettings).where(eq(offlineSettings.id, 1));
  if (!row) return { ...DEFAULT_OFFLINE_LIMITS };
  return normalizeOfflineTimeLimits({
    reminderDays: row.reminderDays,
    postingBlockedDays: row.postingBlockedDays,
    readOnlyDays: row.readOnlyDays,
  });
}

async function canManageDevices(db: Database, userId: string, isOwner: boolean): Promise<boolean> {
  if (isOwner) return true;
  const rows = await db
    .select({ companyId: companyMembers.companyId })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(
      and(
        eq(companyMembers.userId, userId),
        eq(companyMembers.role, 'company_admin'),
        eq(companies.status, 'active'),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export function registerDeviceRoutes(app: FastifyInstance, options: DeviceRouteOptions) {
  const { db, requireSession } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth!.user.isOwner) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'Only the owner can manage offline settings.',
      });
    }
  }

  async function requireDeviceAdmin(request: FastifyRequest, reply: FastifyReply) {
    const { id, isOwner } = request.auth!.user;
    if (!(await canManageDevices(db, id, isOwner))) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'Only an administrator can manage devices.',
      });
    }
  }

  const ownerOnly = { preHandler: [requireSession, requireOwner] };
  const deviceAdminOnly = { preHandler: [requireSession, requireDeviceAdmin] };

  async function loadDevices(ids?: string[]): Promise<DeviceInfo[]> {
    const rows = await db
      .select({ device: devices, requestedByName: requester.displayName })
      .from(devices)
      .leftJoin(requester, eq(requester.id, devices.requestedBy))
      .where(ids ? inArray(devices.id, ids) : undefined)
      .orderBy(desc(devices.requestedAt));
    return rows.map(({ device, requestedByName }) => ({
      id: device.id,
      name: device.name,
      platform: device.platform,
      status: device.status,
      numberPrefix: device.numberPrefix,
      requestedByName,
      requestedAt: device.requestedAt.toISOString(),
      approvedAt: device.approvedAt?.toISOString() ?? null,
      deregisteredAt: device.deregisteredAt?.toISOString() ?? null,
      wipedAt: device.wipedAt?.toISOString() ?? null,
      lastSeenAt: device.lastSeenAt.toISOString(),
    }));
  }

  /**
   * Device-authenticated startup and reconnect check (no user session cookie required).
   * Lets Electron immediately detect de-registration and wipe local offline data before sign-in.
   */
  app.post('/devices/check', async (request, reply) => {
    const headers = deviceHeaders.safeParse(request.headers);
    if (!headers.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Only the LedgerWorks desktop app can check device registration.',
      });
    }
    const id = headers.data[DEVICE_ID_HEADER];
    const tokenHash = hashToken(headers.data[DEVICE_TOKEN_HEADER]);
    const now = new Date();

    const [existing] = await db.select().from(devices).where(eq(devices.id, id));
    if (!existing) {
      const response: DeviceCheckResponse = {
        status: 'unregistered',
        wipeRequired: false,
        device: null,
      };
      return reply.header('cache-control', 'no-store').send(response);
    }
    if (!sameHash(existing.tokenHash, tokenHash)) {
      return sendError(reply, 409, {
        code: 'CONFLICT',
        message: 'This device ID belongs to another installation.',
      });
    }

    await db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, id));
    const [device] = await loadDevices([id]);
    const response: DeviceCheckResponse = {
      status: existing.status,
      wipeRequired: isDeviceWipeRequired(existing.status),
      device: device ?? null,
    };
    return reply.header('cache-control', 'no-store').send(response);
  });

  /**
   * Called by the desktop main process right after wiping its local encrypted SQLite database
   * for a de-registered device, using the old installation's device credentials before rotating.
   */
  app.post('/devices/ack-wipe', async (request, reply) => {
    const headers = deviceHeaders.safeParse(request.headers);
    if (!headers.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Only the LedgerWorks desktop app can acknowledge a remote wipe.',
      });
    }
    const id = headers.data[DEVICE_ID_HEADER];
    const tokenHash = hashToken(headers.data[DEVICE_TOKEN_HEADER]);
    const now = new Date();

    const [existing] = await db.select().from(devices).where(eq(devices.id, id));
    if (!existing) return sendError(reply, 404, NOT_FOUND);
    if (!sameHash(existing.tokenHash, tokenHash)) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'This device ID belongs to another installation.',
      });
    }

    const wipedAt = existing.wipedAt ?? now;
    await db.update(devices).set({ wipedAt, lastSeenAt: now }).where(eq(devices.id, id));
    return reply.header('cache-control', 'no-store').send({ wipedAt: wipedAt.toISOString() });
  });

  /**
   * Called by the desktop app after sign-in. A new installation is recorded as waiting for
   * approval; a known one only refreshes its name and last-seen time.
   */
  app.post('/devices/register', { preHandler: requireSession }, async (request, reply) => {
    const headers = deviceHeaders.safeParse(request.headers);
    if (!headers.success) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: 'Only the LedgerWorks desktop app can register a device.',
      });
    }
    const id = headers.data[DEVICE_ID_HEADER];
    const tokenHash = hashToken(headers.data[DEVICE_TOKEN_HEADER]);
    const name = decodeName(headers.data[DEVICE_NAME_HEADER]);
    const platform = headers.data[DEVICE_PLATFORM_HEADER] ?? 'unknown';
    const now = new Date();

    const [existing] = await db.select().from(devices).where(eq(devices.id, id));
    if (existing && !sameHash(existing.tokenHash, tokenHash)) {
      return sendError(reply, 409, {
        code: 'CONFLICT',
        message: 'This device ID belongs to another installation.',
      });
    }
    if (existing?.status === 'deregistered') {
      return sendError(reply, 403, DEVICE_DEREGISTERED);
    }
    if (existing) {
      await db.update(devices).set({ name, platform, lastSeenAt: now }).where(eq(devices.id, id));
    } else {
      await db
        .insert(devices)
        .values({ id, tokenHash, name, platform, requestedBy: request.auth!.user.id })
        .onConflictDoNothing();
    }
    const [device] = await loadDevices([id]);
    return reply.code(existing ? 200 : 201).send(device);
  });

  app.get('/devices', deviceAdminOnly, async () => loadDevices());

  app.get('/devices/settings', deviceAdminOnly, async () => loadOfflineTimeLimits(db));

  app.put('/devices/settings', ownerOnly, async (request, reply) => {
    const fieldErrors = validateOfflineTimeLimits(request.body);
    if (Object.keys(fieldErrors).length > 0) {
      const firstError = Object.values(fieldErrors)[0] ?? 'Check the offline time thresholds.';
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: firstError,
        fieldErrors,
      });
    }
    const valid = request.body as OfflineTimeLimits;
    const now = new Date();
    await db
      .insert(offlineSettings)
      .values({
        id: 1,
        reminderDays: valid.reminderDays,
        postingBlockedDays: valid.postingBlockedDays,
        readOnlyDays: valid.readOnlyDays,
        updatedBy: request.auth!.user.id,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: offlineSettings.id,
        set: {
          reminderDays: valid.reminderDays,
          postingBlockedDays: valid.postingBlockedDays,
          readOnlyDays: valid.readOnlyDays,
          updatedBy: request.auth!.user.id,
          updatedAt: now,
        },
      });
    return loadOfflineTimeLimits(db);
  });

  app.post('/devices/:id/approve', deviceAdminOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    const body = approveBody.safeParse(request.body);
    const numberPrefix = normalizeNumberPrefix(body.success ? body.data.numberPrefix : '');
    const problem = validateNumberPrefix(numberPrefix);
    if (problem) {
      return sendError(reply, 400, {
        code: 'VALIDATION_FAILED',
        message: problem,
        fieldErrors: { numberPrefix: problem },
      });
    }
    try {
      const [updated] = await db
        .update(devices)
        .set({
          status: 'approved',
          numberPrefix,
          approvedBy: request.auth!.user.id,
          approvedAt: new Date(),
          revokedAt: null,
        })
        .where(and(eq(devices.id, params.data.id), inArray(devices.status, ['pending', 'revoked'])))
        .returning({ id: devices.id });
      if (!updated) {
        const [exists] = await loadDevices([params.data.id]);
        if (!exists) return sendError(reply, 404, NOT_FOUND);
        return sendError(reply, 409, {
          code: 'CONFLICT',
          message:
            exists.status === 'deregistered'
              ? 'This device has been de-registered and must re-register after wiping.'
              : 'This device is already approved.',
        });
      }
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
      const message = 'Another device already uses this prefix.';
      return sendError(reply, 409, {
        code: 'CONFLICT',
        message,
        fieldErrors: { numberPrefix: message },
      });
    }
    const [device] = await loadDevices([params.data.id]);
    return device;
  });

  app.post('/devices/:id/revoke', deviceAdminOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    // The prefix stays reserved so numbers already issued on the device remain unique.
    const [updated] = await db
      .update(devices)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(
        and(
          eq(devices.id, params.data.id),
          inArray(devices.status, ['pending', 'approved', 'revoked']),
        ),
      )
      .returning({ id: devices.id });
    if (!updated) {
      const [exists] = await loadDevices([params.data.id]);
      if (!exists) return sendError(reply, 404, NOT_FOUND);
      return sendError(reply, 409, {
        code: 'CONFLICT',
        message: 'This device has already been de-registered.',
      });
    }
    const [device] = await loadDevices([params.data.id]);
    return device;
  });

  app.post('/devices/:id/deregister', deviceAdminOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    const now = new Date();
    const [existing] = await db.select().from(devices).where(eq(devices.id, params.data.id));
    if (!existing) return sendError(reply, 404, NOT_FOUND);

    // Keep numberPrefix reserved so historical offline voucher numbers stay globally unique.
    if (existing.status !== 'deregistered') {
      await db
        .update(devices)
        .set({
          status: 'deregistered',
          deregisteredBy: request.auth!.user.id,
          deregisteredAt: now,
        })
        .where(eq(devices.id, params.data.id));
    }
    await revokeDeviceSessions(db, params.data.id, 'device-deregistered', now);
    const [device] = await loadDevices([params.data.id]);
    return device;
  });
}
