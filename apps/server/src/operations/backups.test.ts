import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@ledgerworks/core';
import { backupRunRecordInputSchema, registerBackupRoutes } from './backups';

const NON_OWNER: AuthUser = {
  id: '019a0000-0000-7000-8000-000000000002',
  email: 'acct@example.com',
  displayName: 'Accountant',
  isOwner: false,
  mfaEnabled: false,
  mfaSetupRequired: false,
};

const OWNER: AuthUser = {
  ...NON_OWNER,
  id: '019a0000-0000-7000-8000-000000000001',
  isOwner: true,
};

describe('backup operations routes', () => {
  it('blocks non-owners with 403 and allows owners to inspect backup status', async () => {
    let activeUser = NON_OWNER;
    const fakeDb = {
      select: vi.fn(() => ({
        from: () => ({
          orderBy: () => ({
            limit: async () => [],
          }),
        }),
      })),
    } as unknown as Parameters<typeof registerBackupRoutes>[1]['db'];

    const app = Fastify({ logger: false });
    registerBackupRoutes(app, {
      db: fakeDb,
      s3Bucket: 'ledgerworks-backups',
      s3Endpoint: 'http://storage:8333',
      inspectS3Bucket: async () => ({
        bucket: 'ledgerworks-backups',
        endpoint: 'http://storage:8333',
        reachable: true,
        objectCount: 12,
        totalBytes: 4096,
      }),
      requireSession: async (request) => {
        request.auth = { user: activeUser, sessionId: 'sess-1' } as never;
      },
    });

    const forbidden = await app.inject({ method: 'GET', url: '/admin/backups' });
    expect(forbidden.statusCode).toBe(403);

    const verifyForbidden = await app.inject({ method: 'POST', url: '/admin/backups/verify' });
    expect(verifyForbidden.statusCode).toBe(403);

    activeUser = OWNER;
    const ok = await app.inject({ method: 'GET', url: '/admin/backups' });
    expect(ok.statusCode).toBe(200);
    const body = ok.json();
    expect(body.overallStatus).toBe('not_configured');
    expect(body.s3BucketLive.reachable).toBe(true);
    expect(body.tiers).toHaveLength(3);

    await app.close();
  });

  it('validates record-backup payloads strictly', () => {
    const valid = backupRunRecordInputSchema.parse({
      runKind: 'full',
      status: 'succeeded',
      pgbackrestLabel: '20261121-104500F',
      s3Synced: true,
      resticSynced: true,
    });
    expect(valid.stanza).toBe('ledgerworks');
    expect(() =>
      backupRunRecordInputSchema.parse({ runKind: 'unknown', status: 'succeeded' }),
    ).toThrow();
  });
});
