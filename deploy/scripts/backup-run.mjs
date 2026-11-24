import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import {
  composeExec,
  loadDeployEnv,
  recordBackupRun,
  resolveComposeFiles,
} from './backup-lib.mjs';

const { values } = parseArgs({
  options: {
    type: { type: 'string', default: 'full' },
    mode: { type: 'string' },
    'skip-record': { type: 'boolean', default: false },
  },
});

const backupType = values.type;
if (!['full', 'diff', 'incr'].includes(backupType)) {
  console.error(`Unsupported --type=${backupType}. Use full, diff, or incr.`);
  process.exit(1);
}

const env = loadDeployEnv();
const composeFiles = resolveComposeFiles(values.mode);

const pgUser = env.POSTGRES_USER ?? 'ledgerworks';
const pgDb = env.POSTGRES_DB ?? 'ledgerworks';
const s3Bucket = env.S3_BUCKET ?? 'ledgerworks-attachments';
const backupS3Bucket = env.BACKUP_S3_BUCKET ?? 'ledgerworks-backups';
const s3Endpoint = 'http://storage:8333';
const resticRepo = env.RESTIC_REPOSITORY ?? '/var/lib/restic-offsite';
const encryptionKey = env.BACKUP_ENCRYPTION_KEY;
if (!encryptionKey || encryptionKey === 'change-me') {
  console.error('BACKUP_ENCRYPTION_KEY must be set in deploy/.env');
  process.exit(1);
}

const rcloneEnv = {
  RCLONE_CONFIG_LW_TYPE: 's3',
  RCLONE_CONFIG_LW_PROVIDER: 'Other',
  RCLONE_CONFIG_LW_ENDPOINT: s3Endpoint,
  RCLONE_CONFIG_LW_REGION: env.S3_REGION ?? 'us-east-1',
  RCLONE_CONFIG_LW_ENV_AUTH: 'false',
  RCLONE_CONFIG_LW_ACCESS_KEY_ID: env.S3_ACCESS_KEY ?? '',
  RCLONE_CONFIG_LW_SECRET_ACCESS_KEY: env.S3_SECRET_KEY ?? '',
  RCLONE_CONFIG_LW_FORCE_PATH_STYLE: 'true',
};

const resticEnv = {
  RESTIC_REPOSITORY: resticRepo,
  RESTIC_PASSWORD: encryptionKey,
};

const startedAt = new Date();
const runId = randomUUID();

const telemetry = {
  id: runId,
  runKind: backupType,
  status: 'failed',
  startedAt: startedAt.toISOString(),
  finishedAt: null,
  durationMs: null,
  stanza: 'ledgerworks',
  pgbackrestLabel: null,
  backupSizeBytes: null,
  repoSizeBytes: null,
  walStartLsn: null,
  walStopLsn: null,
  pitrEarliestAt: null,
  pitrLatestAt: null,
  s3Synced: false,
  s3Bucket: backupS3Bucket,
  s3Endpoint,
  s3ObjectCount: null,
  s3SizeBytes: null,
  resticSynced: false,
  resticSnapshotId: null,
  resticRepo,
  stagingRestored: false,
  stagingTarget: null,
  verifiedRecordCheck: null,
  errorMessage: null,
};

try {
  // 1. pgBackRest stanza creation + PITR base backup + WAL flush & check
  composeExec(composeFiles, 'postgres', ['pgbackrest', '--stanza=ledgerworks', 'stanza-create'], {
    user: 'postgres',
  });
  composeExec(
    composeFiles,
    'postgres',
    ['pgbackrest', '--stanza=ledgerworks', `--type=${backupType}`, 'backup'],
    { user: 'postgres' },
  );
  composeExec(
    composeFiles,
    'postgres',
    ['psql', '-v', 'ON_ERROR_STOP=1', '-U', pgUser, '-d', pgDb, '-c', 'SELECT pg_switch_wal();'],
    { user: 'postgres' },
  );
  composeExec(composeFiles, 'postgres', ['pgbackrest', '--stanza=ledgerworks', 'check'], {
    user: 'postgres',
  });

  const infoRaw = composeExec(
    composeFiles,
    'postgres',
    ['pgbackrest', '--stanza=ledgerworks', 'info', '--output=json'],
    { user: 'postgres' },
  );
  const infoList = JSON.parse(infoRaw);
  const stanzaInfo = Array.isArray(infoList) ? infoList[0] : null;
  const backups = Array.isArray(stanzaInfo?.backup) ? stanzaInfo.backup : [];
  const earliestBackup = backups[0] ?? null;
  const latestBackup = backups.at(-1) ?? null;
  if (latestBackup) {
    telemetry.pgbackrestLabel = latestBackup.label ?? null;
    telemetry.backupSizeBytes = Number(latestBackup.info?.size ?? 0) || null;
    telemetry.repoSizeBytes = Number(latestBackup.info?.repository?.size ?? 0) || null;
    telemetry.walStartLsn = latestBackup.lsn?.start ?? null;
    telemetry.walStopLsn = latestBackup.lsn?.stop ?? null;
    const earliestSec = earliestBackup?.timestamp?.start ?? latestBackup.timestamp?.start;
    const latestSec = latestBackup.timestamp?.stop;
    if (earliestSec) telemetry.pitrEarliestAt = new Date(earliestSec * 1000).toISOString();
    if (latestSec) telemetry.pitrLatestAt = new Date(latestSec * 1000).toISOString();
  }

  // 2. Nightly SeaweedFS S3 (MinIO-compatible) mirror of pgBackRest repository + attachments
  composeExec(
    composeFiles,
    'postgres',
    ['rclone', 'sync', '/var/lib/pgbackrest', `lw:${backupS3Bucket}/pgbackrest`],
    { user: 'postgres', env: rcloneEnv },
  );
  composeExec(
    composeFiles,
    'postgres',
    ['rclone', 'sync', `lw:${s3Bucket}`, `lw:${backupS3Bucket}/attachments`],
    { user: 'postgres', env: rcloneEnv },
  );
  const s3SizeRaw = composeExec(
    composeFiles,
    'postgres',
    ['rclone', 'size', `lw:${backupS3Bucket}`, '--json'],
    { user: 'postgres', env: rcloneEnv },
  );
  const s3Size = JSON.parse(s3SizeRaw);
  telemetry.s3Synced = true;
  telemetry.s3ObjectCount = Number(s3Size.count ?? 0);
  telemetry.s3SizeBytes = Number(s3Size.bytes ?? 0);

  // 3. Encrypted offsite snapshot with restic
  composeExec(
    composeFiles,
    'postgres',
    [
      'sh',
      '-c',
      `set -eu
      mkdir -p /tmp/lw-offsite-stage/attachments
      rclone sync "lw:${s3Bucket}" /tmp/lw-offsite-stage/attachments
      restic snapshots >/dev/null 2>&1 || restic init
      restic backup /var/lib/pgbackrest /tmp/lw-offsite-stage/attachments >/dev/null
      rm -rf /tmp/lw-offsite-stage
      restic check --read-data-subset=5% >/dev/null
      restic snapshots --latest 1 --json`,
    ],
    { user: 'postgres', env: { ...rcloneEnv, ...resticEnv } },
  );
  const snapRaw = composeExec(
    composeFiles,
    'postgres',
    ['restic', 'snapshots', '--latest', '1', '--json'],
    { user: 'postgres', env: resticEnv },
  );
  const snapshots = JSON.parse(snapRaw);
  const latestSnap = Array.isArray(snapshots) ? snapshots.at(-1) : null;
  telemetry.resticSynced = true;
  telemetry.resticSnapshotId = latestSnap?.short_id ?? latestSnap?.id?.slice(0, 8) ?? null;

  const finishedAt = new Date();
  telemetry.status = 'succeeded';
  telemetry.finishedAt = finishedAt.toISOString();
  telemetry.durationMs = Math.max(1, finishedAt.getTime() - startedAt.getTime());

  if (!values['skip-record']) {
    recordBackupRun(composeFiles, telemetry);
  }
  console.log(JSON.stringify({ ok: true, run: telemetry }, null, 2));
} catch (error) {
  const finishedAt = new Date();
  telemetry.status = 'failed';
  telemetry.finishedAt = finishedAt.toISOString();
  telemetry.durationMs = Math.max(1, finishedAt.getTime() - startedAt.getTime());
  telemetry.errorMessage = error instanceof Error ? error.message.slice(0, 1000) : String(error);
  if (!values['skip-record']) {
    try {
      recordBackupRun(composeFiles, telemetry);
    } catch {
      // Ignore secondary DB failure when primary failure already occurred.
    }
  }
  console.error('Backup run failed:', telemetry.errorMessage);
  process.exit(1);
}
