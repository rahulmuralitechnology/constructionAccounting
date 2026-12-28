import { describe, expect, it } from 'vitest';
import { TUNNEL_AUDITOR_VALUE, TUNNEL_HEADER } from '@ledgerworks/domain';
import { buildApp } from '../app';

describe('Cloudflare Auditor Tunnel read-only enforcement (F8.06)', () => {
  it('[SEC-005] [evidence:unit_test] blocks non-auth mutations with 403 TUNNEL_READ_ONLY when arriving over the auditor tunnel', async () => {
    const app = buildApp({
      healthChecks: { db: async () => {} },
      trustProxy: true,
      remoteAccess: {
        tailscaleHost: 'ledgerworks-ts.localhost',
        cloudflareAuditorHost: 'audit.localhost',
      },
    });

    const healthOverTunnel = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { host: 'audit.localhost', [TUNNEL_HEADER]: TUNNEL_AUDITOR_VALUE },
    });
    expect(healthOverTunnel.statusCode).toBe(200);

    for (const [method, url] of [
      ['POST', '/c/company-1/vouchers'],
      ['PUT', '/c/company-1/bills/bill-1'],
      ['PATCH', '/c/company-1/projects/proj-1'],
      ['DELETE', '/c/company-1/parties/party-1'],
      ['POST', '/companies'],
      ['POST', '/backups/run'],
      ['POST', '/auth/password-reset/request'],
    ] as const) {
      const blocked = await app.inject({
        method,
        url,
        headers: { host: 'audit.localhost', [TUNNEL_HEADER]: TUNNEL_AUDITOR_VALUE },
      });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json()).toMatchObject({ code: 'TUNNEL_READ_ONLY' });
    }

    // Read-only hook must still let /auth/login reach route handlers (404 here since auth isn't wired in health-only app).
    const loginPassthrough = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { host: 'audit.localhost', [TUNNEL_HEADER]: TUNNEL_AUDITOR_VALUE },
    });
    expect(loginPassthrough.statusCode).not.toBe(403);

    await app.close();
  });

  it('ignores spoofed tunnel headers when trustProxy is disabled and permits Tailscale hosts normally', async () => {
    const app = buildApp({
      healthChecks: { db: async () => {} },
      trustProxy: false,
      remoteAccess: {
        tailscaleHost: 'ledgerworks-ts.localhost',
        cloudflareAuditorHost: 'audit.localhost',
      },
    });

    const tailscalePost = await app.inject({
      method: 'POST',
      url: '/c/company-1/vouchers',
      headers: {
        host: 'ledgerworks-ts.localhost:8443',
        [TUNNEL_HEADER]: TUNNEL_AUDITOR_VALUE,
      },
    });
    // Not blocked by tunnel read-only middleware because proxy header is untrusted and host is Tailscale.
    expect(tailscalePost.statusCode).toBe(404);

    await app.close();
  });
});
