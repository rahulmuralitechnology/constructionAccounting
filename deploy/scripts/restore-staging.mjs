import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { loadDeployEnv, recordBackupRun, repoRoot, resolveComposeFiles } from './backup-lib.mjs';

const { values } = parseArgs({
  options: {
    'target-time': { type: 'string' },
    'verify-sql': { type: 'string', default: 'SELECT count(*) FROM companies;' },
    mode: { type: 'string' },
    'skip-record': { type: 'boolean', default: false },
  },
});

const env = loadDeployEnv();
const composeFiles = resolveComposeFiles(values.mode);

const pgUser = env.POSTGRES_USER ?? 'ledgerworks';
const pgDb = env.POSTGRES_DB ?? 'ledgerworks';
const encryptionKey = env.BACKUP_ENCRYPTION_KEY;
const resticRepo = env.RESTIC_REPOSITORY ?? '/var/lib/restic-offsite';
if (!encryptionKey || encryptionKey === 'change-me') {
  console.error('BACKUP_ENCRYPTION_KEY must be set in deploy/.env');
  process.exit(1);
}

const pgContainerId = execFileSync('docker', ['compose', ...composeFiles, 'ps', '-q', 'postgres'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).trim();
if (!pgContainerId) {
  console.error('Postgres service container is not running.');
  process.exit(1);
}

const inspectRaw = execFileSync('docker', ['inspect', pgContainerId], { encoding: 'utf8' });
const inspect = JSON.parse(inspectRaw)[0];
const pgImage = inspect.Config?.Image ?? 'ledgerworks-postgres:0.0.0';
const mounts = Array.isArray(inspect.Mounts) ? inspect.Mounts : [];
const pgBackRestVol = mounts.find((m) => m.Destination === '/var/lib/pgbackrest')?.Name;
const resticVol = mounts.find((m) => m.Destination === '/var/lib/restic-offsite')?.Name;
if (!pgBackRestVol || !resticVol) {
  console.error('Could not locate pgbackrest-data and restic-data Docker volumes.');
  process.exit(1);
}

const stagingName = `ledgerworks-staging-${Date.now()}`;
const startedAt = new Date();
const runId = randomUUID();
const targetTime = values['target-time']?.trim() || null;

const telemetry = {
  id: runId,
  runKind: 'staging_restore',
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
  s3Bucket: null,
  s3Endpoint: null,
  s3ObjectCount: null,
  s3SizeBytes: null,
  resticSynced: false,
  resticSnapshotId: null,
  resticRepo,
  stagingRestored: false,
  stagingTarget: targetTime ?? 'latest',
  verifiedRecordCheck: null,
  errorMessage: null,
};

function stagingExec(cmdArgs, user = 'root') {
  return execFileSync('docker', ['exec', '-u', user, stagingName, ...cmdArgs], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

try {
  execFileSync(
    'docker',
    [
      'run',
      '-d',
      '--rm',
      '--name',
      stagingName,
      '--entrypoint',
      '/bin/sh',
      '-v',
      `${pgBackRestVol}:/var/lib/pgbackrest:ro`,
      '-v',
      `${resticVol}:/var/lib/restic-offsite:ro`,
      pgImage,
      '-c',
      'sleep 600',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

  // Configure isolated staging pgBackRest & directories completely independent of live Postgres.
  stagingExec([
    'sh',
    '-c',
    `set -eu
    mkdir -p /tmp/staging-pgdata /tmp/staging-sock /tmp/staging-log /tmp/staging-spool /tmp/staging-lock /tmp/staging-restic
    chmod 700 /tmp/staging-pgdata
    chown -R postgres:postgres /tmp/staging-pgdata /tmp/staging-sock /tmp/staging-log /tmp/staging-spool /tmp/staging-lock /tmp/staging-restic
    cat > /tmp/pgbackrest-staging.conf <<'CONF'
[global]
repo1-path=/var/lib/pgbackrest
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=${encryptionKey.replaceAll("'", "'\\''")}
log-path=/tmp/staging-log
spool-path=/tmp/staging-spool
lock-path=/tmp/staging-lock
process-max=2

[ledgerworks]
pg1-path=/tmp/staging-pgdata
pg1-user=${pgUser}
pg1-socket-path=/tmp/staging-sock
CONF
    chmod 600 /tmp/pgbackrest-staging.conf
    chown postgres:postgres /tmp/pgbackrest-staging.conf`,
  ]);

  const infoRaw = stagingExec(
    [
      'pgbackrest',
      '--config=/tmp/pgbackrest-staging.conf',
      '--stanza=ledgerworks',
      'info',
      '--output=json',
    ],
    'postgres',
  );
  const backups = JSON.parse(infoRaw)?.[0]?.backup ?? [];
  const latestBackup = backups.at(-1) ?? null;
  if (!latestBackup) {
    throw new Error('No pgBackRest backup present in repository to restore.');
  }
  telemetry.pgbackrestLabel = latestBackup.label ?? null;

  const restoreArgs = [
    'pgbackrest',
    '--config=/tmp/pgbackrest-staging.conf',
    '--stanza=ledgerworks',
    'restore',
  ];
  if (targetTime) {
    restoreArgs.push('--type=time', `--target=${targetTime}`, '--target-action=promote');
  }
  stagingExec(restoreArgs, 'postgres');

  // Verify encrypted restic offsite backup can also be decrypted cleanly on staging.
  const resticSnapsRaw = execFileSync(
    'docker',
    [
      'exec',
      '-u',
      'postgres',
      '-e',
      `RESTIC_REPOSITORY=${resticRepo}`,
      '-e',
      `RESTIC_PASSWORD=${encryptionKey}`,
      stagingName,
      'sh',
      '-c',
      `set -eu
      restic --no-lock --no-cache restore latest --target /tmp/staging-restic --include /var/lib/pgbackrest/backup/ledgerworks/backup.info >/dev/null
      test -s /tmp/staging-restic/var/lib/pgbackrest/backup/ledgerworks/backup.info
      restic --no-lock --no-cache snapshots --latest 1 --json`,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const resticSnap = JSON.parse(resticSnapsRaw)?.at(-1) ?? null;
  telemetry.resticSynced = true;
  telemetry.resticSnapshotId = resticSnap?.short_id ?? resticSnap?.id?.slice(0, 8) ?? null;

  // Boot restored PostgreSQL on isolated port 5433 & socket /tmp/staging-sock with archiving disabled.
  stagingExec(
    [
      'sh',
      '-c',
      `set -eu
      pg_ctl -D /tmp/staging-pgdata -l /tmp/staging-log/postgres.log -o "-p 5433 -k /tmp/staging-sock -c archive_mode=off" -w start
      i=0
      until psql -h /tmp/staging-sock -p 5433 -U "${pgUser}" -d "${pgDb}" -c "select 1" >/dev/null 2>&1; do
        i=$((i + 1))
        [ "$i" -lt 60 ] || { cat /tmp/staging-log/postgres.log; exit 1; }
        sleep 0.25
      done`,
    ],
    'postgres',
  );

  const queryOutput = stagingExec(
    [
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-h',
      '/tmp/staging-sock',
      '-p',
      '5433',
      '-tA',
      '-U',
      pgUser,
      '-d',
      pgDb,
      '-c',
      values['verify-sql'],
    ],
    'postgres',
  ).trim();

  stagingExec(['pg_ctl', '-D', '/tmp/staging-pgdata', '-m', 'fast', '-w', 'stop'], 'postgres');

  if (!queryOutput) {
    throw new Error(`Verification SQL returned empty result: ${values['verify-sql']}`);
  }

  const finishedAt = new Date();
  telemetry.status = 'succeeded';
  telemetry.finishedAt = finishedAt.toISOString();
  telemetry.durationMs = Math.max(1, finishedAt.getTime() - startedAt.getTime());
  telemetry.stagingRestored = true;
  telemetry.verifiedRecordCheck = queryOutput.slice(0, 300);

  if (!values['skip-record']) {
    recordBackupRun(composeFiles, telemetry);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        stagingTarget: telemetry.stagingTarget,
        pgbackrestLabel: telemetry.pgbackrestLabel,
        resticSnapshotId: telemetry.resticSnapshotId,
        queryOutput,
        durationMs: telemetry.durationMs,
      },
      null,
      2,
    ),
  );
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
      // Preserve primary failure exit code.
    }
  }
  console.error('Staging restore verification failed:', telemetry.errorMessage);
  process.exit(1);
} finally {
  try {
    execFileSync('docker', ['rm', '-f', stagingName], { stdio: 'ignore' });
  } catch {
    // Container already exited (--rm).
  }
}
