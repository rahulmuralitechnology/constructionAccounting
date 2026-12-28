import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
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

export interface CloudflareJwk extends Record<string, unknown> {
  kty?: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
}

export type JwksFetcher = (teamDomain: string) => Promise<CloudflareJwk[]>;

export interface RemoteAccessOptions {
  tailscaleHost?: string;
  cloudflareAuditorHost?: string;
  trustProxy?: boolean;
  cloudflareAccessTeamDomain?: string;
  cloudflareAccessAud?: string;
  cloudflareAccessRequired?: boolean;
  /** Optional JWKS loader override (used for deterministic offline security testing). */
  fetchJwks?: JwksFetcher;
}

const JWKS_CACHE_TTL_MS = 5 * 60_000;
const jwksCache = new Map<string, { keys: CloudflareJwk[]; fetchedAt: number }>();

const ALLOWED_JWT_ALGS: Record<
  string,
  { hash: 'sha256' | 'sha384' | 'sha512'; kty: 'RSA' | 'EC'; ieeeP1363?: boolean }
> = {
  RS256: { hash: 'sha256', kty: 'RSA' },
  RS384: { hash: 'sha384', kty: 'RSA' },
  RS512: { hash: 'sha512', kty: 'RSA' },
  ES256: { hash: 'sha256', kty: 'EC', ieeeP1363: true },
  ES384: { hash: 'sha384', kty: 'EC', ieeeP1363: true },
};

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function decodeBase64UrlBytes(segment: string): Buffer | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(padded, 'base64');
  } catch {
    return null;
  }
}

async function fetchCloudflareAccessJwks(teamDomain: string): Promise<CloudflareJwk[]> {
  const normalized = normalizeRemoteHostname(teamDomain);
  if (!normalized) {
    throw new Error('Invalid Cloudflare Access team domain.');
  }
  const res = await fetch(`https://${normalized}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access JWKS (HTTP ${res.status}).`);
  }
  const body = (await res.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) {
    throw new Error('Malformed Cloudflare Access JWKS response.');
  }
  return body.keys as CloudflareJwk[];
}

async function loadJwks(
  teamDomain: string,
  fetcher: JwksFetcher,
  forceRefresh = false,
): Promise<CloudflareJwk[]> {
  const key = normalizeRemoteHostname(teamDomain) ?? teamDomain.toLowerCase();
  const cached = jwksCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }
  const keys = await fetcher(key);
  jwksCache.set(key, { keys, fetchedAt: Date.now() });
  return keys;
}

/**
 * Cryptographically verifies a Cloudflare Access JWT signature against the team domain's JWKS
 * using Node built-in `node:crypto` (LW-SEC-001, CWE-347). Rejects `none`, HMAC, and unknown algorithms.
 */
export async function verifyCloudflareAccessJwtSignature(
  token: string,
  options: {
    teamDomain: string;
    fetchJwks?: JwksFetcher;
  },
): Promise<{ valid: true } | { valid: false; reason: string }> {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return { valid: false, reason: 'Malformed Cloudflare Access JWT assertion.' };
  }
  const header = decodeBase64UrlJson(parts[0]);
  if (!header) {
    return { valid: false, reason: 'Unreadable Cloudflare Access JWT header.' };
  }
  const alg = typeof header.alg === 'string' ? header.alg : '';
  const algSpec = ALLOWED_JWT_ALGS[alg];
  if (!algSpec) {
    return {
      valid: false,
      reason: `Unsupported Cloudflare Access JWT algorithm: ${alg || 'missing'}.`,
    };
  }
  const kid = typeof header.kid === 'string' && header.kid.trim() ? header.kid.trim() : null;
  const signature = decodeBase64UrlBytes(parts[2]);
  if (!signature || signature.length === 0) {
    return { valid: false, reason: 'Invalid Cloudflare Access JWT signature encoding.' };
  }

  const fetcher = options.fetchJwks ?? fetchCloudflareAccessJwks;
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');

  let keys: CloudflareJwk[];
  try {
    keys = await loadJwks(options.teamDomain, fetcher, false);
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'Unable to load Cloudflare Access JWKS.',
    };
  }

  const matchKeys = (list: CloudflareJwk[]) =>
    list.filter(
      (jwk) =>
        jwk.kty === algSpec.kty &&
        (jwk.use === undefined || jwk.use === 'sig') &&
        (kid === null || jwk.kid === kid),
    );

  let candidates = matchKeys(keys);
  // Perform at most one cache-miss refresh to handle Cloudflare key rotation.
  if (kid !== null && candidates.length === 0) {
    try {
      keys = await loadJwks(options.teamDomain, fetcher, true);
    } catch (err) {
      return {
        valid: false,
        reason: err instanceof Error ? err.message : 'Unable to refresh Cloudflare Access JWKS.',
      };
    }
    candidates = matchKeys(keys);
  }

  if (candidates.length === 0) {
    return { valid: false, reason: 'Cloudflare Access signing key not found in JWKS.' };
  }

  for (const jwk of candidates) {
    try {
      const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
      const ok = cryptoVerify(
        algSpec.hash,
        signingInput,
        algSpec.ieeeP1363 ? { key: publicKey, dsaEncoding: 'ieee-p1363' } : publicKey,
        signature,
      );
      if (ok) return { valid: true };
    } catch {
      // Try next matching candidate key.
    }
  }

  return { valid: false, reason: 'Cloudflare Access JWT signature verification failed.' };
}

/** Clears cached Cloudflare Access JWKS entries (intended for tests). */
export function clearCloudflareJwksCache() {
  jwksCache.clear();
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
    if (options.cloudflareAccessRequired && !options.cloudflareAccessTeamDomain) {
      return {
        allowed: false,
        code: 'TUNNEL_ACCESS_DENIED',
        message: 'Cloudflare Access team domain is required to verify JWT signatures.',
      };
    }
    if (options.cloudflareAccessTeamDomain) {
      const sigCheck = await verifyCloudflareAccessJwtSignature(cfJwtHeader, {
        teamDomain: options.cloudflareAccessTeamDomain,
        fetchJwks: options.fetchJwks,
      });
      if (!sigCheck.valid) {
        return {
          allowed: false,
          code: 'TUNNEL_ACCESS_DENIED',
          message: sigCheck.reason,
        };
      }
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
