import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { desc, sql } from 'drizzle-orm';
import { z } from 'zod';
import { backupRuns, uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  BACKUP_RUN_KINDS,
  BACKUP_RUN_STATUSES,
  evaluateBackupHealth,
  type BackupRunRecord,
  type BackupS3BucketLive,
  type BackupStatusResponse,
} from '@ledgerworks/domain';
import type { Database } from '../services';

export interface BackupRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
  s3Bucket: string;
  s3Endpoint: string;
  inspectS3Bucket?: () => Promise<BackupS3BucketLive>;
}

const OWNER_ONLY: ApiErrorBody = {
  code: 'FORBIDDEN',
  message: 'Only the group owner can view or verify server backup status.',
};

const nullableText = z.string().max(1000).nullable().optional();
const nullableBytes = z.number().int().min(0).nullable().optional();

export const backupRunRecordInputSchema = z.object({
  id: z.uuid().optional(),
  runKind: z.enum(BACKUP_RUN_KINDS),
  status: z.enum(BACKUP_RUN_STATUSES),
  startedAt: z.string().nullable().optional(),
  finishedAt: z.string().nullable().optional(),
  durationMs: z.number().int().min(0).nullable().optional(),
  stanza: z.string().min(1).max(100).default('ledgerworks'),
  pgbackrestLabel: nullableText,
  backupSizeBytes: nullableBytes,
  repoSizeBytes: nullableBytes,
  walStartLsn: nullableText,
  walStopLsn: nullableText,
  pitrEarliestAt: nullableText,
  pitrLatestAt: nullableText,
  s3Synced: z.boolean().default(false),
  s3Bucket: nullableText,
  s3Endpoint: nullableText,
  s3ObjectCount: z.number().int().min(0).nullable().optional(),
  s3SizeBytes: nullableBytes,
  resticSynced: z.boolean().default(false),
  resticSnapshotId: nullableText,
  resticRepo: nullableText,
  stagingRestored: z.boolean().default(false),
  stagingTarget: nullableText,
  verifiedRecordCheck: nullableText,
  errorMessage: nullableText,
  details: z.record(z.string(), z.unknown()).nullable().optional(),
  triggeredBy: z.uuid().nullable().optional(),
});

function parseDateOrUndefined(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function mapRunRow(row: typeof backupRuns.$inferSelect): BackupRunRecord {
  return {
    id: row.id,
    runKind: row.runKind,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    durationMs: row.durationMs,
    stanza: row.stanza,
    pgbackrestLabel: row.pgbackrestLabel,
    backupSizeBytes: row.backupSizeBytes,
    repoSizeBytes: row.repoSizeBytes,
    walStartLsn: row.walStartLsn,
    walStopLsn: row.walStopLsn,
    pitrEarliestAt: row.pitrEarliestAt ? row.pitrEarliestAt.toISOString() : null,
    pitrLatestAt: row.pitrLatestAt ? row.pitrLatestAt.toISOString() : null,
    s3Synced: row.s3Synced,
    s3Bucket: row.s3Bucket,
    s3Endpoint: row.s3Endpoint,
    s3ObjectCount: row.s3ObjectCount,
    s3SizeBytes: row.s3SizeBytes,
    resticSynced: row.resticSynced,
    resticSnapshotId: row.resticSnapshotId,
    resticRepo: row.resticRepo,
    stagingRestored: row.stagingRestored,
    stagingTarget: row.stagingTarget,
    verifiedRecordCheck: row.verifiedRecordCheck,
    errorMessage: row.errorMessage,
  };
}

/** Inserts or updates one backup / verify / staging-restore telemetry row. */
export async function recordBackupRunInDb(db: Database, rawInput: unknown): Promise<BackupRunRecord> {
  const input = backupRunRecordInputSchema.parse(rawInput);
  const id = input.id ?? uuidv7();
  const startedAt = parseDateOrUndefined(input.startedAt) ?? new Date();
  const finishedAt = parseDateOrUndefined(input.finishedAt);

  const [row] = await db
    .insert(backupRuns)
    .values({
      id,
      runKind: input.runKind,
      status: input.status,
      startedAt,
      finishedAt,
      durationMs: input.durationMs ?? null,
      stanza: input.stanza,
      pgbackrestLabel: input.pgbackrestLabel ?? null,
      backupSizeBytes: input.backupSizeBytes ?? null,
      repoSizeBytes: input.repoSizeBytes ?? null,
      walStartLsn: input.walStartLsn ?? null,
      walStopLsn: input.walStopLsn ?? null,
      pitrEarliestAt: parseDateOrUndefined(input.pitrEarliestAt),
      pitrLatestAt: parseDateOrUndefined(input.pitrLatestAt),
      s3Synced: input.s3Synced,
      s3Bucket: input.s3Bucket ?? null,
      s3Endpoint: input.s3Endpoint ?? null,
      s3ObjectCount: input.s3ObjectCount ?? null,
      s3SizeBytes: input.s3SizeBytes ?? null,
      resticSynced: input.resticSynced,
      resticSnapshotId: input.resticSnapshotId ?? null,
      resticRepo: input.resticRepo ?? null,
      stagingRestored: input.stagingRestored,
      stagingTarget: input.stagingTarget ?? null,
      verifiedRecordCheck: input.verifiedRecordCheck ?? null,
      errorMessage: input.errorMessage ?? null,
      details: input.details ?? null,
      triggeredBy: input.triggeredBy ?? null,
    })
    .onConflictDoUpdate({
      target: backupRuns.id,
      set: {
        status: input.status,
        finishedAt,
        durationMs: input.durationMs ?? null,
        pgbackrestLabel: input.pgbackrestLabel ?? null,
        backupSizeBytes: input.backupSizeBytes ?? null,
        repoSizeBytes: input.repoSizeBytes ?? null,
        walStartLsn: input.walStartLsn ?? null,
        walStopLsn: input.walStopLsn ?? null,
        pitrEarliestAt: parseDateOrUndefined(input.pitrEarliestAt),
        pitrLatestAt: parseDateOrUndefined(input.pitrLatestAt),
        s3Synced: input.s3Synced,
        s3Bucket: input.s3Bucket ?? null,
        s3Endpoint: input.s3Endpoint ?? null,
        s3ObjectCount: input.s3ObjectCount ?? null,
        s3SizeBytes: input.s3SizeBytes ?? null,
        resticSynced: input.resticSynced,
        resticSnapshotId: input.resticSnapshotId ?? null,
        resticRepo: input.resticRepo ?? null,
        stagingRestored: input.stagingRestored,
        stagingTarget: input.stagingTarget ?? null,
        verifiedRecordCheck: input.verifiedRecordCheck ?? null,
        errorMessage: input.errorMessage ?? null,
        details: input.details ?? null,
      },
    })
    .returning();

  return mapRunRow(row!);
}

export async function loadBackupStatus(
  db: Database,
  inspectS3Live: () => Promise<BackupS3BucketLive>,
): Promise<BackupStatusResponse> {
  const [rows, s3BucketLive] = await Promise.all([
    db.select().from(backupRuns).orderBy(desc(backupRuns.startedAt)).limit(50),
    inspectS3Live(),
  ]);
  return evaluateBackupHealth({
    runs: rows.map(mapRunRow),
    s3BucketLive,
  });
}

async function readPostgresArchiverState(db: Database): Promise<{
  archiveMode: string | null;
  walLevel: string | null;
  archivedCount: number;
  failedCount: number;
}> {
  try {
    const res = await db.execute(sql`
      select
        current_setting('archive_mode', true) as archive_mode,
        current_setting('wal_level', true) as wal_level,
        (select archived_count::int from pg_stat_archiver limit 1) as archived_count,
        (select failed_count::int from pg_stat_archiver limit 1) as failed_count
    `);
    const row = (res.rows ?? [])[0] as
      | {
          archive_mode: string | null;
          wal_level: string | null;
          archived_count: number | null;
          failed_count: number | null;
        }
      | undefined;
    return {
      archiveMode: row?.archive_mode ?? null,
      walLevel: row?.wal_level ?? null,
      archivedCount: Number(row?.archived_count ?? 0),
      failedCount: Number(row?.failed_count ?? 0),
    };
  } catch {
    return { archiveMode: null, walLevel: null, archivedCount: 0, failedCount: 0 };
  }
}

export function registerBackupRoutes(app: FastifyInstance, options: BackupRouteOptions) {
  const { db, requireSession, s3Bucket, s3Endpoint } = options;
  const inspectS3Live =
    options.inspectS3Bucket ??
    (async (): Promise<BackupS3BucketLive> => ({
      bucket: s3Bucket,
      endpoint: s3Endpoint,
      reachable: false,
      objectCount: null,
      totalBytes: null,
    }));

  app.get('/admin/backups', { preHandler: requireSession }, async (request, reply) => {
    if (!request.auth!.user.isOwner) {
      return reply.code(403).send(OWNER_ONLY);
    }
    return loadBackupStatus(db, inspectS3Live);
  });

  app.post('/admin/backups/verify', { preHandler: requireSession }, async (request, reply) => {
    if (!request.auth!.user.isOwner) {
      return reply.code(403).send(OWNER_ONLY);
    }
    const started = new Date();
    const [s3BucketLive, archiver] = await Promise.all([
      inspectS3Live(),
      readPostgresArchiverState(db),
    ]);
    const finished = new Date();
    const archiveOk = archiver.archiveMode === 'on' && archiver.walLevel === 'replica';
    const passed = s3BucketLive.reachable && archiveOk;
    await recordBackupRunInDb(db, {
      runKind: 'verify',
      status: passed ? 'succeeded' : 'failed',
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
      durationMs: Math.max(1, finished.getTime() - started.getTime()),
      s3Synced: s3BucketLive.reachable && (s3BucketLive.objectCount ?? 0) > 0,
      s3Bucket: s3BucketLive.bucket,
      s3Endpoint: s3BucketLive.endpoint,
      s3ObjectCount: s3BucketLive.objectCount,
      s3SizeBytes: s3BucketLive.totalBytes,
      verifiedRecordCheck: `wal_level=${archiver.walLevel ?? 'unknown'} archive_mode=${archiver.archiveMode ?? 'unknown'} archived=${archiver.archivedCount}`,
      errorMessage: passed
        ? null
        : !archiveOk
          ? `PostgreSQL archiving not active (wal_level=${archiver.walLevel ?? 'unknown'}, archive_mode=${archiver.archiveMode ?? 'unknown'})`
          : `S3 backup bucket ${s3BucketLive.bucket} is unreachable`,
      triggeredBy: request.auth!.user.id,
    });
    return loadBackupStatus(db, inspectS3Live);
  });
}
