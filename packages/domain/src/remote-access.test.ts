import { describe, expect, it } from 'vitest';
import {
  CF_ACCESS_EMAIL_HEADER,
  evaluateExternalAuditorAccess,
  inspectCloudflareAccessJwt,
  isTunnelMutationAllowed,
  normalizeRemoteHostname,
  resolveAccessChannel,
  TUNNEL_AUDITOR_VALUE,
  TUNNEL_HEADER,
} from './remote-access';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64Url(text: string): string {
  const bytes = Array.from(unescape(encodeURIComponent(text)), (ch) => ch.charCodeAt(0));
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64[b0 >> 2]!;
    out += B64[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)]!;
    out += b1 === undefined ? '' : B64[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)]!;
    out += b2 === undefined ? '' : B64[b2 & 0x3f]!;
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_');
}

describe('remote-access domain rules', () => {
  it('normalizes hostnames, URLs, and ports cleanly', () => {
    expect(normalizeRemoteHostname('https://ledger.tail1234.ts.net:8443/path')).toBe(
      'ledger.tail1234.ts.net',
    );
    expect(normalizeRemoteHostname('audit.localhost:8443')).toBe('audit.localhost');
    expect(normalizeRemoteHostname('[::1]:8443')).toBe('[::1]');
    expect(normalizeRemoteHostname('')).toBeNull();
  });

  it('classifies LAN, Tailscale, and Cloudflare Auditor Tunnel requests', () => {
    expect(
      resolveAccessChannel({
        headers: { host: 'audit.localhost:8443', [TUNNEL_HEADER]: TUNNEL_AUDITOR_VALUE },
        tailscaleHost: 'ledgerworks-ts.localhost',
        cloudflareAuditorHost: 'audit.localhost',
      }),
    ).toBe('cloudflare_tunnel');

    expect(
      resolveAccessChannel({
        headers: { host: 'ledgerworks-ts.localhost:8443', [TUNNEL_HEADER]: TUNNEL_AUDITOR_VALUE },
        tailscaleHost: 'ledgerworks-ts.localhost',
        cloudflareAuditorHost: 'audit.localhost',
        trustProxyHeaders: false,
      }),
    ).toBe('tailscale');

    expect(
      resolveAccessChannel({
        headers: { host: 'ledger.tail90a1.ts.net' },
        tailscaleHost: '',
        cloudflareAuditorHost: 'audit.localhost',
      }),
    ).toBe('tailscale');

    expect(
      resolveAccessChannel({
        headers: { host: 'ledgerworks.office:8443' },
        tailscaleHost: 'ledgerworks-ts.localhost',
        cloudflareAuditorHost: 'audit.localhost',
      }),
    ).toBe('lan');
  });

  it('allows only read requests and session auth lifecycle mutations over Cloudflare Tunnel', () => {
    expect(isTunnelMutationAllowed('GET', '/c/comp-1/trial-balance')).toBe(true);
    expect(isTunnelMutationAllowed('GET', '/api/c/comp-1/exports/pdf')).toBe(true);
    expect(isTunnelMutationAllowed('HEAD', '/health')).toBe(true);
    expect(isTunnelMutationAllowed('POST', '/auth/login')).toBe(true);
    expect(isTunnelMutationAllowed('POST', '/api/auth/mfa/verify')).toBe(true);
    expect(isTunnelMutationAllowed('POST', '/auth/logout')).toBe(true);

    expect(isTunnelMutationAllowed('POST', '/c/comp-1/vouchers')).toBe(false);
    expect(isTunnelMutationAllowed('PUT', '/c/comp-1/bills/123')).toBe(false);
    expect(isTunnelMutationAllowed('PATCH', '/c/comp-1/projects/1')).toBe(false);
    expect(isTunnelMutationAllowed('DELETE', '/c/comp-1/parties/1')).toBe(false);
    expect(isTunnelMutationAllowed('POST', '/companies')).toBe(false);
    expect(isTunnelMutationAllowed('POST', '/auth/password-reset/request')).toBe(false);
    expect(isTunnelMutationAllowed('POST', '/auth/mfa/setup')).toBe(false);
    expect(isTunnelMutationAllowed('POST', '/backups/run')).toBe(false);
  });

  it('restricts external read-only tunnel logins to assigned non-owner accounts with matching Cloudflare Access identity', () => {
    expect(
      evaluateExternalAuditorAccess({
        isOwner: false,
        companyRoles: ['accountant'],
        userEmail: 'auditor@firm.in',
        cfAccessEmail: 'auditor@firm.in',
      }),
    ).toEqual({ allowed: true });

    const ownerDenied = evaluateExternalAuditorAccess({
      isOwner: true,
      companyRoles: ['accountant'],
      userEmail: 'owner@firm.in',
    });
    expect(ownerDenied.allowed).toBe(false);

    const noCompanyDenied = evaluateExternalAuditorAccess({
      isOwner: false,
      companyRoles: [],
      userEmail: 'staff@firm.in',
    });
    expect(noCompanyDenied.allowed).toBe(false);

    const cfMismatchDenied = evaluateExternalAuditorAccess({
      isOwner: false,
      companyRoles: ['accountant'],
      userEmail: 'auditor@firm.in',
      cfAccessEmail: 'other@firm.in',
    });
    expect(cfMismatchDenied.allowed).toBe(false);

    const cfMissingDenied = evaluateExternalAuditorAccess({
      isOwner: false,
      companyRoles: ['accountant'],
      userEmail: 'auditor@firm.in',
      requireCfAccessIdentity: true,
    });
    expect(cfMissingDenied.allowed).toBe(false);
  });

  it('validates Cloudflare Access JWT claims when present', () => {
    const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = encodeBase64Url(
      JSON.stringify({
        email: 'auditor@firm.in',
        aud: ['tag-123'],
        iss: 'https://company.cloudflareaccess.com',
        exp: 2_000_000_000,
      }),
    );
    const token = `${header}.${payload}.sig`;

    const ok = inspectCloudflareAccessJwt(token, {
      expectedAudience: 'tag-123',
      expectedTeamDomain: 'company.cloudflareaccess.com',
      nowSeconds: 1_700_000_000,
    });
    expect(ok).toEqual({
      valid: true,
      claims: expect.objectContaining({ email: 'auditor@firm.in' }),
    });

    const expired = inspectCloudflareAccessJwt(token, { nowSeconds: 2_000_000_001 });
    expect(expired).toMatchObject({ valid: false });

    const wrongAud = inspectCloudflareAccessJwt(token, {
      expectedAudience: 'wrong-tag',
      nowSeconds: 1_700_000_000,
    });
    expect(wrongAud).toMatchObject({ valid: false });
    expect(CF_ACCESS_EMAIL_HEADER).toBe('cf-access-authenticated-user-email');
  });
});
