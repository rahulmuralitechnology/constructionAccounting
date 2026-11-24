import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { devices, users } from '@ledgerworks/db';
import {
  DEVICE_ID_HEADER,
  DEVICE_NAME_HEADER,
  DEVICE_PLATFORM_HEADER,
  DEVICE_TOKEN_HEADER,
  type ApiErrorBody,
} from '@ledgerworks/core';
import { normalizeNumberPrefix, validateNumberPrefix, type DeviceInfo } from '@ledgerworks/domain';
import type { Database } from '../services';
import { hashToken } from '../auth/sessions';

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

export function registerDeviceRoutes(app: FastifyInstance, options: DeviceRouteOptions) {
  const { db, requireSession } = options;

  async function requireOwner(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth!.user.isOwner) {
      return sendError(reply, 403, {
        code: 'FORBIDDEN',
        message: 'Only the owner can manage devices.',
      });
    }
  }
  const ownerOnly = { preHandler: [requireSession, requireOwner] };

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
      lastSeenAt: device.lastSeenAt.toISOString(),
    }));
  }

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

  app.get('/devices', ownerOnly, async () => loadDevices());

  app.post('/devices/:id/approve', ownerOnly, async (request, reply) => {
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
        return exists
          ? sendError(reply, 409, { code: 'CONFLICT', message: 'This device is already approved.' })
          : sendError(reply, 404, NOT_FOUND);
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

  app.post('/devices/:id/revoke', ownerOnly, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, NOT_FOUND);
    // The prefix stays reserved so numbers already issued on the device remain unique.
    const [updated] = await db
      .update(devices)
      .set({ status: 'revoked', revokedAt: new Date() })
      .where(eq(devices.id, params.data.id))
      .returning({ id: devices.id });
    if (!updated) return sendError(reply, 404, NOT_FOUND);
    const [device] = await loadDevices([params.data.id]);
    return device;
  });
}
