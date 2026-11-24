import type { AccessChannel } from '@ledgerworks/core';

export const TUNNEL_HEADER = 'x-ledgerworks-tunnel';
export const TUNNEL_AUDITOR_VALUE = 'cloudflare-auditor';
export const AUDITOR_HOST_HEADER = 'x-ledgerworks-auditor-host';
export const CF_ACCESS_EMAIL_HEADER = 'cf-access-authenticated-user-email';
export const CF_ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

/**
 * Only session lifecycle mutations needed for sign-in, MFA verification, and sign-out
 * are allowed across the Cloudflare Auditor Tunnel. Every business/data/admin mutation is
 * rejected server-side with `403 TUNNEL_READ_ONLY`.
 */
export const SAFE_TUNNEL_MUTATION_PATHS = new Set<string>([
  '/auth/login',
  '/auth/mfa/verify',
  '/auth/logout',
  '/auth/logout-all',
]);

export type HeaderMap = Record<string, string | string[] | undefined>;

/** Extracts a single trimmed string value from an HTTP header map (case-insensitive). */
export function readHeader(headers: HeaderMap, name: string): string | null {
  const lower = name.toLowerCase();
  for (const [key, raw] of Object.entries(headers)) {
    if (key.toLowerCase() !== lower) continue;
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === 'string') {
      const trimmed = value.split(',')[0]?.trim();
      if (trimmed) return trimmed;
    }
  }
  return null;
}

/** Extracts a bare lowercase hostname from a hostname, host header, or URL. */
export function normalizeRemoteHostname(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  const schemeEnd = candidate.indexOf('://');
  if (schemeEnd >= 0) {
    candidate = candidate.slice(schemeEnd + 3);
    const atIndex = candidate.indexOf('@');
    const slashBeforeAt = candidate.indexOf('/');
    if (atIndex >= 0 && (slashBeforeAt < 0 || atIndex < slashBeforeAt)) {
      candidate = candidate.slice(atIndex + 1);
    }
  }

  const slash = candidate.search(/[/?#]/);
  if (slash >= 0) {
    candidate = candidate.slice(0, slash);
  }

  if (candidate.startsWith('[')) {
    const end = candidate.indexOf(']');
    candidate = end > 0 ? candidate.slice(0, end + 1) : candidate;
  } else {
    const colon = candidate.indexOf(':');
    if (colon >= 0) candidate = candidate.slice(0, colon);
  }

  const normalized = candidate.replace(/\.+$/, '').toLowerCase();
  return normalized || null;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64UrlUtf8(segment: string): string {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const clean = base64.replace(/=+$/, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(clean[i] ?? '');
    const c1 = BASE64_ALPHABET.indexOf(clean[i + 1] ?? '');
    const c2 = i + 2 < clean.length ? BASE64_ALPHABET.indexOf(clean[i + 2]!) : -1;
    const c3 = i + 3 < clean.length ? BASE64_ALPHABET.indexOf(clean[i + 3]!) : -1;
    if (c0 < 0 || c1 < 0 || (i + 2 < clean.length && c2 < 0) || (i + 3 < clean.length && c3 < 0)) {
      throw new Error('Invalid base64url character');
    }
    bytes.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) bytes.push(((c1 & 0x0f) << 4) | (c2 >> 2));
    if (c3 >= 0) bytes.push(((c2 & 0x03) << 6) | c3);
  }
  const encoded = bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
  return decodeURIComponent(encoded);
}

/** Classifies whether an inbound HTTP request arrived over LAN, Tailscale, or Cloudflare Tunnel. */
export function resolveAccessChannel(params: {
  headers: HeaderMap;
  host?: string | null;
  tailscaleHost?: string | null;
  cloudflareAuditorHost?: string | null;
  trustProxyHeaders?: boolean;
}): AccessChannel {
  const trustProxy = params.trustProxyHeaders !== false;
  if (trustProxy) {
    const tunnelHeader = readHeader(params.headers, TUNNEL_HEADER)?.toLowerCase();
    if (tunnelHeader === TUNNEL_AUDITOR_VALUE) {
      return 'cloudflare_tunnel';
    }
  }

  const requestHost = normalizeRemoteHostname(
    params.host ??
      (trustProxy ? readHeader(params.headers, 'x-forwarded-host') : null) ??
      readHeader(params.headers, 'host'),
  );
  const auditorHost = normalizeRemoteHostname(params.cloudflareAuditorHost);
  if (requestHost && auditorHost && requestHost === auditorHost) {
    return 'cloudflare_tunnel';
  }

  const tsHost = normalizeRemoteHostname(params.tailscaleHost);
  if (requestHost && ((tsHost && requestHost === tsHost) || requestHost.endsWith('.ts.net'))) {
    return 'tailscale';
  }

  return 'lan';
}

/** Normalizes request URL paths (stripping query strings and any `/api` reverse-proxy prefix). */
export function normalizeTunnelPath(rawUrl: string): string {
  const withoutQuery = (rawUrl.split('?')[0] ?? rawUrl).trim() || '/';
  const withoutApi =
    withoutQuery === '/api'
      ? '/'
      : withoutQuery.startsWith('/api/')
        ? withoutQuery.slice(4)
        : withoutQuery;
  return withoutApi.length > 1 ? withoutApi.replace(/\/+$/, '') : withoutApi;
}

/**
 * Returns true if an HTTP request is permitted across the Cloudflare Auditor Tunnel.
 * All read methods (`GET`, `HEAD`, `OPTIONS`) and explicit auth session lifecycle routes
 * pass; every other mutation is denied.
 */
export function isTunnelMutationAllowed(method: string, rawUrl: string): boolean {
  const upper = method.trim().toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') {
    return true;
  }
  return SAFE_TUNNEL_MUTATION_PATHS.has(normalizeTunnelPath(rawUrl));
}

export type AuditorTunnelDecision =
  | { allowed: true }
  | { allowed: false; code: 'TUNNEL_ACCESS_DENIED'; message: string };

/**
 * External auditor tunnel access is limited strictly to active non-owner users whose every
 * active company membership holds the read-only `auditor` role.
 */
export function evaluateExternalAuditorAccess(params: {
  isOwner: boolean;
  companyRoles: readonly string[];
  userEmail: string;
  cfAccessEmail?: string | null;
  requireCfAccessIdentity?: boolean;
}): AuditorTunnelDecision {
  if (params.isOwner || params.companyRoles.length === 0) {
    return {
      allowed: false,
      code: 'TUNNEL_ACCESS_DENIED',
      message:
        'External auditor tunnel access is restricted to read-only auditor accounts. Sign in via your office LAN or Tailscale address.',
    };
  }

  const allAuditor = params.companyRoles.every((role) => role === 'auditor');
  if (!allAuditor) {
    return {
      allowed: false,
      code: 'TUNNEL_ACCESS_DENIED',
      message:
        'External auditor tunnel access is restricted to users with strictly read-only auditor roles. Sign in via your office LAN or Tailscale address.',
    };
  }

  const cfEmail = params.cfAccessEmail?.trim().toLowerCase();
  if (params.requireCfAccessIdentity && !cfEmail) {
    return {
      allowed: false,
      code: 'TUNNEL_ACCESS_DENIED',
      message: 'Cloudflare Access identity header is required on the external auditor tunnel.',
    };
  }

  if (cfEmail && cfEmail !== params.userEmail.trim().toLowerCase()) {
    return {
      allowed: false,
      code: 'TUNNEL_ACCESS_DENIED',
      message:
        'Your Cloudflare Access identity does not match the LedgerWorks auditor account you entered.',
    };
  }

  return { allowed: true };
}

export interface CloudflareAccessJwtClaims {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
}

/**
 * Decodes claims from a Cloudflare Access `Cf-Access-Jwt-Assertion` token and validates
 * audience/issuer/expiry claims when configured.
 */
export function inspectCloudflareAccessJwt(
  token: string,
  options: {
    expectedAudience?: string;
    expectedTeamDomain?: string;
    nowSeconds?: number;
  } = {},
): { valid: true; claims: CloudflareAccessJwtClaims } | { valid: false; reason: string } {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) {
    return { valid: false, reason: 'Malformed Cloudflare Access JWT assertion.' };
  }

  let claims: CloudflareAccessJwtClaims;
  try {
    const json = decodeBase64UrlUtf8(parts[1]);
    claims = JSON.parse(json) as CloudflareAccessJwtClaims;
  } catch {
    return { valid: false, reason: 'Unreadable Cloudflare Access JWT payload.' };
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof claims.exp === 'number' && claims.exp <= now) {
    return { valid: false, reason: 'Cloudflare Access assertion has expired.' };
  }

  if (options.expectedAudience) {
    const audiences = Array.isArray(claims.aud)
      ? claims.aud
      : typeof claims.aud === 'string'
        ? [claims.aud]
        : [];
    if (!audiences.includes(options.expectedAudience)) {
      return { valid: false, reason: 'Cloudflare Access audience tag mismatch.' };
    }
  }

  if (options.expectedTeamDomain) {
    const expectedIss = `https://${normalizeRemoteHostname(options.expectedTeamDomain)}`;
    const actualIss = claims.iss?.replace(/\/+$/, '').toLowerCase();
    if (!actualIss || actualIss !== expectedIss) {
      return { valid: false, reason: 'Cloudflare Access team domain mismatch.' };
    }
  }

  return { valid: true, claims };
}
