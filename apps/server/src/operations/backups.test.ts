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
  it('[SEC-006] [evidence:unit_test] blocks non-owners with 403 and allows owners to inspect backup status', async () => {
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

  it('blocks non-owners and validates branch names for Git restore routes', async () => {
    let activeUser = NON_OWNER;
    const triggerRestore = vi.fn(
      async ({ branch, mode }: { branch: string; mode: 'db' | 'full' }) => ({
        statusCode: 202,
        body: { ok: true, status: 'started' as const, branch, mode },
      }),
    );
    const listBranches = vi.fn(async () => ({
      available: true,
      remote: 'origin',
      branches: [
        {
          branch: 'backup/2026-12-26_13-22-52',
          commit: '4672d6ce0b20d8b80e5e3ce431adc4016116d3d0',
          dateKey: '2026-12-26',
          timeKey: '13-22-52',
        },
      ],
      lastGitBackup: null,
      restoreState: null,
      restoreInFlight: false,
    }));

    const app = Fastify({ logger: false });
    registerBackupRoutes(app, {
      db: {} as unknown as Parameters<typeof registerBackupRoutes>[1]['db'],
      s3Bucket: 'ledgerworks-backups',
      s3Endpoint: 'http://storage:8333',
      gitBackupControl: { listBranches, triggerRestore },
      requireSession: async (request) => {
        request.auth = { user: activeUser, sessionId: 'sess-1' } as never;
      },
    });

    const listForbidden = await app.inject({ method: 'GET', url: '/admin/backups/git-branches' });
    expect(listForbidden.statusCode).toBe(403);

    const restoreForbidden = await app.inject({
      method: 'POST',
      url: '/admin/backups/restore-git',
      payload: { branch: 'backup/2026-12-26_13-22-52', mode: 'db' },
    });
    expect(restoreForbidden.statusCode).toBe(403);

    activeUser = OWNER;
    const listOk = await app.inject({ method: 'GET', url: '/admin/backups/git-branches' });
    expect(listOk.statusCode).toBe(200);
    expect(listOk.json().branches).toHaveLength(1);

    const badBranch1 = await app.inject({
      method: 'POST',
      url: '/admin/backups/restore-git',
      payload: { branch: 'production', mode: 'db' },
    });
    expect(badBranch1.statusCode).toBe(400);

    const badBranch2 = await app.inject({
      method: 'POST',
      url: '/admin/backups/restore-git',
      payload: { branch: '../bad', mode: 'db' },
    });
    expect(badBranch2.statusCode).toBe(400);
    expect(triggerRestore).not.toHaveBeenCalled();

    const triggerOk = await app.inject({
      method: 'POST',
      url: '/admin/backups/restore-git',
      payload: { branch: 'backup/2026-12-26_13-22-52', mode: 'full' },
    });
    expect(triggerOk.statusCode).toBe(202);
    expect(triggerOk.json()).toEqual({
      ok: true,
      status: 'started',
      branch: 'backup/2026-12-26_13-22-52',
      mode: 'full',
    });
    expect(triggerRestore).toHaveBeenCalledWith({
      branch: 'backup/2026-12-26_13-22-52',
      mode: 'full',
    });

    await app.close();
  });
});
