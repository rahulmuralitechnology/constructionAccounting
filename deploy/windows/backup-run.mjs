import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkInternetForGitRemote,
  createS3Client,
  detectGitRunner,
  encryptAes256Gcm,
  formatBackupBranchName,
  formatLocalDateKey,
  isGitBackupDueToday,
  packEntriesToEncryptedBuffer,
  parseGitRemoteHostPort,
  pushDbAndCodeBackupToGit,
  readGitBackupState,
  runGitCommand,
  toWslPath,
  writeChunkedEncryptedFile,
  writeGitBackupState,
} from './git-backup-lib.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const pgBin = path.join(root, 'pgsql', 'bin');
const resticExe = path.join(root, 'bin', 'restic.exe');
const storageDir = path.join(root, 'storage');
const apiDir = path.join(root, 'api');
const nodeExe = process.execPath;

const args = new Set(process.argv.slice(2));
const ifDueOnly = args.has('--if-due');

const cfg = {};
for (const line of readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
  if (m) cfg[m[1]] = m[2].trim();
}

const intervalHoursRaw = Number(
  cfg.BACKUP_INTERVAL_HOURS || process.env.BACKUP_INTERVAL_HOURS || 24,
);
const intervalHours =
  Number.isFinite(intervalHoursRaw) && intervalHoursRaw > 0 ? intervalHoursRaw : 24;
const intervalMs = intervalHours * 60 * 60 * 1000;

const gitBackupEnabled = !['false', '0', 'no'].includes(
  String(cfg.GIT_BACKUP_ENABLED ?? process.env.GIT_BACKUP_ENABLED ?? 'true').toLowerCase(),
);
const gitBackupRemote = cfg.GIT_BACKUP_REMOTE || process.env.GIT_BACKUP_REMOTE || 'origin';
const gitBackupRetentionDaysRaw = Number(
  cfg.GIT_BACKUP_RETENTION_DAYS || process.env.GIT_BACKUP_RETENTION_DAYS || 7,
);
const gitBackupRetentionDays =
  Number.isFinite(gitBackupRetentionDaysRaw) && gitBackupRetentionDaysRaw >= 1
    ? Math.floor(gitBackupRetentionDaysRaw)
    : 7;
const gitBackupWslDistro =
  cfg.GIT_BACKUP_WSL_DISTRO || process.env.GIT_BACKUP_WSL_DISTRO || 'Ubuntu';
const gitStatePath = path.join(root, 'last-git-backup.json');

const backupRoot = 'D:\\LedgerWorks-Backups';
const resticRepo = cfg.RESTIC_REPOSITORY || path.join(backupRoot, 'restic-repo');
const stagingDir = path.join(backupRoot, 'staging');
const s3Bucket = cfg.BACKUP_S3_BUCKET || 'ledgerworks-backups';
const s3Endpoint = 'http://127.0.0.1:8333';
const codeRepoDir =
  cfg.CODE_REPO_DIR ||
  'C:\\Users\\User\\Downloads\\constructionAccounting-production\\constructionAccounting-production';

const now = new Date();
const todayKey = formatLocalDateKey(now);
const lastBackupMarker = path.join(root, 'last-backup.txt');
let lastLocalMs = NaN;
if (existsSync(lastBackupMarker)) {
  lastLocalMs = Date.parse(readFileSync(lastBackupMarker, 'utf8').trim());
}
const hasValidLastLocal = Number.isFinite(lastLocalMs);
const localDue =
  !ifDueOnly ||
  !hasValidLastLocal ||
  Date.now() - lastLocalMs >= intervalMs ||
  formatLocalDateKey(new Date(lastLocalMs)) !== todayKey;

const gitDue =
  gitBackupEnabled && (!ifDueOnly || isGitBackupDueToday(readGitBackupState(gitStatePath), now));

if (ifDueOnly && !localDue && !gitDue) {
  const ageHours = hasValidLastLocal
    ? ((Date.now() - lastLocalMs) / (60 * 60 * 1000)).toFixed(2)
    : 'n/a';
  console.log(
    `Backup skipped: local backup was ${ageHours}h ago (< ${intervalHours}h) and Git backup already pushed for ${todayKey}.`,
  );
  process.exit(0);
}

const gitRunner = detectGitRunner({ wslDistro: gitBackupWslDistro });

function resolveRemoteHostPort() {
  if (existsSync(codeRepoDir)) {
    try {
      const remoteUrl = runGitCommand(
        gitRunner,
        codeRepoDir,
        ['remote', 'get-url', gitBackupRemote],
        {
          timeout: 15_000,
        },
      ).trim();
      if (remoteUrl) return parseGitRemoteHostPort(remoteUrl);
    } catch {
      // Fall back to default github.com:22 when remote URL cannot be read.
    }
  }
  return { host: 'github.com', port: 22 };
}

// Internet catch-up mode: if local backup is already done today and only Git backup is pending,
// check connectivity BEFORE acquiring the lock or dumping PostgreSQL.
if (ifDueOnly && !localDue && gitDue) {
  const target = resolveRemoteHostPort();
  const online = await checkInternetForGitRemote({
    host: target.host,
    port: target.port,
    timeoutMs: 5000,
  });
  if (!online) {
    console.log(
      `Git backup deferred for ${todayKey}: offline / remote ${target.host}:${target.port} unreachable.`,
    );
    process.exit(0);
  }
}

const lockPath = path.join(root, 'backup.lock');
const STALE_LOCK_MS = 2 * 60 * 60 * 1000;

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, 'wx');
      writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      closeSync(fd);
      return true;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const st = statSync(lockPath);
        const ageMs = Date.now() - st.mtimeMs;
        let existingPid = null;
        try {
          existingPid = JSON.parse(readFileSync(lockPath, 'utf8')).pid;
        } catch {
          // Lock file may be unreadable or half-written; fall back to age check.
        }
        if (ageMs > STALE_LOCK_MS || (existingPid && !isPidAlive(existingPid))) {
          rmSync(lockPath, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      console.log('Backup skipped: another backup is already running.');
      return false;
    }
  }
  console.log('Backup skipped: could not acquire backup lock.');
  return false;
}

if (!acquireLock()) {
  process.exit(0);
}

mkdirSync(resticRepo, { recursive: true });
mkdirSync(stagingDir, { recursive: true });

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const s3Client = createS3Client({
  endpoint: s3Endpoint,
  accessKey: cfg.S3_ACCESS_KEY,
  secretKey: cfg.S3_SECRET_KEY,
  region: cfg.S3_REGION || 'us-east-1',
});
const attachmentsBucket = cfg.S3_BUCKET || 'ledgerworks-attachments';
const s3KeepCountRaw = Number(cfg.BACKUP_S3_KEEP_COUNT || process.env.BACKUP_S3_KEEP_COUNT || 30);
const s3KeepCount =
  Number.isFinite(s3KeepCountRaw) && s3KeepCountRaw >= 1 ? Math.floor(s3KeepCountRaw) : 30;

function dirSizeBytes(dir) {
  let total = 0;
  if (!existsSync(dir)) return 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else total += statSync(full).size;
  }
  return total;
}

function recordBackup(payload) {
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    APP_VERSION: cfg.APP_VERSION || '1.0.0',
    TRUST_PROXY: 'true',
    PUBLIC_URL: cfg.PUBLIC_URL || 'http://localhost:8080',
    DATABASE_URL: `postgres://ledgerworks_app:${cfg.APP_DB_PASSWORD}@127.0.0.1:5432/${cfg.POSTGRES_DB}`,
    S3_ENDPOINT: s3Endpoint,
    S3_REGION: 'us-east-1',
    S3_ACCESS_KEY: cfg.S3_ACCESS_KEY,
    S3_SECRET_KEY: cfg.S3_SECRET_KEY,
    S3_BUCKET: cfg.S3_BUCKET || 'ledgerworks-attachments',
    BACKUP_S3_BUCKET: s3Bucket,
    MFA_ENCRYPTION_KEY: cfg.MFA_ENCRYPTION_KEY,
    MIGRATIONS_DIR: path.join(apiDir, 'migrations'),
    UPDATES_DIR: path.join(root, 'updates'),
  };
  execFileSync(nodeExe, [path.join(apiDir, 'dist', 'cli.js'), 'record-backup', '--json-stdin'], {
    env,
    input: JSON.stringify(payload),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}

const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const label = `win-full-${stamp}`;
const dumpPath = path.join(stagingDir, 'ledgerworks.dump');
const rolesPath = path.join(stagingDir, 'roles.sql');
const dumpEncPath = path.join(stagingDir, 'ledgerworks.dump.enc');
const rolesEncPath = path.join(stagingDir, 'roles.sql.enc');
const serverConfigBasePath = path.join(stagingDir, 'server-config.lwpack.enc');
const attachmentsBasePath = path.join(stagingDir, 'attachments.lwpack.enc');
const manifestPath = path.join(stagingDir, 'manifest.json');
const bundlePath = path.join(stagingDir, 'repo.bundle');
const pgEnv = { ...process.env, PGPASSWORD: cfg.POSTGRES_PASSWORD };
const resticEnv = {
  ...process.env,
  RESTIC_REPOSITORY: resticRepo,
  RESTIC_PASSWORD: cfg.BACKUP_ENCRYPTION_KEY,
};

let serverConfigPaths = [];
let attachmentPaths = [];
let codeRepoIncluded = false;
let gitBundleIncluded = false;
let gitBundleSizeBytes = 0;
let s3Key = null;
let s3Synced = false;
let s3ObjectCount = null;
let s3SizeBytes = null;
let s3PrunedCount = 0;
let resticSynced = false;
let resticChecked = false;
let snapshotId = null;
let repoSizeBytes = null;
let gitBackupSummary = gitBackupEnabled
  ? { status: 'not_due', date: todayKey }
  : { status: 'disabled', date: todayKey };

try {
  // 1. Query WAL LSN start & dump PostgreSQL 17 database + roles
  const walStart = execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      cfg.POSTGRES_USER,
      '-d',
      cfg.POSTGRES_DB,
      '-tAc',
      'SELECT pg_current_wal_lsn()',
    ],
    { env: pgEnv, encoding: 'utf8' },
  ).trim();

  execFileSync(
    path.join(pgBin, 'pg_dump.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      cfg.POSTGRES_USER,
      '-d',
      cfg.POSTGRES_DB,
      '-Fc',
      '-Z',
      '6',
      '-f',
      dumpPath,
    ],
    { env: pgEnv, stdio: 'inherit' },
  );

  execFileSync(
    path.join(pgBin, 'pg_dumpall.exe'),
    ['-h', '127.0.0.1', '-p', '5432', '-U', cfg.POSTGRES_USER, '--roles-only', '-f', rolesPath],
    { env: pgEnv, stdio: 'inherit' },
  );

  const walStop = execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      cfg.POSTGRES_USER,
      '-d',
      cfg.POSTGRES_DB,
      '-tAc',
      'SELECT pg_current_wal_lsn()',
    ],
    { env: pgEnv, encoding: 'utf8' },
  ).trim();

  const dumpBuf = readFileSync(dumpPath);
  const dumpSizeBytes = dumpBuf.length;
  const rolesBuf = readFileSync(rolesPath);
  const rolesSizeBytes = rolesBuf.length;

  const dumpEncBuf = encryptAes256Gcm(dumpBuf, cfg.BACKUP_ENCRYPTION_KEY);
  const rolesEncBuf = encryptAes256Gcm(rolesBuf, cfg.BACKUP_ENCRYPTION_KEY);
  writeFileSync(dumpEncPath, dumpEncBuf);
  writeFileSync(rolesEncPath, rolesEncBuf);

  // 1b. Pack & encrypt all live server config & operational files (including server/.env & deploy/.env)
  const configCandidates = [
    { key: 'server/.env', fullPath: path.join(root, '.env') },
    { key: 'server/s3.json', fullPath: path.join(root, 's3.json') },
    { key: 'server/Caddyfile', fullPath: path.join(root, 'Caddyfile') },
    { key: 'server/active-slot.json', fullPath: path.join(root, 'active-slot.json') },
    { key: 'server/mcp-chatgpt-bridge.mjs', fullPath: path.join(root, 'mcp-chatgpt-bridge.mjs') },
    { key: 'server/restore-verify.mjs', fullPath: path.join(root, 'restore-verify.mjs') },
    { key: 'server/install-autostart.ps1', fullPath: path.join(root, 'install-autostart.ps1') },
    { key: 'server/stop-server.ps1', fullPath: path.join(root, 'stop-server.ps1') },
    { key: 'server/configure-ngrok.ps1', fullPath: path.join(root, 'configure-ngrok.ps1') },
    { key: 'server/create-owner.ps1', fullPath: path.join(root, 'create-owner.ps1') },
    { key: 'server/start-server.vbs', fullPath: path.join(root, 'start-server.vbs') },
    { key: 'server/run-server-hidden.vbs', fullPath: path.join(root, 'run-server-hidden.vbs') },
    { key: 'deploy/.env', fullPath: path.join(codeRepoDir, 'deploy', '.env') },
  ];
  const configEntries = [];
  for (const item of configCandidates) {
    if (!existsSync(item.fullPath)) continue;
    const st = statSync(item.fullPath);
    configEntries.push({
      key: item.key,
      data: readFileSync(item.fullPath),
      contentType: 'application/octet-stream',
      mtime: st.mtime.toISOString(),
    });
  }
  const serverConfigPack = packEntriesToEncryptedBuffer(configEntries, cfg.BACKUP_ENCRYPTION_KEY);
  serverConfigPaths = writeChunkedEncryptedFile(
    serverConfigBasePath,
    serverConfigPack.encryptedBuf,
  );

  // 1c. Crash-consistent export of ALL SeaweedFS S3 attachments (encrypted LWPACK1, auto-chunked for GitHub)
  let attachmentObjects = [];
  try {
    attachmentObjects = await s3Client.listObjects(attachmentsBucket);
  } catch (listErr) {
    console.warn(
      `Warning: could not list attachments bucket "${attachmentsBucket}" (${listErr?.message || listErr}).`,
    );
  }
  const attachmentEntries = [];
  for (const obj of attachmentObjects) {
    const fetched = await s3Client.getObject(attachmentsBucket, obj.key);
    attachmentEntries.push({
      key: obj.key,
      data: fetched.buffer,
      contentType: fetched.contentType,
    });
  }
  const attachmentsPack = packEntriesToEncryptedBuffer(
    attachmentEntries,
    cfg.BACKUP_ENCRYPTION_KEY,
  );
  attachmentPaths = writeChunkedEncryptedFile(attachmentsBasePath, attachmentsPack.encryptedBuf);

  let sourceGitHead = null;
  let sourceGitBranch = null;
  if (existsSync(codeRepoDir)) {
    codeRepoIncluded = true;
    try {
      sourceGitHead =
        runGitCommand(gitRunner, codeRepoDir, ['rev-parse', 'HEAD'], { timeout: 15_000 }).trim() ||
        null;
      sourceGitBranch =
        runGitCommand(gitRunner, codeRepoDir, ['rev-parse', '--abbrev-ref', 'HEAD'], {
          timeout: 15_000,
        }).trim() || null;
    } catch {
      // Code repository metadata is optional for backup manifest.
    }
  }

  const branchName = formatBackupBranchName(startedAt);
  const manifest = {
    format: 'ledgerworks-git-backup-v2',
    encryption:
      'LWENC1 (AES-256-GCM, key = SHA-256(BACKUP_ENCRYPTION_KEY)); bundles use gzip LWPACK1',
    createdAt: startedAt.toISOString(),
    localDate: todayKey,
    branch: branchName,
    database: cfg.POSTGRES_DB || 'ledgerworks',
    walStartLsn: walStart,
    walStopLsn: walStop,
    sourceGitBranch,
    sourceGitHead,
    files: {
      dump: {
        path: 'backups/db/ledgerworks.dump.enc',
        plaintextBytes: dumpSizeBytes,
        plaintextSha256: sha256Hex(dumpBuf),
        encryptedBytes: dumpEncBuf.length,
        encryptedSha256: sha256Hex(dumpEncBuf),
      },
      roles: {
        path: 'backups/db/roles.sql.enc',
        plaintextBytes: rolesSizeBytes,
        plaintextSha256: sha256Hex(rolesBuf),
        encryptedBytes: rolesEncBuf.length,
        encryptedSha256: sha256Hex(rolesEncBuf),
      },
      serverConfig: {
        paths: serverConfigPaths.map((p) => `backups/db/${path.basename(p)}`),
        entryCount: serverConfigPack.entryCount,
        entries: configEntries.map((e) => e.key),
        plaintextBytes: serverConfigPack.plaintextBytes,
        encryptedBytes: serverConfigPack.encryptedBuf.length,
        encryptedSha256: serverConfigPack.encryptedSha256,
      },
      attachments: {
        bucket: attachmentsBucket,
        paths: attachmentPaths.map((p) => `backups/db/${path.basename(p)}`),
        objectCount: attachmentsPack.entryCount,
        plaintextBytes: attachmentsPack.plaintextBytes,
        encryptedBytes: attachmentsPack.encryptedBuf.length,
        encryptedSha256: attachmentsPack.encryptedSha256,
      },
    },
    restoreInstructions: [
      '1. Decrypt DB dump:       node deploy/windows/decrypt-backup.mjs backups/db/ledgerworks.dump.enc ledgerworks.dump',
      '2. Decrypt roles SQL:     node deploy/windows/decrypt-backup.mjs backups/db/roles.sql.enc roles.sql',
      '3. Unpack server config:  node deploy/windows/decrypt-backup.mjs --unpack backups/db/server-config.lwpack.enc ./restored-config',
      '4. Unpack attachments:    node deploy/windows/decrypt-backup.mjs --unpack backups/db/attachments.lwpack.enc ./restored-attachments',
      '5. Restore roles (empty): psql -U postgres -f roles.sql',
      '6. Restore database:      pg_restore --no-owner -U <user> -d <db> ledgerworks.dump',
      'Note: One-click restore: D:\\LedgerWorks-Backups\\Restore-From-Git.cmd or /backups UI (add --restore-config to also restore server/.env & configs).',
    ],
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  if (localDue) {
    // 2. Mirror AES-256-GCM encrypted dump to SeaweedFS S3 ledgerworks-backups bucket + prune old dumps
    s3Key = `db/ledgerworks-${stamp}.dump.enc`;
    await s3Client.putObject(s3Bucket, s3Key, dumpEncBuf);

    const existingDumps = (await s3Client.listObjects(s3Bucket, 'db/'))
      .filter((o) => o.key.startsWith('db/ledgerworks-') && o.key.endsWith('.dump.enc'))
      .sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
    for (const stale of existingDumps.slice(s3KeepCount)) {
      await s3Client.deleteObject(s3Bucket, stale.key);
      s3PrunedCount += 1;
    }

    const allBackupObjs = await s3Client.listObjects(s3Bucket);
    s3Synced = true;
    s3ObjectCount = allBackupObjs.length;
    s3SizeBytes = allBackupObjs.reduce((a, b) => a + b.size, 0);

    // 3. Create portable Git bundle containing all branches & tags (works natively or via WSL)
    if (codeRepoIncluded) {
      try {
        const bundleTarget = gitRunner.mode === 'wsl' ? toWslPath(bundlePath) : bundlePath;
        runGitCommand(gitRunner, codeRepoDir, ['bundle', 'create', bundleTarget, '--all'], {
          timeout: 180_000,
        });
        if (existsSync(bundlePath)) {
          gitBundleIncluded = true;
          gitBundleSizeBytes = statSync(bundlePath).size;
        }
      } catch (gitErr) {
        console.warn(
          `Warning: git bundle skipped (${gitErr?.message || gitErr}). Full working tree + .git will still be backed up.`,
        );
      }
    } else {
      console.warn(
        `Warning: codeRepoDir not found at ${codeRepoDir}; backing up DB & storage only.`,
      );
    }

    // 4. Initialize restic repository on D:\LedgerWorks-Backups\restic-repo if needed
    if (!existsSync(path.join(resticRepo, 'config'))) {
      execFileSync(resticExe, ['init'], { env: resticEnv, stdio: 'inherit' });
    }

    // 5. Encrypted restic snapshot of DB dump + roles + manifest + git bundle + SeaweedFS storage + .env + complete git repo & code
    const resticArgs = [
      'backup',
      stagingDir,
      storageDir,
      path.join(root, '.env'),
      ...(codeRepoIncluded ? [codeRepoDir] : []),
      '--exclude',
      'LOCK',
      '--exclude',
      '**/node_modules',
      '--exclude',
      '**/.turbo',
      '--exclude',
      '**/dist-installer',
      '--exclude',
      '**/test-results',
      '--exclude',
      '**/playwright-report',
      '--exclude',
      '*.tmp',
      '--tag',
      'ledgerworks',
      '--tag',
      'db-and-code',
      '--json',
    ];

    const backupOut = execFileSync(resticExe, resticArgs, { env: resticEnv, encoding: 'utf8' });

    for (const line of backupOut.split(/\r?\n/)) {
      if (!line.trim().startsWith('{')) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.message_type === 'summary' && msg.snapshot_id) {
          snapshotId = String(msg.snapshot_id).slice(0, 12);
        }
      } catch {
        // Ignore non-JSON log lines from restic output.
      }
    }

    // Retention: keep 30 daily, 12 weekly, 12 monthly encrypted snapshots
    execFileSync(
      resticExe,
      ['forget', '--keep-daily', '30', '--keep-weekly', '12', '--keep-monthly', '12', '--prune'],
      { env: resticEnv, stdio: 'ignore' },
    );

    // Integrity check: verify 5% of repository pack data on every local backup
    execFileSync(resticExe, ['check', '--read-data-subset=5%'], {
      env: resticEnv,
      stdio: 'ignore',
      timeout: 180_000,
    });
    resticChecked = true;

    resticSynced = true;
    repoSizeBytes = dirSizeBytes(resticRepo);

    // Save last-backup timestamp marker for supervisor & Task Scheduler 24h checks
    writeFileSync(lastBackupMarker, new Date().toISOString());
  }

  // 6. Push encrypted DB + full codebase snapshot to timestamped Git branch (7-day rolling retention)
  if (gitDue) {
    if (!codeRepoIncluded) {
      gitBackupSummary = {
        status: 'failed',
        date: todayKey,
        error: `codeRepoDir not found at ${codeRepoDir}`,
      };
      console.warn(`Warning: Git backup skipped (${gitBackupSummary.error}).`);
      if (!localDue) {
        throw new Error(gitBackupSummary.error);
      }
    } else {
      const target = resolveRemoteHostPort();
      const online = await checkInternetForGitRemote({
        host: target.host,
        port: target.port,
        timeoutMs: 5000,
      });
      if (!online) {
        gitBackupSummary = {
          status: 'deferred_offline',
          date: todayKey,
          remoteHost: `${target.host}:${target.port}`,
        };
        console.warn(
          `Git backup deferred for ${todayKey}: offline / remote ${target.host}:${target.port} unreachable.`,
        );
      } else {
        try {
          const extraBackupFiles = [...serverConfigPaths, ...attachmentPaths].map((localPath) => ({
            localPath,
            repoRelPath: `backups/db/${path.basename(localPath)}`,
          }));
          const gitResult = pushDbAndCodeBackupToGit({
            repoDir: codeRepoDir,
            dumpEncPath,
            rolesEncPath,
            manifestPath,
            extraBackupFiles,
            branchName,
            remote: gitBackupRemote,
            retentionDays: gitBackupRetentionDays,
            wslDistro: gitBackupWslDistro,
          });
          const pushedAt = new Date().toISOString();
          writeGitBackupState(gitStatePath, {
            date: todayKey,
            pushedAt,
            branch: gitResult.branch,
            commit: gitResult.commit,
            remote: gitResult.remote,
            prunedBranches: gitResult.prunedBranches,
          });
          gitBackupSummary = {
            status: 'succeeded',
            date: todayKey,
            pushedAt,
            ...gitResult,
          };
        } catch (gitErr) {
          const message = String(gitErr?.message || gitErr).slice(0, 500);
          gitBackupSummary = {
            status: 'failed',
            date: todayKey,
            error: message,
          };
          console.error(`Warning: Git backup push failed for ${todayKey}: ${message}`);
          if (!localDue) {
            throw gitErr;
          }
        }
      }
    }
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();

  if (localDue || gitBackupSummary.status === 'succeeded') {
    recordBackup({
      runKind: 'full',
      status: 'succeeded',
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs,
      stanza: 'ledgerworks',
      pgbackrestLabel: localDue ? label : `git-catchup-${stamp}`,
      backupSizeBytes: dumpSizeBytes,
      repoSizeBytes,
      walStartLsn: walStart,
      walStopLsn: walStop,
      pitrEarliestAt: startedAt.toISOString(),
      pitrLatestAt: finishedAt.toISOString(),
      s3Synced,
      s3Bucket: s3Synced ? s3Bucket : null,
      s3Endpoint: s3Synced ? s3Endpoint : null,
      s3ObjectCount,
      s3SizeBytes,
      resticSynced,
      resticSnapshotId: snapshotId,
      resticRepo: resticSynced ? resticRepo : null,
      details: {
        mode: localDue ? 'windows-native' : 'windows-native-git-catchup',
        s3Key,
        s3PrunedCount,
        resticChecked,
        storageDir,
        codeRepoDir: codeRepoIncluded ? codeRepoDir : null,
        codeRepoIncluded,
        gitBundleIncluded,
        gitBundleSizeBytes,
        serverConfigEntries: configEntries.length,
        attachmentObjects: attachmentEntries.length,
        gitBackup: gitBackupSummary,
      },
    });
  }

  console.log(
    `Backup succeeded! Local=${localDue} Snapshot=${snapshotId ?? 'skipped'} ResticCheck=${resticChecked} Dump=${dumpSizeBytes}B ConfigFiles=${configEntries.length} Attachments=${attachmentEntries.length} GitBundle=${gitBundleSizeBytes}B CodeIncluded=${codeRepoIncluded} Repo=${repoSizeBytes ?? 0}B S3Objects=${s3ObjectCount ?? 0} S3Pruned=${s3PrunedCount} GitBackup=${gitBackupSummary.status}${gitBackupSummary.branch ? `(${gitBackupSummary.branch})` : ''}${gitBackupSummary.prunedBranches?.length ? ` Pruned=${gitBackupSummary.prunedBranches.length}` : ''}`,
  );
} catch (err) {
  const finishedAt = new Date();
  try {
    recordBackup({
      runKind: 'full',
      status: 'failed',
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      stanza: 'ledgerworks',
      resticRepo,
      errorMessage: String(err?.message || err).slice(0, 900),
      details: {
        mode: localDue ? 'windows-native' : 'windows-native-git-catchup',
        gitBackup: gitBackupSummary,
      },
    });
  } catch {
    // Best-effort failure telemetry recording; preserve original error below.
  }
  console.error(err);
  process.exit(1);
} finally {
  rmSync(dumpPath, { force: true });
  rmSync(rolesPath, { force: true });
  rmSync(dumpEncPath, { force: true });
  rmSync(rolesEncPath, { force: true });
  for (const p of serverConfigPaths) rmSync(p, { force: true });
  for (const p of attachmentPaths) rmSync(p, { force: true });
  rmSync(manifestPath, { force: true });
  rmSync(bundlePath, { force: true });
  rmSync(lockPath, { force: true });
}
