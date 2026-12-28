import { createHmac, generateKeyPairSync, sign as cryptoSign, type KeyObject } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TUNNEL_AUDITOR_VALUE, TUNNEL_HEADER } from '@ledgerworks/domain';
import { buildApp } from '../app';
import {
  clearCloudflareJwksCache,
  verifyCloudflareAccessJwtSignature,
  type CloudflareJwk,
} from './remote-access';

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signAsymmetricJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: KeyObject,
  alg: 'RS256' | 'ES256',
): string {
  const signingInput = `${toBase64Url(JSON.stringify(header))}.${toBase64Url(JSON.stringify(payload))}`;
  const sig = cryptoSign(
    'sha256',
    Buffer.from(signingInput, 'utf8'),
    alg === 'ES256' ? { key: privateKey, dsaEncoding: 'ieee-p1363' } : privateKey,
  );
  return `${signingInput}.${toBase64Url(sig)}`;
}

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

describe('Cloudflare Access JWT signature verification (LW-SEC-001)', () => {
  const teamDomain = 'example.cloudflareaccess.com';
  const rsaA = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rsaB = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ecA = generateKeyPairSync('ec', { namedCurve: 'P-256' });

  const rsaJwkA: CloudflareJwk = {
    ...(rsaA.publicKey.export({ format: 'jwk' }) as CloudflareJwk),
    kid: 'rsa-kid-1',
    use: 'sig',
  };
  const ecJwkA: CloudflareJwk = {
    ...(ecA.publicKey.export({ format: 'jwk' }) as CloudflareJwk),
    kid: 'ec-kid-1',
    use: 'sig',
  };

  const payload = {
    email: 'auditor@example.com',
    aud: ['aud-tag-1'],
    iss: `https://${teamDomain}`,
    exp: Math.floor(Date.now() / 1000) + 300,
  };

  beforeEach(() => {
    clearCloudflareJwksCache();
  });

  it('[SEC-005] [evidence:unit_test] accepts valid RS256 and ES256 signatures from JWKS', async () => {
    const fetchJwks = vi.fn(async () => [rsaJwkA, ecJwkA]);

    const rsToken = signAsymmetricJwt(
      { alg: 'RS256', kid: 'rsa-kid-1', typ: 'JWT' },
      payload,
      rsaA.privateKey,
      'RS256',
    );
    expect(await verifyCloudflareAccessJwtSignature(rsToken, { teamDomain, fetchJwks })).toEqual({
      valid: true,
    });

    const esToken = signAsymmetricJwt(
      { alg: 'ES256', kid: 'ec-kid-1', typ: 'JWT' },
      payload,
      ecA.privateKey,
      'ES256',
    );
    expect(await verifyCloudflareAccessJwtSignature(esToken, { teamDomain, fetchJwks })).toEqual({
      valid: true,
    });
  });

  it('[SEC-005] [evidence:unit_test] rejects tampered payloads and tokens signed by an untrusted key', async () => {
    const fetchJwks = vi.fn(async () => [rsaJwkA]);

    const valid = signAsymmetricJwt(
      { alg: 'RS256', kid: 'rsa-kid-1', typ: 'JWT' },
      payload,
      rsaA.privateKey,
      'RS256',
    );
    const [hdr, , sig] = valid.split('.');
    const tampered = `${hdr}.${toBase64Url(JSON.stringify({ ...payload, email: 'admin@example.com' }))}.${sig}`;
    expect(
      (await verifyCloudflareAccessJwtSignature(tampered, { teamDomain, fetchJwks })).valid,
    ).toBe(false);

    const forged = signAsymmetricJwt(
      { alg: 'RS256', kid: 'rsa-kid-1', typ: 'JWT' },
      payload,
      rsaB.privateKey,
      'RS256',
    );
    expect(
      (await verifyCloudflareAccessJwtSignature(forged, { teamDomain, fetchJwks })).valid,
    ).toBe(false);
  });

  it('[SEC-005] [evidence:unit_test] rejects alg=none and alg=HS256 tokens', async () => {
    const fetchJwks = vi.fn(async () => [rsaJwkA]);

    const noneToken = `${toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${toBase64Url(JSON.stringify(payload))}.`;
    expect(
      (await verifyCloudflareAccessJwtSignature(noneToken, { teamDomain, fetchJwks })).valid,
    ).toBe(false);

    const hsInput = `${toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${toBase64Url(JSON.stringify(payload))}`;
    const hsSig = createHmac('sha256', 'secret').update(hsInput).digest('base64url');
    expect(
      (await verifyCloudflareAccessJwtSignature(`${hsInput}.${hsSig}`, { teamDomain, fetchJwks }))
        .valid,
    ).toBe(false);
    expect(fetchJwks).not.toHaveBeenCalled();
  });

  it('[SEC-005] [evidence:unit_test] refreshes JWKS once on unknown kid and rejects if still absent', async () => {
    const fetchJwks = vi.fn(async () => [rsaJwkA]);
    const token = signAsymmetricJwt(
      { alg: 'RS256', kid: 'missing-kid', typ: 'JWT' },
      payload,
      rsaA.privateKey,
      'RS256',
    );

    const res = await verifyCloudflareAccessJwtSignature(token, { teamDomain, fetchJwks });
    expect(res.valid).toBe(false);
    expect(fetchJwks).toHaveBeenCalledTimes(2);
  });
});
