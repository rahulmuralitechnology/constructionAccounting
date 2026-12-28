import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { companies, companyMembers } from '@ledgerworks/db';
import type { AccessChannel, ApiErrorBody, RemoteAccessConfigStatus } from '@ledgerworks/core';
import {
  CF_ACCESS_EMAIL_HEADER,
  CF_ACCESS_JWT_HEADER,
  evaluateExternalAuditorAccess,
  inspectCloudflareAccessJwt,
  isTunnelMutationAllowed,
  normalizeRemoteHostname,
  readHeader,
  resolveAccessChannel,
  type AuditorTunnelDecision,
} from '@ledgerworks/domain';
import type { Database } from '../services';

export interface RemoteAccessOptions {
  tailscaleHost?: string;
  cloudflareAuditorHost?: string;
  trustProxy?: boolean;
  cloudflareAccessTeamDomain?: string;
  cloudflareAccessAud?: string;
  cloudflareAccessRequired?: boolean;
}

const TUNNEL_READ_ONLY_BODY: ApiErrorBody = {
  code: 'TUNNEL_READ_ONLY',
  message:
    'External auditor tunnel access is read-only. Changes must be made on the office or Tailscale network.',
};

/** Resolves whether a request came via LAN, Tailscale HTTPS, or Cloudflare Auditor Tunnel. */
export function requestAccessChannel(
  request: FastifyRequest,
  options: RemoteAccessOptions = {},
): AccessChannel {
  return resolveAccessChannel({
    headers: request.headers,
    host: request.hostname,
    tailscaleHost: options.tailscaleHost,
    cloudflareAuditorHost: options.cloudflareAuditorHost,
    trustProxyHeaders: options.trustProxy ?? false,
  });
}

/**
 * Verifies that an account connecting across the Cloudflare Auditor Tunnel is a non-owner
 * external auditor and satisfies any configured Cloudflare Access identity assertions.
 */
export async function verifyAuditorTunnelAccess(
  db: Database,
  request: FastifyRequest,
  user: { id: string; email: string; isOwner: boolean },
  options: RemoteAccessOptions = {},
): Promise<AuditorTunnelDecision> {
  const cfEmailHeader = readHeader(request.headers, CF_ACCESS_EMAIL_HEADER);
  const cfJwtHeader = readHeader(request.headers, CF_ACCESS_JWT_HEADER);

  let effectiveCfEmail = cfEmailHeader;
  if (cfJwtHeader || (options.cloudflareAccessRequired && options.cloudflareAccessAud)) {
    if (!cfJwtHeader) {
      return {
        allowed: false,
        code: 'TUNNEL_ACCESS_DENIED',
        message: 'Cloudflare Access token is missing on the external auditor tunnel.',
      };
    }
    const inspected = inspectCloudflareAccessJwt(cfJwtHeader, {
      expectedAudience: options.cloudflareAccessAud,
      expectedTeamDomain: options.cloudflareAccessTeamDomain,
    });
    if (!inspected.valid) {
      return {
        allowed: false,
        code: 'TUNNEL_ACCESS_DENIED',
        message: inspected.reason,
      };
    }
    effectiveCfEmail = effectiveCfEmail ?? inspected.claims.email ?? null;
  }

  const memberships = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(and(eq(companyMembers.userId, user.id), eq(companies.status, 'active')));

  return evaluateExternalAuditorAccess({
    isOwner: user.isOwner,
    companyRoles: memberships.map((m) => m.role),
    userEmail: user.email,
    cfAccessEmail: effectiveCfEmail,
    requireCfAccessIdentity: Boolean(options.cloudflareAccessRequired),
  });
}

/**
 * Registers a top-level `onRequest` hook rejecting every mutating HTTP call received over
 * the Cloudflare Auditor Tunnel (except session login, MFA verify, and logout).
 */
export function registerRemoteAccessEnforcement(
  app: FastifyInstance,
  options: RemoteAccessOptions = {},
) {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const channel = requestAccessChannel(request, options);
    if (channel !== 'cloudflare_tunnel') return;

    if (!isTunnelMutationAllowed(request.method, request.url)) {
      return reply.code(403).send(TUNNEL_READ_ONLY_BODY);
    }
  });
}

export function registerRemoteAccessRoutes(
  app: FastifyInstance,
  options: {
    requireSession: preHandlerHookHandler;
    publicUrl: string;
    remoteAccess: RemoteAccessOptions;
  },
) {
  app.get(
    '/admin/remote-access',
    { preHandler: options.requireSession },
    async (request, reply) => {
      if (!request.auth!.user.isOwner) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'Only the group owner can inspect remote access configuration.',
        } satisfies ApiErrorBody);
      }

      const channel = requestAccessChannel(request, options.remoteAccess);
      const body: RemoteAccessConfigStatus = {
        currentChannel: channel,
        readOnly: channel === 'cloudflare_tunnel',
        lanHost:
          normalizeRemoteHostname(options.publicUrl) ??
          normalizeRemoteHostname(request.hostname) ??
          'localhost',
        tailscaleHost:
          normalizeRemoteHostname(options.remoteAccess.tailscaleHost) ?? 'ledgerworks-ts.localhost',
        cloudflareAuditorHost:
          normalizeRemoteHostname(options.remoteAccess.cloudflareAuditorHost) ?? 'audit.localhost',
        cloudflareAccessEnforced: Boolean(options.remoteAccess.cloudflareAccessRequired),
      };
      return body;
    },
  );
}
