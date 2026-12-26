import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const BACKUP_BRANCH_REGEX = /^backup\/(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})$/;
export const MAX_GITHUB_BLOB_BYTES = 95 * 1024 * 1024;
const LWENC_MAGIC = Buffer.from('LWENC1');
const LWENC_IV_LEN = 12;
const LWENC_TAG_LEN = 16;
const LWENC_HEADER_LEN = LWENC_MAGIC.length + LWENC_IV_LEN + LWENC_TAG_LEN;
const GIT_BACKUP_AUTHOR_NAME = 'LedgerWorks Backup';
const GIT_BACKUP_AUTHOR_EMAIL = 'backup@ledgerworks.local';

function pad2(num) {
  return String(num).padStart(2, '0');
}

/** Returns local calendar date key as YYYY-MM-DD. */
export function formatLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Returns local timestamped backup branch name: backup/YYYY-MM-DD_HH-MM-SS. */
export function formatBackupBranchName(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const datePart = formatLocalDateKey(d);
  const timePart = `${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
  return `backup/${datePart}_${timePart}`;
}

/** Parses a backup/YYYY-MM-DD_HH-MM-SS branch name, or returns null. */
export function parseBackupBranch(branchName) {
  if (typeof branchName !== 'string') return null;
  const trimmed = branchName.trim().replace(/^refs\/heads\//, '');
  const match = BACKUP_BRANCH_REGEX.exec(trimmed);
  if (!match) return null;
  return {
    branch: trimmed,
    dateKey: match[1],
    timeKey: match[2],
  };
}

/**
 * Selects backup branches older than the newest `keepDays` distinct calendar dates.
 * Only branches matching BACKUP_BRANCH_REGEX are ever returned; production/main/other
 * branches are never included. Returned list is sorted oldest-first.
 */
export function selectBranchesToPrune(branchNames, keepDays = 7) {
  const normalizedKeep = Math.max(1, Number.isFinite(Number(keepDays)) ? Math.floor(Number(keepDays)) : 7);
  const parsed = [];
  const uniqueDates = new Set();

  for (const name of branchNames || []) {
    const info = parseBackupBranch(name);
    if (!info) continue;
    parsed.push(info);
    uniqueDates.add(info.dateKey);
  }

  const keptDates = new Set(
    [...uniqueDates].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)).slice(0, normalizedKeep),
  );

  return parsed
    .filter((entry) => !keptDates.has(entry.dateKey))
    .sort((a, b) => {
      if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? -1 : 1;
      if (a.timeKey !== b.timeKey) return a.timeKey < b.timeKey ? -1 : 1;
      return a.branch < b.branch ? -1 : a.branch > b.branch ? 1 : 0;
    })
    .map((entry) => entry.branch);
}

/** Returns true when no Git backup has been pushed yet for today's local calendar date. */
export function isGitBackupDueToday(state, now = new Date()) {
  if (!state || typeof state.date !== 'string' || !state.date.trim()) {
    return true;
  }
  return state.date.trim() !== formatLocalDateKey(now);
}

export function readGitBackupState(statePath) {
  try {
    if (!existsSync(statePath)) return null;
    const raw = readFileSync(statePath, 'utf8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeGitBackupState(statePath, state) {
  mkdirSync(path.dirname(statePath), { recursive: true });
  const tmpPath = `${statePath}.${process.pid}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, statePath);
}

/** Encrypts plaintext using LWENC1 AES-256-GCM (SHA-256 derived key). */
export function encryptAes256Gcm(plaintextBuf, keyStr) {
  if (typeof keyStr !== 'string' || !keyStr.length) {
    throw new Error('BACKUP_ENCRYPTION_KEY is required for encryption.');
  }
  const plain = Buffer.isBuffer(plaintextBuf) ? plaintextBuf : Buffer.from(plaintextBuf);
  const key = crypto.createHash('sha256').update(keyStr).digest();
  const iv = crypto.randomBytes(LWENC_IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([LWENC_MAGIC, iv, tag, encrypted]);
}

/** Decrypts an LWENC1 AES-256-GCM payload and verifies magic header + auth tag. */
export function decryptAes256Gcm(encryptedBuf, keyStr) {
  if (typeof keyStr !== 'string' || !keyStr.length) {
    throw new Error('BACKUP_ENCRYPTION_KEY is required for decryption.');
  }
  const enc = Buffer.isBuffer(encryptedBuf) ? encryptedBuf : Buffer.from(encryptedBuf);
  if (enc.length < LWENC_HEADER_LEN) {
    throw new Error('Invalid encrypted backup: payload is shorter than LWENC1 header.');
  }
  const magic = enc.subarray(0, LWENC_MAGIC.length);
  if (!magic.equals(LWENC_MAGIC)) {
    throw new Error('Invalid encrypted backup: missing LWENC1 magic header.');
  }
  const ivStart = LWENC_MAGIC.length;
  const tagStart = ivStart + LWENC_IV_LEN;
  const dataStart = tagStart + LWENC_TAG_LEN;
  const iv = enc.subarray(ivStart, tagStart);
  const tag = enc.subarray(tagStart, dataStart);
  const ciphertext = enc.subarray(dataStart);

  const key = crypto.createHash('sha256').update(keyStr).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Converts Windows drive paths (e.g. C:\foo\bar) to WSL paths (/mnt/c/foo/bar). */
export function toWslPath(inputPath) {
  if (typeof inputPath !== 'string') return '';
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(inputPath);
  if (!match) {
    return inputPath;
  }
  const drive = match[1].toLowerCase();
  const rest = match[2].replace(/\\/g, '/').replace(/^\/+/, '');
  return rest ? `/mnt/${drive}/${rest}` : `/mnt/${drive}`;
}

/** Extracts { host, port } from SSH or HTTPS Git remote URLs. */
export function parseGitRemoteHostPort(remoteUrl) {
  const fallback = { host: 'github.com', port: 22 };
  if (typeof remoteUrl !== 'string') return fallback;
  const raw = remoteUrl.trim();
  if (!raw) return fallback;

  // SCP-style SSH URL: git@github.com:org/repo.git
  const scpMatch = /^(?:[^@/\s]+@)?([^:/\s]+):([^/].*|\/.*)$/.exec(raw);
  if (scpMatch && !raw.includes('://')) {
    return { host: scpMatch[1], port: 22 };
  }

  // Scheme URL: ssh://user@host:2222/path, https://host/path, http://host/path, git://host/path
  if (raw.includes('://')) {
    try {
      const parsed = new URL(raw);
      if (!parsed.hostname) return fallback;
      let port = parsed.port ? Number(parsed.port) : 0;
      if (!port) {
        if (parsed.protocol === 'https:') port = 443;
        else if (parsed.protocol === 'http:') port = 80;
        else if (parsed.protocol === 'git:') port = 9418;
        else port = 22;
      }
      return { host: parsed.hostname, port };
    } catch {
      return fallback;
    }
  }

  return fallback;
}

/** Checks TCP connectivity to the Git remote host/port within timeoutMs. */
export function checkInternetForGitRemote({ host = 'github.com', port = 22, timeoutMs = 5000 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };

    const socket = net.createConnection({ host, port });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function canExecuteGit(candidate) {
  if (!candidate) return false;
  try {
    execFileSync(candidate, ['--version'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

/** Detects whether to invoke git natively or via wsl.exe on Windows. */
export function detectGitRunner({ wslDistro = 'Ubuntu', gitExe } = {}) {
  const candidates = [
    gitExe,
    'git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (canExecuteGit(candidate)) {
      return { mode: 'native', exe: candidate };
    }
  }

  if (process.platform === 'win32') {
    return {
      mode: 'wsl',
      exe: 'C:\\Windows\\System32\\wsl.exe',
      distro: wslDistro,
    };
  }

  return { mode: 'native', exe: 'git' };
}

/** Executes a git command using either native git or WSL git, never inheriting stdin. */
export function runGitCommand(runner, repoDir, gitArgs, options = {}) {
  const timeout = options.timeout ?? 120_000;
  const maxBuffer = options.maxBuffer ?? 16 * 1024 * 1024;
  const execOpts = {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    timeout,
    maxBuffer,
    ...(options.env ? { env: options.env } : {}),
  };

  if (runner?.mode === 'wsl') {
    const wslRepoDir = toWslPath(repoDir);
    const args = ['-d', runner.distro || 'Ubuntu', '--', 'git', '-c', 'safe.directory=*', '-C', wslRepoDir, ...gitArgs];
    return execFileSync(runner.exe || 'C:\\Windows\\System32\\wsl.exe', args, execOpts);
  }

  const exe = runner?.exe || 'git';
  const args = ['-c', 'safe.directory=*', '-C', repoDir, ...gitArgs];
  return execFileSync(exe, args, execOpts);
}

function parseRemoteBackupBranches(lsRemoteOutput) {
  const branches = [];
  for (const line of String(lsRemoteOutput || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    const ref = parts[1] || '';
    if (ref.startsWith('refs/heads/')) {
      branches.push(ref.slice('refs/heads/'.length));
    }
  }
  return branches;
}

const WSL_COMMIT_AND_PUSH_SCRIPT = `
set -eu
REPO="$1"
DUMP_ENC="$2"
ROLES_ENC="$3"
MANIFEST="$4"
BRANCH="$5"
REMOTE="$6"
TMP_INDEX="$7"

cleanup() {
  rm -f "$TMP_INDEX"
}
trap cleanup EXIT

export GIT_INDEX_FILE="$TMP_INDEX"
rm -f "$TMP_INDEX"

git -c safe.directory=* -C "$REPO" read-tree HEAD
git -c safe.directory=* -C "$REPO" add -A

# Safety guard: ensure live .env files are never committed (while preserving .env.example)
git -c safe.directory=* -C "$REPO" rm --cached --ignore-unmatch -q -- .env deploy/.env || true
(git -c safe.directory=* -C "$REPO" ls-files -- '.env.*' '*/.env.*' | grep -vE '(^|/)\\.env\\.example$' || true) | while IFS= read -r envfile; do
  if [ -n "$envfile" ]; then
    git -c safe.directory=* -C "$REPO" rm --cached --ignore-unmatch -q -- "$envfile" || true
  fi
done

git -c safe.directory=* -C "$REPO" rm --cached --ignore-unmatch -rq -- backups/db || true

DUMP_OID=$(git -c safe.directory=* -C "$REPO" hash-object -w "$DUMP_ENC")
ROLES_OID=$(git -c safe.directory=* -C "$REPO" hash-object -w "$ROLES_ENC")
MANIFEST_OID=$(git -c safe.directory=* -C "$REPO" hash-object -w "$MANIFEST")

git -c safe.directory=* -C "$REPO" update-index --add --cacheinfo "100644,$DUMP_OID,backups/db/ledgerworks.dump.enc"
git -c safe.directory=* -C "$REPO" update-index --add --cacheinfo "100644,$ROLES_OID,backups/db/roles.sql.enc"
git -c safe.directory=* -C "$REPO" update-index --add --cacheinfo "100644,$MANIFEST_OID,backups/db/manifest.json"

TREE=$(git -c safe.directory=* -C "$REPO" write-tree)
HEAD_SHA=$(git -c safe.directory=* -C "$REPO" rev-parse HEAD)
COMMIT=$(GIT_AUTHOR_NAME="${GIT_BACKUP_AUTHOR_NAME}" GIT_AUTHOR_EMAIL="${GIT_BACKUP_AUTHOR_EMAIL}" GIT_COMMITTER_NAME="${GIT_BACKUP_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_BACKUP_AUTHOR_EMAIL}" git -c safe.directory=* -C "$REPO" commit-tree "$TREE" -p "$HEAD_SHA" -m "backup(daily): DB + codebase snapshot $BRANCH")

git -c safe.directory=* -C "$REPO" push "$REMOTE" "$COMMIT:refs/heads/$BRANCH"
printf '%s\n' "$COMMIT"
`;

/**
 * Commits the full codebase (via temporary GIT_INDEX_FILE without touching HEAD/working tree)
 * together with encrypted DB dump, roles, and manifest, pushes to a timestamped branch on
 * `remote`, and prunes remote backup/* branches older than `retentionDays` distinct dates.
 */
export function pushDbAndCodeBackupToGit({
  repoDir,
  dumpEncPath,
  rolesEncPath,
  manifestPath,
  branchName,
  remote = 'origin',
  retentionDays = 7,
  wslDistro = 'Ubuntu',
  gitExe,
}) {
  if (!parseBackupBranch(branchName)) {
    throw new Error(`Invalid backup branch name: ${branchName}`);
  }
  const dumpSize = statSync(dumpEncPath).size;
  if (dumpSize > MAX_GITHUB_BLOB_BYTES) {
    throw new Error(
      `Encrypted DB dump (${dumpSize} bytes) exceeds 95 MiB safe GitHub blob limit (${MAX_GITHUB_BLOB_BYTES} bytes).`,
    );
  }

  const runner = detectGitRunner({ wslDistro, gitExe });
  let commit = '';

  if (runner.mode === 'wsl') {
    const tmpIndex = `/tmp/lw-git-backup-index-${process.pid}-${Date.now()}`;
    const tmpScript = path.join(os.tmpdir(), `lw-git-backup-${process.pid}-${Date.now()}.sh`);
    writeFileSync(tmpScript, WSL_COMMIT_AND_PUSH_SCRIPT.replace(/\r\n/g, '\n'), 'utf8');
    let stdout = '';
    try {
      stdout = execFileSync(
        runner.exe,
        [
          '-d',
          runner.distro || 'Ubuntu',
          '--',
          'sh',
          '-eu',
          toWslPath(tmpScript),
          toWslPath(repoDir),
          toWslPath(dumpEncPath),
          toWslPath(rolesEncPath),
          toWslPath(manifestPath),
          branchName,
          remote,
          tmpIndex,
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
        },
      );
    } catch (err) {
      const stderr = String(err?.stderr || '').trim();
      const out = String(err?.stdout || '').trim();
      const detail = [stderr, out].filter(Boolean).join('\n') || err?.message || String(err);
      throw new Error(`WSL git backup push failed: ${detail}`, { cause: err });
    } finally {
      rmSync(tmpScript, { force: true });
    }
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    commit = lines.at(-1) || '';
  } else {
    const tmpIndex = path.join(os.tmpdir(), `lw-git-backup-index-${process.pid}-${Date.now()}`);
    const gitEnv = {
      ...process.env,
      GIT_INDEX_FILE: tmpIndex,
    };
    const commitEnv = {
      ...gitEnv,
      GIT_AUTHOR_NAME: GIT_BACKUP_AUTHOR_NAME,
      GIT_AUTHOR_EMAIL: GIT_BACKUP_AUTHOR_EMAIL,
      GIT_COMMITTER_NAME: GIT_BACKUP_AUTHOR_NAME,
      GIT_COMMITTER_EMAIL: GIT_BACKUP_AUTHOR_EMAIL,
    };
    try {
      runGitCommand(runner, repoDir, ['read-tree', 'HEAD'], { env: gitEnv });
      runGitCommand(runner, repoDir, ['add', '-A'], { env: gitEnv });

      runGitCommand(
        runner,
        repoDir,
        ['rm', '--cached', '--ignore-unmatch', '-q', '--', '.env', 'deploy/.env'],
        { env: gitEnv },
      );

      const envFilesOut = runGitCommand(
        runner,
        repoDir,
        ['ls-files', '--', '.env.*', '*/.env.*'],
        { env: gitEnv },
      );
      const extraEnvFiles = envFilesOut
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((f) => f && !/(^|\/)\.env\.example$/.test(f));
      if (extraEnvFiles.length > 0) {
        runGitCommand(
          runner,
          repoDir,
          ['rm', '--cached', '--ignore-unmatch', '-q', '--', ...extraEnvFiles],
          { env: gitEnv },
        );
      }

      runGitCommand(
        runner,
        repoDir,
        ['rm', '--cached', '--ignore-unmatch', '-rq', '--', 'backups/db'],
        { env: gitEnv },
      );

      const dumpOid = runGitCommand(runner, repoDir, ['hash-object', '-w', dumpEncPath], { env: gitEnv }).trim();
      const rolesOid = runGitCommand(runner, repoDir, ['hash-object', '-w', rolesEncPath], { env: gitEnv }).trim();
      const manifestOid = runGitCommand(runner, repoDir, ['hash-object', '-w', manifestPath], { env: gitEnv }).trim();

      runGitCommand(
        runner,
        repoDir,
        ['update-index', '--add', '--cacheinfo', `100644,${dumpOid},backups/db/ledgerworks.dump.enc`],
        { env: gitEnv },
      );
      runGitCommand(
        runner,
        repoDir,
        ['update-index', '--add', '--cacheinfo', `100644,${rolesOid},backups/db/roles.sql.enc`],
        { env: gitEnv },
      );
      runGitCommand(
        runner,
        repoDir,
        ['update-index', '--add', '--cacheinfo', `100644,${manifestOid},backups/db/manifest.json`],
        { env: gitEnv },
      );

      const tree = runGitCommand(runner, repoDir, ['write-tree'], { env: gitEnv }).trim();
      const headSha = runGitCommand(runner, repoDir, ['rev-parse', 'HEAD'], { env: gitEnv }).trim();
      commit = runGitCommand(
        runner,
        repoDir,
        ['commit-tree', tree, '-p', headSha, '-m', `backup(daily): DB + codebase snapshot ${branchName}`],
        { env: commitEnv },
      ).trim();

      runGitCommand(runner, repoDir, ['push', remote, `${commit}:refs/heads/${branchName}`], {
        timeout: 300_000,
      });
    } finally {
      rmSync(tmpIndex, { force: true });
    }
  }

  // Prune remote backup/* branches older than retentionDays distinct calendar dates
  const lsRemoteOut = runGitCommand(runner, repoDir, ['ls-remote', '--heads', remote, 'refs/heads/backup/*']);
  const branches = parseRemoteBackupBranches(lsRemoteOut);
  const prunedBranches = selectBranchesToPrune(branches, retentionDays);
  if (prunedBranches.length > 0) {
    runGitCommand(runner, repoDir, ['push', remote, '--delete', ...prunedBranches], {
      timeout: 120_000,
    });
  }

  return {
    branch: branchName,
    commit,
    remote,
    totalRemoteBackupBranches: Math.max(0, branches.length - prunedBranches.length),
    prunedBranches,
  };
}

/**
 * Parses `git ls-remote --heads <remote> refs/heads/backup/*` output into
 * `{ branch, commit, dateKey, timeKey }[]`, keeping only valid backup/* branches
 * and sorting newest-first.
 */
export function parseRemoteBackupBranchesWithCommits(lsRemoteOutput) {
  const entries = [];
  for (const line of String(lsRemoteOutput || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    const commit = parts[0] || '';
    const ref = parts[1] || '';
    if (!ref.startsWith('refs/heads/')) continue;
    const parsed = parseBackupBranch(ref.slice('refs/heads/'.length));
    if (!parsed) continue;
    entries.push({
      branch: parsed.branch,
      commit,
      dateKey: parsed.dateKey,
      timeKey: parsed.timeKey,
    });
  }
  entries.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1;
    if (a.timeKey !== b.timeKey) return a.timeKey < b.timeKey ? 1 : -1;
    return a.branch < b.branch ? 1 : a.branch > b.branch ? -1 : 0;
  });
  return entries;
}

/** Lists valid remote backup/* branches newest-first with commit SHAs. */
export function listRemoteGitBackupBranches({
  repoDir,
  remote = 'origin',
  wslDistro = 'Ubuntu',
  gitExe,
}) {
  const runner = detectGitRunner({ wslDistro, gitExe });
  const lsRemoteOut = runGitCommand(
    runner,
    repoDir,
    ['ls-remote', '--heads', remote, 'refs/heads/backup/*'],
    { timeout: 30_000 },
  );
  return parseRemoteBackupBranchesWithCommits(lsRemoteOut);
}

const WSL_FETCH_AND_EXTRACT_SCRIPT = `
set -eu
REPO="$1"
REMOTE="$2"
BRANCH="$3"
OUT="$4"

mkdir -p "$OUT"
git -c safe.directory=* -C "$REPO" fetch "$REMOTE" "refs/heads/$BRANCH"
FETCH_SHA=$(git -c safe.directory=* -C "$REPO" rev-parse FETCH_HEAD)
git -c safe.directory=* -C "$REPO" show "FETCH_HEAD:backups/db/ledgerworks.dump.enc" > "$OUT/ledgerworks.dump.enc"
git -c safe.directory=* -C "$REPO" show "FETCH_HEAD:backups/db/roles.sql.enc" > "$OUT/roles.sql.enc"
git -c safe.directory=* -C "$REPO" show "FETCH_HEAD:backups/db/manifest.json" > "$OUT/manifest.json"
printf '%s\n' "$FETCH_SHA"
`;

/**
 * Fetches `refs/heads/<branchName>` into FETCH_HEAD (without touching HEAD,
 * production, or the working tree), extracts raw encrypted DB artifacts +
 * manifest into `outputDir`, and verifies encrypted SHA-256 hashes if present.
 */
export function fetchAndExtractGitBackupFiles({
  repoDir,
  branchName,
  remote = 'origin',
  outputDir,
  wslDistro = 'Ubuntu',
  gitExe,
}) {
  if (!parseBackupBranch(branchName)) {
    throw new Error(`Invalid backup branch name: ${branchName}`);
  }
  mkdirSync(outputDir, { recursive: true });
  const dumpEncPath = path.join(outputDir, 'ledgerworks.dump.enc');
  const rolesEncPath = path.join(outputDir, 'roles.sql.enc');
  const manifestPath = path.join(outputDir, 'manifest.json');

  const runner = detectGitRunner({ wslDistro, gitExe });
  let fetchHeadSha = '';

  if (runner.mode === 'wsl') {
    const tmpScript = path.join(os.tmpdir(), `lw-git-extract-${process.pid}-${Date.now()}.sh`);
    writeFileSync(tmpScript, WSL_FETCH_AND_EXTRACT_SCRIPT.replace(/\r\n/g, '\n'), 'utf8');
    try {
      const stdout = execFileSync(
        runner.exe,
        [
          '-d',
          runner.distro || 'Ubuntu',
          '--',
          'sh',
          '-eu',
          toWslPath(tmpScript),
          toWslPath(repoDir),
          remote,
          branchName,
          toWslPath(outputDir),
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
        },
      );
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      fetchHeadSha = lines.at(-1) || '';
    } catch (err) {
      const stderr = String(err?.stderr || '').trim();
      const out = String(err?.stdout || '').trim();
      const detail = [stderr, out].filter(Boolean).join('\n') || err?.message || String(err);
      throw new Error(`WSL git backup fetch failed: ${detail}`, { cause: err });
    } finally {
      rmSync(tmpScript, { force: true });
    }
  } else {
    runGitCommand(runner, repoDir, ['fetch', remote, `refs/heads/${branchName}`], {
      timeout: 300_000,
    });
    fetchHeadSha = runGitCommand(runner, repoDir, ['rev-parse', 'FETCH_HEAD']).trim();
    const showBinary = (relPath) =>
      execFileSync(
        runner.exe || 'git',
        ['-c', 'safe.directory=*', '-C', repoDir, 'show', `FETCH_HEAD:${relPath}`],
        {
          encoding: undefined,
          maxBuffer: 120 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: 180_000,
        },
      );
    writeFileSync(dumpEncPath, showBinary('backups/db/ledgerworks.dump.enc'));
    writeFileSync(rolesEncPath, showBinary('backups/db/roles.sql.enc'));
    writeFileSync(manifestPath, showBinary('backups/db/manifest.json'));
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const expectedDumpSha = manifest?.files?.dump?.encryptedSha256;
  if (expectedDumpSha) {
    const actualDumpSha = crypto.createHash('sha256').update(readFileSync(dumpEncPath)).digest('hex');
    if (actualDumpSha !== expectedDumpSha) {
      throw new Error(
        `Encrypted dump SHA-256 mismatch (expected ${expectedDumpSha}, got ${actualDumpSha}).`,
      );
    }
  }
  const expectedRolesSha = manifest?.files?.roles?.encryptedSha256;
  if (expectedRolesSha) {
    const actualRolesSha = crypto.createHash('sha256').update(readFileSync(rolesEncPath)).digest('hex');
    if (actualRolesSha !== expectedRolesSha) {
      throw new Error(
        `Encrypted roles SHA-256 mismatch (expected ${expectedRolesSha}, got ${actualRolesSha}).`,
      );
    }
  }

  return {
    dumpEncPath,
    rolesEncPath,
    manifestPath,
    manifest,
    fetchHeadSha,
  };
}

const WSL_CHECKOUT_RESTORED_SCRIPT = `
set -eu
REPO="$1"
REMOTE="$2"
BRANCH="$3"
STAMP="$4"
TMP_INDEX="$5"

cleanup() {
  rm -f "$TMP_INDEX"
}
trap cleanup EXIT

PRE_BRANCH="pre-restore/$STAMP"
RESTORED_BRANCH="restored/$STAMP"

# Save current HEAD (plus any uncommitted tracked/untracked changes via temp index) so nothing is lost.
HEAD_SHA=$(git -c safe.directory=* -C "$REPO" rev-parse HEAD)
DIRTY=$(git -c safe.directory=* -C "$REPO" status --porcelain)
if [ -n "$DIRTY" ]; then
  GIT_INDEX_FILE="$TMP_INDEX" git -c safe.directory=* -C "$REPO" read-tree HEAD
  GIT_INDEX_FILE="$TMP_INDEX" git -c safe.directory=* -C "$REPO" add -A
  GIT_INDEX_FILE="$TMP_INDEX" git -c safe.directory=* -C "$REPO" rm --cached --ignore-unmatch -q -- .env deploy/.env || true
  PRE_TREE=$(GIT_INDEX_FILE="$TMP_INDEX" git -c safe.directory=* -C "$REPO" write-tree)
  PRE_COMMIT=$(GIT_AUTHOR_NAME="${GIT_BACKUP_AUTHOR_NAME}" GIT_AUTHOR_EMAIL="${GIT_BACKUP_AUTHOR_EMAIL}" GIT_COMMITTER_NAME="${GIT_BACKUP_AUTHOR_NAME}" GIT_COMMITTER_EMAIL="${GIT_BACKUP_AUTHOR_EMAIL}" git -c safe.directory=* -C "$REPO" commit-tree "$PRE_TREE" -p "$HEAD_SHA" -m "chore(restore): snapshot uncommitted state before restoring $BRANCH")
  git -c safe.directory=* -C "$REPO" branch "$PRE_BRANCH" "$PRE_COMMIT"
else
  git -c safe.directory=* -C "$REPO" branch "$PRE_BRANCH" "$HEAD_SHA"
fi

git -c safe.directory=* -C "$REPO" fetch "$REMOTE" "refs/heads/$BRANCH"
git -c safe.directory=* -C "$REPO" checkout -f -B "$RESTORED_BRANCH" FETCH_HEAD
git -c safe.directory=* -C "$REPO" rm -rf --ignore-unmatch -- backups/db || true
rm -rf "$REPO/backups/db" || true
printf '%s|%s\n' "$PRE_BRANCH" "$RESTORED_BRANCH"
`;

/**
 * Checks out a fetched backup branch onto `restored/<stamp>` after preserving
 * the prior state on `pre-restore/<stamp>`, and removes `backups/db` from the
 * working tree without touching `.env` or `node_modules`.
 */
export function checkoutRestoredCodeBranch({
  repoDir,
  branchName,
  remote = 'origin',
  wslDistro = 'Ubuntu',
  gitExe,
}) {
  if (!parseBackupBranch(branchName)) {
    throw new Error(`Invalid backup branch name: ${branchName}`);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runner = detectGitRunner({ wslDistro, gitExe });

  if (runner.mode === 'wsl') {
    const tmpIndex = `/tmp/lw-pre-restore-index-${process.pid}-${Date.now()}`;
    const tmpScript = path.join(os.tmpdir(), `lw-git-checkout-${process.pid}-${Date.now()}.sh`);
    writeFileSync(tmpScript, WSL_CHECKOUT_RESTORED_SCRIPT.replace(/\r\n/g, '\n'), 'utf8');
    try {
      const stdout = execFileSync(
        runner.exe,
        [
          '-d',
          runner.distro || 'Ubuntu',
          '--',
          'sh',
          '-eu',
          toWslPath(tmpScript),
          toWslPath(repoDir),
          remote,
          branchName,
          stamp,
          tmpIndex,
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
        },
      );
      const last = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .at(-1) || '';
      const [preRestoreBranch, restoredBranch] = last.split('|');
      return { preRestoreBranch, restoredBranch };
    } catch (err) {
      const stderr = String(err?.stderr || '').trim();
      const out = String(err?.stdout || '').trim();
      const detail = [stderr, out].filter(Boolean).join('\n') || err?.message || String(err);
      throw new Error(`WSL git code checkout failed: ${detail}`, { cause: err });
    } finally {
      rmSync(tmpScript, { force: true });
    }
  }

  const preRestoreBranch = `pre-restore/${stamp}`;
  const restoredBranch = `restored/${stamp}`;
  const headSha = runGitCommand(runner, repoDir, ['rev-parse', 'HEAD']).trim();
  const dirty = runGitCommand(runner, repoDir, ['status', '--porcelain']).trim();
  if (dirty) {
    const tmpIndex = path.join(os.tmpdir(), `lw-pre-restore-index-${process.pid}-${Date.now()}`);
    const gitEnv = { ...process.env, GIT_INDEX_FILE: tmpIndex };
    const commitEnv = {
      ...gitEnv,
      GIT_AUTHOR_NAME: GIT_BACKUP_AUTHOR_NAME,
      GIT_AUTHOR_EMAIL: GIT_BACKUP_AUTHOR_EMAIL,
      GIT_COMMITTER_NAME: GIT_BACKUP_AUTHOR_NAME,
      GIT_COMMITTER_EMAIL: GIT_BACKUP_AUTHOR_EMAIL,
    };
    try {
      runGitCommand(runner, repoDir, ['read-tree', 'HEAD'], { env: gitEnv });
      runGitCommand(runner, repoDir, ['add', '-A'], { env: gitEnv });
      runGitCommand(
        runner,
        repoDir,
        ['rm', '--cached', '--ignore-unmatch', '-q', '--', '.env', 'deploy/.env'],
        { env: gitEnv },
      );
      const tree = runGitCommand(runner, repoDir, ['write-tree'], { env: gitEnv }).trim();
      const preCommit = runGitCommand(
        runner,
        repoDir,
        ['commit-tree', tree, '-p', headSha, '-m', `chore(restore): snapshot uncommitted state before restoring ${branchName}`],
        { env: commitEnv },
      ).trim();
      runGitCommand(runner, repoDir, ['branch', preRestoreBranch, preCommit]);
    } finally {
      rmSync(tmpIndex, { force: true });
    }
  } else {
    runGitCommand(runner, repoDir, ['branch', preRestoreBranch, headSha]);
  }

  runGitCommand(runner, repoDir, ['fetch', remote, `refs/heads/${branchName}`], {
    timeout: 300_000,
  });
  runGitCommand(runner, repoDir, ['checkout', '-f', '-B', restoredBranch, 'FETCH_HEAD']);
  runGitCommand(runner, repoDir, ['rm', '-rf', '--ignore-unmatch', '--', 'backups/db']);
  rmSync(path.join(repoDir, 'backups', 'db'), { recursive: true, force: true });
  return { preRestoreBranch, restoredBranch };
}
