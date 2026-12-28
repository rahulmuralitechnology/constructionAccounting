import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  checkoutRestoredCodeBranch,
  createS3Client,
  decryptAes256Gcm,
  fetchAndExtractGitBackupFiles,
  listRemoteGitBackupBranches,
  parseBackupBranch,
  readChunkedEncryptedFiles,
  unpackEncryptedBufferToEntries,
  writeGitBackupState,
} from './git-backup-lib.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = existsSync(path.join(scriptDir, '.env'))
  ? scriptDir
  : path.join(
      process.env.LOCALAPPDATA || 'C:\\Users\\User\\AppData\\Local',
      'LedgerWorks',
      'server',
    );

const pgBin = path.join(root, 'pgsql', 'bin');
const lockPath = path.join(root, 'backup.lock');
const restoreStatePath = path.join(root, 'last-git-restore.json');
const CONTROL_BASE_URL = 'http://127.0.0.1:48081';
const HEALTH_URL = 'http://127.0.0.1:8080/api/health';
const TEST_DB_NAME = 'ledgerworks_git_restore_test';
const STALE_LOCK_MS = 2 * 60 * 60 * 1000;
const SAFETY_BACKUP_KEEP = 5;

function parseArgs(argv) {
  let branch = null;
  let latest = false;
  let mode = 'db';
  let yes = false;
  let testOnly = false;
  let restoreConfig = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--branch') {
      branch = argv[i + 1] ?? '';
      i += 1;
    } else if (arg.startsWith('--branch=')) {
      branch = arg.slice('--branch='.length);
    } else if (arg === '--latest') {
      latest = true;
    } else if (arg === '--mode') {
      mode = (argv[i + 1] ?? 'db').toLowerCase();
      i += 1;
    } else if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length).toLowerCase();
    } else if (arg === '--yes' || arg === '-y') {
      yes = true;
    } else if (arg === '--test-only') {
      testOnly = true;
    } else if (arg === '--restore-config') {
      restoreConfig = true;
    }
  }

  if (mode !== 'db' && mode !== 'full') {
    throw new Error(`Invalid --mode="${mode}". Use "db" or "full".`);
  }
  return { branch, latest, mode, yes, testOnly, restoreConfig };
}

function loadEnvMap(envPath) {
  const cfg = {};
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
    if (m) cfg[m[1]] = m[2].trim();
  }
  return cfg;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function assertSafeIdent(name, label) {
  if (!/^[a-zA-Z0-9_]+$/.test(name || '')) {
    throw new Error(`Unsafe SQL identifier for ${label}: ${name}`);
  }
  return name;
}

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
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(lockPath, 'wx');
      writeFileSync(
        fd,
        JSON.stringify({
          pid: process.pid,
          kind: 'git-restore',
          startedAt: new Date().toISOString(),
        }),
      );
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
      return false;
    }
  }
  return false;
}

function httpJson(method, urlStr, body = null, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const payload = body === null ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 80,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        timeout: timeoutMs,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': payload.length,
            }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            // Non-JSON response body is kept in `text` for error reporting.
          }
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ statusCode: res.statusCode, json, text });
          } else {
            reject(
              new Error(`${method} ${urlStr} failed (${res.statusCode}): ${text.slice(0, 300)}`),
            );
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout calling ${method} ${urlStr}`));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function waitForHealth(timeoutSec = 30) {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    try {
      const res = await httpJson('GET', HEALTH_URL, null, 2500);
      if (res.json?.status === 'ok') return true;
    } catch {
      // Server still starting; retry until deadline.
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function pruneSafetyDumps(safetyDir, keepCount = SAFETY_BACKUP_KEEP) {
  if (!existsSync(safetyDir)) return;
  const files = readdirSync(safetyDir)
    .filter((f) => f.startsWith('ledgerworks-before-restore-') && f.endsWith('.dump'))
    .map((f) => ({
      name: f,
      full: path.join(safetyDir, f),
      mtime: statSync(path.join(safetyDir, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const stale of files.slice(keepCount)) {
    rmSync(stale.full, { force: true });
  }
}

const args = parseArgs(process.argv.slice(2));
const cfg = loadEnvMap(path.join(root, '.env'));

const pgUser = assertSafeIdent(cfg.POSTGRES_USER || 'ledgerworks', 'POSTGRES_USER');
const pgDb = assertSafeIdent(cfg.POSTGRES_DB || 'ledgerworks', 'POSTGRES_DB');
const pgEnv = { ...process.env, PGPASSWORD: cfg.POSTGRES_PASSWORD };
const appPgEnv = { ...process.env, PGPASSWORD: cfg.APP_DB_PASSWORD };
const gitBackupRemote = cfg.GIT_BACKUP_REMOTE || process.env.GIT_BACKUP_REMOTE || 'origin';
const gitBackupWslDistro =
  cfg.GIT_BACKUP_WSL_DISTRO || process.env.GIT_BACKUP_WSL_DISTRO || 'Ubuntu';
const codeRepoDir =
  cfg.CODE_REPO_DIR ||
  'C:\\Users\\User\\Downloads\\constructionAccounting-production\\constructionAccounting-production';

const backupRoot = 'D:\\LedgerWorks-Backups';
const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const tempDir = path.join(backupRoot, 'restore-tmp', stamp);
const safetyDir = path.join(backupRoot, 'pre-restore-safety');

const state = {
  status: 'running',
  stage: 'listing',
  branch: args.branch || null,
  mode: args.mode,
  startedAt: startedAt.toISOString(),
  finishedAt: null,
  durationMs: null,
  safetyDumpPath: null,
  verifiedSummary: null,
  preRestoreBranch: null,
  restoredBranch: null,
  errorMessage: null,
};

function updateState(patch) {
  Object.assign(state, patch);
  if (!args.testOnly) {
    writeGitBackupState(restoreStatePath, { ...state });
  }
}

function terminateConnections(dbName) {
  const safe = assertSafeIdent(dbName, 'database');
  execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      pgUser,
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${safe}' AND pid <> pg_backend_pid();`,
    ],
    { env: pgEnv, stdio: 'ignore', windowsHide: true },
  );
}

function recreateDatabase(dbName) {
  const safe = assertSafeIdent(dbName, 'database');
  terminateConnections(safe);
  execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      pgUser,
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `DROP DATABASE IF EXISTS "${safe}";`,
    ],
    { env: pgEnv, stdio: 'inherit', windowsHide: true },
  );
  execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      pgUser,
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `CREATE DATABASE "${safe}" OWNER "${pgUser}";`,
    ],
    { env: pgEnv, stdio: 'inherit', windowsHide: true },
  );
}

function verifyDatabaseCounts(dbName) {
  const safe = assertSafeIdent(dbName, 'database');
  const summary = execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      pgUser,
      '-d',
      safe,
      '-tAc',
      "SELECT 'users=' || (SELECT count(*) FROM users) || ', companies=' || (SELECT count(*) FROM companies) || ' (' || COALESCE((SELECT string_agg(code, ',' ORDER BY code) FROM companies), '') || ')'",
    ],
    { env: pgEnv, encoding: 'utf8', windowsHide: true },
  ).trim();

  const appCount = execFileSync(
    path.join(pgBin, 'psql.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      'ledgerworks_app',
      '-d',
      safe,
      '-tAc',
      'SELECT count(*) FROM companies',
    ],
    { env: appPgEnv, encoding: 'utf8', windowsHide: true },
  ).trim();

  return `${summary} [ledgerworks_app companies=${appCount}]`;
}

let selectedBranch = args.branch;
let selectedMode = args.mode;
let lockHeld = false;
let stoppedSlot = null;
let safetyDumpPath;

try {
  if (!cfg.BACKUP_ENCRYPTION_KEY) {
    throw new Error('BACKUP_ENCRYPTION_KEY missing in server .env.');
  }
  if (!existsSync(codeRepoDir)) {
    throw new Error(`Code repository not found at ${codeRepoDir}`);
  }

  updateState({ stage: 'listing' });
  const isInteractive = !selectedBranch && !args.latest && !args.yes;

  if (!selectedBranch) {
    console.log(`Fetching available backup branches from remote "${gitBackupRemote}"...`);
    const branches = listRemoteGitBackupBranches({
      repoDir: codeRepoDir,
      remote: gitBackupRemote,
      wslDistro: gitBackupWslDistro,
    });
    if (branches.length === 0) {
      throw new Error(
        `No backup/YYYY-MM-DD_HH-MM-SS branches found on remote "${gitBackupRemote}".`,
      );
    }

    if (args.latest || args.yes) {
      selectedBranch = branches[0].branch;
      console.log(`Selected latest backup branch: ${selectedBranch}`);
    } else {
      console.log('\nAvailable Git Backup Snapshots (newest first):');
      branches.forEach((b, idx) => {
        console.log(
          `  [${idx + 1}] ${b.branch}  (${b.dateKey} ${b.timeKey.replace(/-/g, ':')}, commit ${b.commit.slice(0, 8)})`,
        );
      });

      const rl = readline.createInterface({ input, output });
      try {
        const branchAns = (await rl.question('\nChoose backup number [Enter = 1 latest]: ')).trim();
        const idx = branchAns ? Number(branchAns) - 1 : 0;
        if (!Number.isInteger(idx) || idx < 0 || idx >= branches.length) {
          throw new Error('Invalid backup selection.');
        }
        selectedBranch = branches[idx].branch;

        const modeAns = (
          await rl.question(
            '\nRestore mode:\n  [1] Database only (recommended, ~10s)\n  [2] Database + Codebase (restores DB and redeploys code)\nChoose [Enter = 1]: ',
          )
        ).trim();
        if (modeAns === '2') {
          selectedMode = 'full';
        } else if (modeAns && modeAns !== '1') {
          throw new Error('Invalid mode selection.');
        }

        if (!args.testOnly) {
          console.log(
            `\nAbout to restore:\n  Branch: ${selectedBranch}\n  Mode:   ${selectedMode}`,
          );
          const confirm = (await rl.question('Type RESTORE to continue: ')).trim();
          if (confirm !== 'RESTORE') {
            console.log('Restore cancelled.');
            process.exit(0);
          }
        }
      } finally {
        rl.close();
      }
    }
  } else if (!parseBackupBranch(selectedBranch)) {
    throw new Error(`Invalid backup branch name: ${selectedBranch}`);
  } else if (isInteractive) {
    // unreachable because selectedBranch is set
  }

  updateState({ branch: selectedBranch, mode: selectedMode, stage: 'fetching' });
  console.log(`\n[1/6] Fetching & verifying encrypted backup from ${selectedBranch}...`);
  const extracted = fetchAndExtractGitBackupFiles({
    repoDir: codeRepoDir,
    branchName: selectedBranch,
    remote: gitBackupRemote,
    outputDir: tempDir,
    wslDistro: gitBackupWslDistro,
  });

  updateState({ stage: 'decrypting' });
  console.log('[2/6] Decrypting database dump, roles, server config & attachments...');
  const dumpPath = path.join(tempDir, 'ledgerworks.dump');
  const rolesPath = path.join(tempDir, 'roles.sql');
  const dumpPlain = decryptAes256Gcm(
    readFileSync(extracted.dumpEncPath),
    cfg.BACKUP_ENCRYPTION_KEY,
  );
  const rolesPlain = decryptAes256Gcm(
    readFileSync(extracted.rolesEncPath),
    cfg.BACKUP_ENCRYPTION_KEY,
  );

  const expectedDumpPlainSha = extracted.manifest?.files?.dump?.plaintextSha256;
  if (expectedDumpPlainSha && sha256Hex(dumpPlain) !== expectedDumpPlainSha) {
    throw new Error('Decrypted dump plaintext SHA-256 does not match manifest.');
  }
  const expectedRolesPlainSha = extracted.manifest?.files?.roles?.plaintextSha256;
  if (expectedRolesPlainSha && sha256Hex(rolesPlain) !== expectedRolesPlainSha) {
    throw new Error('Decrypted roles plaintext SHA-256 does not match manifest.');
  }

  writeFileSync(dumpPath, dumpPlain);
  writeFileSync(rolesPath, rolesPlain);

  let serverConfigEntries = null;
  if (extracted.serverConfigPaths?.length > 0) {
    const cfgBuf = readChunkedEncryptedFiles(extracted.serverConfigPaths);
    serverConfigEntries = unpackEncryptedBufferToEntries(cfgBuf, cfg.BACKUP_ENCRYPTION_KEY).entries;
    console.log(`      Decrypted server config bundle (${serverConfigEntries.length} files).`);
  }

  let attachmentEntries = null;
  if (extracted.attachmentPaths?.length > 0) {
    const attBuf = readChunkedEncryptedFiles(extracted.attachmentPaths);
    attachmentEntries = unpackEncryptedBufferToEntries(attBuf, cfg.BACKUP_ENCRYPTION_KEY).entries;
    console.log(`      Decrypted S3 attachments bundle (${attachmentEntries.length} objects).`);
  }

  updateState({ stage: 'verifying_dump' });
  console.log('[3/6] Validating PostgreSQL dump archive before touching any database...');
  const tocOutput = execFileSync(path.join(pgBin, 'pg_restore.exe'), ['--list', dumpPath], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  const tocLines = tocOutput.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith(';')).length;
  console.log(`      Archive valid (${tocLines} TOC entries, ${dumpPlain.length} bytes).`);

  if (args.testOnly) {
    console.log(`\n[TEST-ONLY] Restoring into temporary database "${TEST_DB_NAME}"...`);
    try {
      recreateDatabase(TEST_DB_NAME);
      execFileSync(
        path.join(pgBin, 'pg_restore.exe'),
        ['-h', '127.0.0.1', '-p', '5432', '-U', pgUser, '-d', TEST_DB_NAME, '--no-owner', dumpPath],
        { env: pgEnv, stdio: 'inherit', windowsHide: true },
      );
      const summary = verifyDatabaseCounts(TEST_DB_NAME);
      let configCheck = 'not-in-snapshot';
      if (serverConfigEntries) {
        const envEntry = serverConfigEntries.find((e) => e.key === 'server/.env');
        if (!envEntry) {
          throw new Error('server-config.lwpack.enc is missing server/.env entry.');
        }
        const envText = envEntry.data.toString('utf8');
        const hasDb = /^\s*POSTGRES_DB=/m.test(envText);
        const hasMfa = /^\s*MFA_ENCRYPTION_KEY=/m.test(envText);
        if (!hasDb || !hasMfa) {
          throw new Error(
            'Restored server/.env is missing required POSTGRES_DB or MFA_ENCRYPTION_KEY entries.',
          );
        }
        configCheck = `ok(${serverConfigEntries.length} files, server/.env verified)`;
      }
      let attCheck = 'not-in-snapshot';
      if (attachmentEntries) {
        const expectedCount = extracted.manifest?.files?.attachments?.objectCount;
        if (typeof expectedCount === 'number' && attachmentEntries.length !== expectedCount) {
          throw new Error(
            `Attachment count mismatch (expected ${expectedCount}, got ${attachmentEntries.length}).`,
          );
        }
        attCheck = `ok(${attachmentEntries.length} objects verified)`;
      }
      console.log(
        `TEST RESTORE PASSED! Branch=${selectedBranch} DB=[${summary}] Config=${configCheck} Attachments=${attCheck}`,
      );
    } finally {
      try {
        terminateConnections(TEST_DB_NAME);
        execFileSync(
          path.join(pgBin, 'psql.exe'),
          [
            '-h',
            '127.0.0.1',
            '-p',
            '5432',
            '-U',
            pgUser,
            '-d',
            'postgres',
            '-c',
            `DROP DATABASE IF EXISTS "${TEST_DB_NAME}";`,
          ],
          { env: pgEnv, stdio: 'ignore', windowsHide: true },
        );
      } catch {
        // Best-effort cleanup of temporary test database.
      }
    }
    process.exit(0);
  }

  if (!acquireLock()) {
    throw new Error('Another backup or restore operation is currently running (backup.lock held).');
  }
  lockHeld = true;

  updateState({ stage: 'safety_backup' });
  console.log('[4/6] Creating pre-restore safety backup of current live database...');
  mkdirSync(safetyDir, { recursive: true });
  safetyDumpPath = path.join(safetyDir, `ledgerworks-before-restore-${stamp}.dump`);
  execFileSync(
    path.join(pgBin, 'pg_dump.exe'),
    [
      '-h',
      '127.0.0.1',
      '-p',
      '5432',
      '-U',
      pgUser,
      '-d',
      pgDb,
      '-Fc',
      '-Z',
      '6',
      '-f',
      safetyDumpPath,
    ],
    { env: pgEnv, stdio: 'inherit', windowsHide: true },
  );
  pruneSafetyDumps(safetyDir, SAFETY_BACKUP_KEEP);
  updateState({ safetyDumpPath });
  console.log(`      Safety backup saved to ${safetyDumpPath}`);

  let activeSlot = 'blue';
  try {
    const statusRes = await httpJson('GET', `${CONTROL_BASE_URL}/status`, null, 5000);
    if (statusRes.json?.active) activeSlot = statusRes.json.active;
  } catch (err) {
    console.warn(
      `Warning: could not query supervisor status (${err?.message || err}); assuming slot "${activeSlot}".`,
    );
  }

  updateState({ stage: 'stopping_api' });
  console.log(`[5/6] Stopping active API slot "${activeSlot}" and restoring "${pgDb}"...`);
  try {
    await httpJson('POST', `${CONTROL_BASE_URL}/slots/${activeSlot}/stop`, { force: true }, 30_000);
    stoppedSlot = activeSlot;
  } catch (err) {
    console.warn(`Warning: could not stop API slot via control plane (${err?.message || err}).`);
  }

  updateState({ stage: 'restoring_db' });
  try {
    recreateDatabase(pgDb);
    execFileSync(
      path.join(pgBin, 'pg_restore.exe'),
      ['-h', '127.0.0.1', '-p', '5432', '-U', pgUser, '-d', pgDb, '--no-owner', dumpPath],
      { env: pgEnv, stdio: 'inherit', windowsHide: true },
    );
  } catch (restoreErr) {
    console.error(
      'pg_restore failed! Automatically rolling back from pre-restore safety backup...',
    );
    try {
      recreateDatabase(pgDb);
      execFileSync(
        path.join(pgBin, 'pg_restore.exe'),
        ['-h', '127.0.0.1', '-p', '5432', '-U', pgUser, '-d', pgDb, '--no-owner', safetyDumpPath],
        { env: pgEnv, stdio: 'inherit', windowsHide: true },
      );
      console.error('Rollback from safety backup succeeded.');
    } catch (rollbackErr) {
      console.error(
        'CRITICAL: Rollback from safety backup also failed:',
        rollbackErr?.message || rollbackErr,
      );
    }
    throw restoreErr;
  }

  updateState({ stage: 'verifying_db' });
  const verifiedSummary = verifyDatabaseCounts(pgDb);
  console.log(`      Restored database verified: ${verifiedSummary}`);
  updateState({ verifiedSummary });

  if (attachmentEntries && attachmentEntries.length > 0) {
    updateState({ stage: 'restoring_attachments' });
    const s3 = createS3Client({
      endpoint: 'http://127.0.0.1:8333',
      accessKey: cfg.S3_ACCESS_KEY,
      secretKey: cfg.S3_SECRET_KEY,
      region: cfg.S3_REGION || 'us-east-1',
    });
    const targetBucket = cfg.S3_BUCKET || 'ledgerworks-attachments';
    console.log(
      `      Restoring ${attachmentEntries.length} S3 attachment(s) into "${targetBucket}"...`,
    );
    for (const item of attachmentEntries) {
      await s3.putObject(targetBucket, item.key, item.data, item.contentType);
    }
  }

  if (args.restoreConfig && serverConfigEntries && serverConfigEntries.length > 0) {
    updateState({ stage: 'restoring_config' });
    console.log(`      Restoring server config files (saving safety copies first)...`);
    const cfgSafetyDir = path.join(safetyDir, `config-before-restore-${stamp}`);
    mkdirSync(cfgSafetyDir, { recursive: true });
    for (const existing of ['.env', 's3.json', 'Caddyfile']) {
      const p = path.join(root, existing);
      if (existsSync(p)) writeFileSync(path.join(cfgSafetyDir, existing), readFileSync(p));
    }
    for (const entry of serverConfigEntries) {
      if (entry.key.startsWith('server/')) {
        const rel = entry.key.slice('server/'.length);
        const dest = path.resolve(root, rel);
        if (!dest.startsWith(path.resolve(root) + path.sep)) continue;
        mkdirSync(path.dirname(dest), { recursive: true });
        writeFileSync(dest, entry.data);
      } else if (entry.key === 'deploy/.env' && existsSync(path.join(codeRepoDir, 'deploy'))) {
        writeFileSync(path.join(codeRepoDir, 'deploy', '.env'), entry.data);
      }
    }
    console.log(`      Config safety backup kept at: ${cfgSafetyDir}`);
  }

  if (stoppedSlot) {
    updateState({ stage: 'starting_api' });
    console.log(`[6/6] Restarting API slot "${stoppedSlot}" and verifying health...`);
    await httpJson('POST', `${CONTROL_BASE_URL}/slots/${stoppedSlot}/start`, {}, 45_000);
    stoppedSlot = null;
    const healthy = await waitForHealth(30);
    if (!healthy) {
      throw new Error(
        `API health check (${HEALTH_URL}) did not report ok within 30s after restore.`,
      );
    }
  }

  if (selectedMode === 'full') {
    updateState({ stage: 'redeploying_code' });
    console.log(`Checking out codebase from ${selectedBranch} and redeploying web+api...`);
    const gitCheckout = checkoutRestoredCodeBranch({
      repoDir: codeRepoDir,
      branchName: selectedBranch,
      remote: gitBackupRemote,
      wslDistro: gitBackupWslDistro,
    });
    updateState({
      preRestoreBranch: gitCheckout.preRestoreBranch,
      restoredBranch: gitCheckout.restoredBranch,
    });
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.join(codeRepoDir, 'deploy', 'scripts', 'deploy-live.ps1'),
        '-Targets',
        'web,api',
        '-SkipTests',
      ],
      { cwd: codeRepoDir, stdio: 'inherit', windowsHide: true },
    );
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();
  updateState({
    status: 'succeeded',
    stage: 'succeeded',
    finishedAt: finishedAt.toISOString(),
    durationMs,
  });

  console.log(
    `\nRESTORE SUCCEEDED! Branch=${selectedBranch} Mode=${selectedMode} Duration=${(durationMs / 1000).toFixed(1)}s Summary=${verifiedSummary}`,
  );
  console.log(`Safety backup kept at: ${safetyDumpPath}`);
} catch (err) {
  const finishedAt = new Date();
  const msg = String(err?.message || err).slice(0, 900);
  updateState({
    status: 'failed',
    stage: 'failed',
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    errorMessage: msg,
  });
  console.error('\nRESTORE FAILED:', msg);
  process.exitCode = 1;
} finally {
  if (stoppedSlot) {
    try {
      console.log(`Ensuring API slot "${stoppedSlot}" is restarted...`);
      await httpJson('POST', `${CONTROL_BASE_URL}/slots/${stoppedSlot}/start`, {}, 45_000);
      await waitForHealth(30);
    } catch (restartErr) {
      console.error(
        `Failed to restart API slot "${stoppedSlot}":`,
        restartErr?.message || restartErr,
      );
    }
  }
  if (lockHeld) {
    rmSync(lockPath, { force: true });
  }
  rmSync(tempDir, { recursive: true, force: true });
}
