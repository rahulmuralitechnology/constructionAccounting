import { describe, expect, it } from 'vitest';
import {
  evaluateBackupHealth,
  formatByteSize,
  formatDurationMs,
  type BackupRunRecord,
} from './backup';

function sampleRun(overrides: Partial<BackupRunRecord> = {}): BackupRunRecord {
  return {
    id: 'run-1',
    runKind: 'full',
    status: 'succeeded',
    startedAt: '2026-11-21T02:00:00.000Z',
    finishedAt: '2026-11-21T02:00:12.000Z',
    durationMs: 12_000,
    stanza: 'ledgerworks',
    pgbackrestLabel: '20261121-020000F',
    backupSizeBytes: 52_428_800,
    repoSizeBytes: 18_874_368,
    walStartLsn: '0/5000028',
    walStopLsn: '0/5000100',
    pitrEarliestAt: '2026-11-21T02:00:00.000Z',
    pitrLatestAt: '2026-11-21T02:00:12.000Z',
    s3Synced: true,
    s3Bucket: 'ledgerworks-backups',
    s3Endpoint: 'http://storage:8333',
    s3ObjectCount: 24,
    s3SizeBytes: 19_500_000,
    resticSynced: true,
    resticSnapshotId: 'a1b2c3d4',
    resticRepo: '/var/lib/restic-offsite',
    stagingRestored: false,
    stagingTarget: null,
    verifiedRecordCheck: null,
    errorMessage: null,
    ...overrides,
  };
}

describe('backup domain evaluator', () => {
  const s3Live = {
    bucket: 'ledgerworks-backups',
    endpoint: 'http://storage:8333',
    reachable: true,
    objectCount: 24,
    totalBytes: 19_500_000,
  };

  it('reports not_configured when no backups exist', () => {
    const result = evaluateBackupHealth({
      runs: [],
      s3BucketLive: { ...s3Live, objectCount: 0, totalBytes: 0 },
      now: new Date('2026-11-21T05:00:00.000Z'),
    });
    expect(result.overallStatus).toBe('not_configured');
    expect(result.lastSuccessfulBackup).toBeNull();
    expect(result.tiers).toHaveLength(3);
  });

  it('reports healthy across all three tiers when recent full, S3 copy, and restic snapshot succeeded', () => {
    const restoreRun = sampleRun({
      id: 'run-2',
      runKind: 'staging_restore',
      startedAt: '2026-11-21T03:00:00.000Z',
      finishedAt: '2026-11-21T03:00:18.000Z',
      s3Synced: false,
      resticSynced: false,
      stagingRestored: true,
      stagingTarget: '2026-11-21 02:00:12+00',
      verifiedRecordCheck: 'company PERF-01 present',
    });
    const result = evaluateBackupHealth({
      runs: [sampleRun(), restoreRun],
      s3BucketLive: s3Live,
      now: new Date('2026-11-21T10:00:00.000Z'),
    });
    expect(result.overallStatus).toBe('healthy');
    expect(result.lastSuccessfulBackup?.pgbackrestLabel).toBe('20261121-020000F');
    expect(result.lastStagingRestore?.id).toBe('run-2');
    expect(result.pitrWindow).toEqual({
      earliestAt: '2026-11-21T02:00:00.000Z',
      latestAt: '2026-11-21T02:00:12.000Z',
    });
    expect(result.tiers.every((tier) => tier.status === 'healthy')).toBe(true);
  });

  it('flags overdue when last successful backup exceeds maxRpoHours', () => {
    const result = evaluateBackupHealth({
      runs: [sampleRun()],
      s3BucketLive: s3Live,
      now: new Date('2026-11-22T06:00:00.000Z'),
      maxRpoHours: 26,
    });
    expect(result.overallStatus).toBe('overdue');
  });

  it('flags failed when an archive run failed more recently than the last success', () => {
    const failedRun = sampleRun({
      id: 'run-fail',
      status: 'failed',
      startedAt: '2026-11-21T04:00:00.000Z',
      finishedAt: '2026-11-21T04:00:05.000Z',
      s3Synced: false,
      resticSynced: false,
      errorMessage: 'pgbackrest check timed out',
    });
    const result = evaluateBackupHealth({
      runs: [sampleRun(), failedRun],
      s3BucketLive: s3Live,
      now: new Date('2026-11-21T05:00:00.000Z'),
    });
    expect(result.overallStatus).toBe('failed');
    expect(result.latestFailure?.id).toBe('run-fail');
  });

  it('warns when primary backup succeeded without offsite restic snapshot', () => {
    const result = evaluateBackupHealth({
      runs: [sampleRun({ resticSynced: false, resticSnapshotId: null })],
      s3BucketLive: s3Live,
      now: new Date('2026-11-21T05:00:00.000Z'),
    });
    expect(result.overallStatus).toBe('warning');
    expect(result.tiers.find((t) => t.key === 'restic_offsite')?.status).toBe('warning');
  });

  it('formats byte sizes and durations clearly', () => {
    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(50 * 1024 * 1024)).toBe('50.0 MiB');
    expect(formatByteSize(null)).toBe('—');
    expect(formatDurationMs(450)).toBe('450 ms');
    expect(formatDurationMs(12_300)).toBe('12.3 s');
    expect(formatDurationMs(95_000)).toBe('1m 35s');
  });
});
