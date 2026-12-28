import { execFileSync, spawn } from 'node:child_process';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CADDY_ADMIN_ADDR,
  CONTROL_PORT,
  LOCK_PORT,
  SLOT_PORTS,
  VALID_SLOTS,
  assertValidSlot,
  portForSlot,
  readSlotState,
  renderCaddyfile,
  writeSlotStateAtomic,
} from './blue-green-lib.mjs';
import {
  formatLocalDateKey,
  isGitBackupDueToday,
  listRemoteGitBackupBranches,
  parseBackupBranch,
  readGitBackupState,
  writeGitBackupState,
} from './git-backup-lib.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const pgBin = path.join(root, 'pgsql', 'bin');
const pgData = path.join(root, 'pgdata');
const storageDir = path.join(root, 'storage');
const updatesDir = path.join(root, 'updates');
const logsDir = path.join(root, 'logs');
const statePath = path.join(root, 'active-slot.json');
const caddyfilePath = path.join(root, 'Caddyfile');
const caddyExe = path.join(root, 'bin', 'caddy.exe');
const nodeExe = process.execPath;

mkdirSync(logsDir, { recursive: true });
const supervisorLog = createWriteStream(path.join(logsDir, 'supervisor.log'), { flags: 'a' });
function log(msg) {
  supervisorLog.write(`[${new Date().toISOString()}] ${msg}\n`);
}

process.on('uncaughtException', (err) => {
  log(`Uncaught exception: ${err?.stack || err}`);
});
process.on('unhandledRejection', (err) => {
  log(`Unhandled rejection: ${err?.stack || err}`);
});

// Single-instance atomic lock via loopback TCP port (auto-released by OS on exit/crash)
const lockServer = net.createServer();
const gotLock = await new Promise((resolve) => {
  lockServer.once('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      resolve(false);
    } else {
      log(`Lock server error: ${err.message}`);
      resolve(true);
    }
  });
  lockServer.listen(LOCK_PORT, '127.0.0.1', () => resolve(true));
});

if (!gotLock) {
  log('Another LedgerWorks supervisor instance is already running. Exiting cleanly.');
  process.exit(0);
}

log(`LedgerWorks blue-green supervisor starting (PID ${process.pid})`);

// Ensure standard user profile paths are set even under non-interactive S4U / startup tasks
const userProfile = process.env.USERPROFILE || path.resolve(root, '..', '..', '..', '..');
const baseEnv = {
  ...process.env,
  USERPROFILE: userProfile,
  LOCALAPPDATA: process.env.LOCALAPPDATA || path.join(userProfile, 'AppData', 'Local'),
  APPDATA: process.env.APPDATA || path.join(userProfile, 'AppData', 'Roaming'),
};

const cfg = {};
for (const line of readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
  if (m) cfg[m[1]] = m[2].trim();
}

function probeHttp(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8');
        resolve({
          ok: res.statusCode === 200,
          statusCode: res.statusCode || 0,
          headers: res.headers,
          bodyText,
        });
      });
    });
    req.on('error', () => resolve({ ok: false, statusCode: 0, headers: {}, bodyText: '' }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, statusCode: 0, headers: {}, bodyText: '' });
    });
  });
}

async function httpOk(url) {
  const res = await probeHttp(url, 2000);
  return res.ok;
}

async function waitFor(fn, attempts = 30) {
  for (let i = 0; i < attempts; i++) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

writeFileSync(path.join(root, 'supervisor.pid'), String(process.pid));

function isPostgresReady() {
  try {
    execFileSync(
      path.join(pgBin, 'pg_isready.exe'),
      ['-h', '127.0.0.1', '-p', '5432', '-U', cfg.POSTGRES_USER],
      {
        env: baseEnv,
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    return true;
  } catch {
    return false;
  }
}

async function ensurePostgresRunning() {
  if (isPostgresReady()) return true;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      log(`Starting PostgreSQL 17 (attempt ${attempt}/5)...`);
      execFileSync(
        path.join(pgBin, 'pg_ctl.exe'),
        ['-D', pgData, '-l', path.join(logsDir, 'postgres.log'), '-w', '-t', '30', 'start'],
        { env: baseEnv, stdio: 'ignore', windowsHide: true },
      );
      if (isPostgresReady()) {
        log('PostgreSQL 17 is ready.');
        return true;
      }
    } catch (err) {
      log(`PostgreSQL start attempt ${attempt} failed: ${err?.message || err}`);
      if (isPostgresReady()) return true;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return isPostgresReady();
}

// 1. Ensure PostgreSQL 17 is running
await ensurePostgresRunning();

const children = new Set();
let shuttingDown = false;

function startManaged(name, cmd, args, env, cwd = root) {
  const out = createWriteStream(path.join(logsDir, `${name}.log`), { flags: 'a' });
  log(`Starting managed process: ${name}`);
  const child = spawn(cmd, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  children.add(child);
  child.on('error', (err) => {
    log(`${name} spawn error: ${err?.message || err}`);
  });
  child.on('exit', (code, signal) => {
    children.delete(child);
    out.write(`[${new Date().toISOString()}] ${name} exited with code ${code} signal ${signal}\n`);
    out.end();
    log(`${name} exited with code ${code} signal ${signal}`);
    if (!shuttingDown) {
      setTimeout(() => {
        if (!shuttingDown) startManaged(name, cmd, args, env, cwd);
      }, 3000);
    }
  });
  return child;
}

// 2. Start SeaweedFS
if (!(await httpOk('http://127.0.0.1:8333/healthz'))) {
  startManaged(
    'seaweedfs',
    path.join(root, 'bin', 'weed.exe'),
    [
      'server',
      `-dir=${storageDir}`,
      '-ip=127.0.0.1',
      '-ip.bind=127.0.0.1',
      '-s3',
      '-s3.port=8333',
      `-s3.config=${path.join(root, 's3.json')}`,
      '-master.volumeSizeLimitMB=1024',
      '-volume.port=18080',
      '-volume.max=0',
    ],
    baseEnv,
  );
  await waitFor(() => httpOk('http://127.0.0.1:8333/healthz'), 30);
}

// 3. Blue-Green Slot Management
const ngrokDomain = (cfg.NGROK_DOMAIN || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
const publicUrl =
  cfg.PUBLIC_URL || (ngrokDomain ? `https://${ngrokDomain}` : 'http://localhost:8080');

let currentState = readSlotState(statePath);
const slotRuntime = {
  blue: { child: null, desired: false, pid: null, startedAt: null, port: SLOT_PORTS.blue },
  green: { child: null, desired: false, pid: null, startedAt: null, port: SLOT_PORTS.green },
};

function slotApiDir(slot) {
  return path.join(root, 'slots', slot, 'api');
}

function slotWebDir(slot) {
  return path.join(root, 'slots', slot, 'web');
}

function buildSlotApiEnv(slot) {
  const apiDir = slotApiDir(slot);
  return {
    ...baseEnv,
    NODE_ENV: 'production',
    APP_VERSION: cfg.APP_VERSION || '1.0.0',
    DEPLOY_SLOT: slot,
    HOST: '127.0.0.1',
    PORT: String(portForSlot(slot)),
    TRUST_PROXY: 'true',
    PUBLIC_URL: publicUrl,
    LEDGERWORKS_TAILSCALE_HOST: cfg.LEDGERWORKS_TAILSCALE_HOST || 'ledgerworks-ts.localhost',
    DATABASE_URL: `postgres://ledgerworks_app:${cfg.APP_DB_PASSWORD}@127.0.0.1:5432/${cfg.POSTGRES_DB}`,
    S3_ENDPOINT: 'http://127.0.0.1:8333',
    S3_REGION: 'us-east-1',
    S3_ACCESS_KEY: cfg.S3_ACCESS_KEY,
    S3_SECRET_KEY: cfg.S3_SECRET_KEY,
    S3_BUCKET: cfg.S3_BUCKET || 'ledgerworks-attachments',
    BACKUP_S3_BUCKET: cfg.BACKUP_S3_BUCKET || 'ledgerworks-backups',
    RESTIC_REPOSITORY: cfg.RESTIC_REPOSITORY || 'D:\\LedgerWorks-Backups\\restic-repo',
    MFA_ENCRYPTION_KEY: cfg.MFA_ENCRYPTION_KEY,
    MIGRATIONS_DIR: path.join(apiDir, 'migrations'),
    UPDATES_DIR: updatesDir,
  };
}

async function probeSlotHealth(slot) {
  assertValidSlot(slot);
  const res = await probeHttp(`http://127.0.0.1:${portForSlot(slot)}/health`, 2000);
  let body = null;
  if (res.bodyText) {
    try {
      body = JSON.parse(res.bodyText);
    } catch {
      body = null;
    }
  }
  const rawSlotHeader = res.headers['x-ledgerworks-slot'];
  const slotHeader = Array.isArray(rawSlotHeader) ? rawSlotHeader[0] : rawSlotHeader || null;
  return {
    ok: res.ok && body?.status === 'ok',
    statusCode: res.statusCode,
    body,
    slotHeader,
  };
}

function spawnSlotProcess(slot) {
  const apiDir = slotApiDir(slot);
  const entry = path.join(apiDir, 'dist', 'index.js');
  const out = createWriteStream(path.join(logsDir, `api-${slot}.log`), { flags: 'a' });
  log(`Starting API slot ${slot} on 127.0.0.1:${portForSlot(slot)}`);

  const child = spawn(nodeExe, [entry], {
    cwd: apiDir,
    env: buildSlotApiEnv(slot),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  children.add(child);

  slotRuntime[slot].child = child;
  slotRuntime[slot].pid = child.pid ?? null;
  slotRuntime[slot].startedAt = new Date().toISOString();

  child.on('error', (err) => {
    log(`api-${slot} spawn error: ${err?.message || err}`);
  });
  child.on('exit', (code, signal) => {
    children.delete(child);
    if (slotRuntime[slot].child === child) {
      slotRuntime[slot].child = null;
      slotRuntime[slot].pid = null;
    }
    out.write(
      `[${new Date().toISOString()}] api-${slot} exited with code ${code} signal ${signal}\n`,
    );
    out.end();
    log(`api-${slot} exited with code ${code} signal ${signal}`);
    if (!shuttingDown && slotRuntime[slot].desired) {
      setTimeout(() => {
        if (!shuttingDown && slotRuntime[slot].desired && !slotRuntime[slot].child) {
          spawnSlotProcess(slot);
        }
      }, 3000);
    }
  });

  return child;
}

async function startSlot(slot) {
  assertValidSlot(slot);
  const entry = path.join(slotApiDir(slot), 'dist', 'index.js');
  if (!existsSync(entry)) {
    throw new Error(`Cannot start slot "${slot}": missing ${entry}`);
  }

  slotRuntime[slot].desired = true;
  const already = await probeSlotHealth(slot);
  if (already.ok) {
    return {
      ok: true,
      slot,
      port: portForSlot(slot),
      pid: slotRuntime[slot].pid,
      alreadyRunning: true,
    };
  }

  if (!slotRuntime[slot].child) {
    spawnSlotProcess(slot);
  }

  const becameHealthy = await waitFor(async () => (await probeSlotHealth(slot)).ok, 30);
  if (!becameHealthy) {
    await stopSlot(slot);
    throw new Error(
      `Slot "${slot}" failed to become healthy on port ${portForSlot(slot)} within 30s`,
    );
  }

  return {
    ok: true,
    slot,
    port: portForSlot(slot),
    pid: slotRuntime[slot].pid,
    alreadyRunning: false,
  };
}

function killOrphanedSlotProcesses(slot) {
  if (process.platform !== 'win32') return;
  try {
    const pattern = `*LedgerWorks\\\\server\\\\slots\\\\${slot}\\\\api*`;
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '${pattern}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
      ],
      { env: baseEnv, stdio: 'ignore', windowsHide: true },
    );
  } catch (err) {
    log(`Fallback orphan kill for slot ${slot} failed: ${err?.message || err}`);
  }
}

async function stopSlot(slot) {
  assertValidSlot(slot);
  slotRuntime[slot].desired = false;
  const child = slotRuntime[slot].child;
  if (child) {
    log(`Stopping API slot ${slot} (PID ${child.pid})`);
    try {
      child.kill();
    } catch {
      // Process may have already exited.
    }
  }

  let stopped = await waitFor(async () => !(await probeSlotHealth(slot)).ok, 5);
  if (!stopped) {
    killOrphanedSlotProcesses(slot);
    stopped = await waitFor(async () => !(await probeSlotHealth(slot)).ok, 5);
  }

  if (slotRuntime[slot].child === child) {
    slotRuntime[slot].child = null;
    slotRuntime[slot].pid = null;
  }
  return { ok: true, slot, stopped };
}

async function applyCaddyForSlot(slot) {
  assertValidSlot(slot);
  const rendered = renderCaddyfile({ rootDir: root, activeSlot: slot });
  const tmpCaddyfile = `${caddyfilePath}.tmp`;
  writeFileSync(tmpCaddyfile, rendered, 'utf8');

  execFileSync(caddyExe, ['validate', '--config', tmpCaddyfile, '--adapter', 'caddyfile'], {
    env: baseEnv,
    stdio: 'pipe',
    windowsHide: true,
  });
  renameSync(tmpCaddyfile, caddyfilePath);

  const adminUp = await httpOk(`http://${CADDY_ADMIN_ADDR}/config/`);
  if (adminUp) {
    log(`Reloading Caddy config for slot ${slot}`);
    execFileSync(
      caddyExe,
      ['reload', '--config', caddyfilePath, '--adapter', 'caddyfile', '--force'],
      {
        env: baseEnv,
        stdio: 'pipe',
        windowsHide: true,
      },
    );
    return;
  }

  if (await httpOk('http://127.0.0.1:8080/api/health')) {
    log('Existing Caddy detected without admin endpoint; restarting Caddy with admin enabled');
    if (process.platform === 'win32') {
      try {
        execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `Get-Process -Name 'caddy' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*LedgerWorks*server*' } | Stop-Process -Force -ErrorAction SilentlyContinue`,
          ],
          { env: baseEnv, stdio: 'ignore', windowsHide: true },
        );
      } catch {
        // Ignore errors stopping pre-existing Caddy process.
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  startManaged('caddy', caddyExe, ['run', '--config', caddyfilePath], baseEnv);
  const ready = await waitFor(() => httpOk('http://127.0.0.1:8080/api/health'), 20);
  if (!ready) {
    throw new Error('Caddy failed to become healthy on http://127.0.0.1:8080/api/health');
  }
}

let switchInFlight = false;

async function switchSlot({ target, release = null, keepStandby = false, drainSeconds = 5 }) {
  if (switchInFlight) {
    const err = new Error('Another slot switch is already in progress');
    err.statusCode = 409;
    throw err;
  }

  switchInFlight = true;
  try {
    assertValidSlot(target);
    const webIndex = path.join(slotWebDir(target), 'index.html');
    if (!existsSync(webIndex)) {
      const err = new Error(`Target slot "${target}" is missing ${webIndex}`);
      err.statusCode = 400;
      throw err;
    }

    const slotHealth = await probeSlotHealth(target);
    if (!slotHealth.ok) {
      const err = new Error(
        `Target slot "${target}" is not healthy on port ${portForSlot(target)} (HTTP ${slotHealth.statusCode})`,
      );
      err.statusCode = 409;
      throw err;
    }

    const oldSlot = currentState.active;
    await applyCaddyForSlot(target);

    const verifyOk = await waitFor(async () => {
      const res = await probeHttp('http://127.0.0.1:8080/api/health', 2000);
      if (!res.ok) return false;
      const webSlotRaw = res.headers['x-ledgerworks-web-slot'];
      const webSlot = Array.isArray(webSlotRaw) ? webSlotRaw[0] : webSlotRaw;
      const apiSlotRaw = res.headers['x-ledgerworks-slot'];
      const apiSlot = Array.isArray(apiSlotRaw) ? apiSlotRaw[0] : apiSlotRaw;
      if (webSlot !== target) return false;
      if (apiSlot && apiSlot !== target) return false;
      return true;
    }, 10);

    if (!verifyOk) {
      throw new Error(
        `Caddy reload did not route http://127.0.0.1:8080/api/health to slot "${target}"`,
      );
    }

    const nextPrevious = oldSlot && oldSlot !== target ? oldSlot : currentState.previous;
    const nextReleases = { ...(currentState.releases || {}) };
    if (release && typeof release === 'object') {
      nextReleases[target] = release;
    }

    currentState = writeSlotStateAtomic(statePath, {
      active: target,
      previous: nextPrevious,
      updatedAt: new Date().toISOString(),
      releases: nextReleases,
    });

    log(`Switched active slot: ${oldSlot} -> ${target} (keepStandby=${Boolean(keepStandby)})`);

    if (!keepStandby && oldSlot && oldSlot !== target) {
      const drainMs = Math.max(0, Number(drainSeconds) || 0) * 1000;
      if (drainMs > 0) {
        log(`Draining previous slot ${oldSlot} for ${drainMs}ms before stopping...`);
        await new Promise((r) => setTimeout(r, drainMs));
      }
      await stopSlot(oldSlot);
    }

    return {
      ok: true,
      active: currentState.active,
      previous: currentState.previous,
      port: portForSlot(currentState.active),
      keptStandby: Boolean(keepStandby),
      updatedAt: currentState.updatedAt,
    };
  } finally {
    switchInFlight = false;
  }
}

async function getStatusSnapshot() {
  const [blueHealth, greenHealth, caddyAdminOk, caddyProxyOk] = await Promise.all([
    probeSlotHealth('blue'),
    probeSlotHealth('green'),
    httpOk(`http://${CADDY_ADMIN_ADDR}/config/`),
    httpOk('http://127.0.0.1:8080/api/health'),
  ]);
  const healthMap = { blue: blueHealth, green: greenHealth };
  const slots = {};
  for (const slot of VALID_SLOTS) {
    slots[slot] = {
      port: portForSlot(slot),
      active: currentState.active === slot,
      previous: currentState.previous === slot,
      desired: slotRuntime[slot].desired,
      pid: slotRuntime[slot].pid,
      startedAt: slotRuntime[slot].startedAt,
      healthy: healthMap[slot].ok,
      statusCode: healthMap[slot].statusCode,
      slotHeader: healthMap[slot].slotHeader,
      release: currentState.releases?.[slot] ?? null,
    };
  }
  return {
    supervisorPid: process.pid,
    active: currentState.active,
    previous: currentState.previous,
    ports: { ...SLOT_PORTS },
    caddyHealthy: caddyAdminOk && caddyProxyOk,
    caddyAdminOk,
    caddyProxyOk,
    updatedAt: currentState.updatedAt,
    slots,
  };
}

// Start active slot + Caddy
await startSlot(currentState.active);
await applyCaddyForSlot(currentState.active);

// 4. Start permanent ngrok static-domain tunnel if configured (without duplicating an existing tunnel)
const ngrokExe = path.join(root, 'bin', 'ngrok.exe');
if (cfg.NGROK_AUTHTOKEN && ngrokDomain && existsSync(ngrokExe)) {
  if (!(await httpOk('http://127.0.0.1:4040/api/tunnels'))) {
    startManaged(
      'ngrok',
      ngrokExe,
      ['http', 'http://127.0.0.1:8080', `--url=https://${ngrokDomain}`, '--log=stdout'],
      { ...baseEnv, NGROK_AUTHTOKEN: cfg.NGROK_AUTHTOKEN },
    );
  } else {
    log('Existing ngrok tunnel detected on 127.0.0.1:4040; reusing it.');
  }
}

// 5. Start ChatGPT OAuth 2.1 + MCP Bridge on 127.0.0.1:8090
const mcpBridgeScript = path.join(root, 'mcp-chatgpt-bridge.mjs');
if (existsSync(mcpBridgeScript) && !(await httpOk('http://127.0.0.1:8090/health'))) {
  startManaged('mcp-bridge', nodeExe, [mcpBridgeScript], baseEnv, root);
  await waitFor(() => httpOk('http://127.0.0.1:8090/health'), 15);
}

// 6. Start loopback Blue-Green HTTP Control Plane on 127.0.0.1:48081
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        req.destroy();
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function writeJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

const controlServer = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${CONTROL_PORT}`);
    if (req.method === 'GET' && url.pathname === '/status') {
      const status = await getStatusSnapshot();
      writeJson(res, 200, status);
      return;
    }

    const startMatch = url.pathname.match(/^\/slots\/(blue|green)\/start$/);
    if (req.method === 'POST' && startMatch) {
      const result = await startSlot(startMatch[1]);
      writeJson(res, 200, result);
      return;
    }

    const stopMatch = url.pathname.match(/^\/slots\/(blue|green)\/stop$/);
    if (req.method === 'POST' && stopMatch) {
      const slot = stopMatch[1];
      const body = await readJsonBody(req);
      if (slot === currentState.active && !body?.force) {
        writeJson(res, 409, {
          ok: false,
          error: `Refusing to stop active slot "${slot}" without force=true`,
        });
        return;
      }
      const result = await stopSlot(slot);
      writeJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/switch') {
      const body = await readJsonBody(req);
      const result = await switchSlot({
        target: body?.target,
        release: body?.release ?? null,
        keepStandby: Boolean(body?.keepStandby),
        drainSeconds: body?.drainSeconds ?? 5,
      });
      writeJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/backups/trigger-if-due') {
      const body = await readJsonBody(req).catch(() => ({}));
      const result = triggerBackupIfDue({
        reason: typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'api',
        force: Boolean(body?.force),
      });
      const code = result.status === 'started' || result.status === 'already_running' ? 202 : 200;
      writeJson(res, code, result);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/backups/git-branches') {
      const remote = cfg.GIT_BACKUP_REMOTE || 'origin';
      const wslDistro = cfg.GIT_BACKUP_WSL_DISTRO || 'Ubuntu';
      const codeRepoDir =
        cfg.CODE_REPO_DIR ||
        'C:\\Users\\User\\Downloads\\constructionAccounting-production\\constructionAccounting-production';
      const lastGitBackup = readGitBackupState(path.join(root, 'last-git-backup.json'));
      const restoreState = readGitBackupState(path.join(root, 'last-git-restore.json'));
      try {
        const branches = listRemoteGitBackupBranches({
          repoDir: codeRepoDir,
          remote,
          wslDistro,
        });
        writeJson(res, 200, {
          ok: true,
          available: true,
          remote,
          branches,
          lastGitBackup,
          restoreState,
          restoreInFlight,
        });
      } catch (err) {
        writeJson(res, 200, {
          ok: true,
          available: true,
          remote,
          branches: [],
          lastGitBackup,
          restoreState,
          restoreInFlight,
          error: String(err?.message || err).slice(0, 500),
        });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/backups/restore-status') {
      const restoreState = readGitBackupState(path.join(root, 'last-git-restore.json'));
      writeJson(res, 200, {
        ok: true,
        inFlight: restoreInFlight,
        restoreState,
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/backups/restore-git') {
      const body = await readJsonBody(req);
      const branch = typeof body?.branch === 'string' ? body.branch.trim() : '';
      const mode = body?.mode === 'full' ? 'full' : 'db';
      if (!parseBackupBranch(branch)) {
        writeJson(res, 400, { ok: false, error: `Invalid backup branch name: ${branch}` });
        return;
      }
      if (restoreInFlight || backupInFlight) {
        writeJson(res, 409, {
          ok: false,
          error: 'Another backup or restore operation is already running.',
        });
        return;
      }
      restoreInFlight = true;
      const startedAt = new Date().toISOString();
      const restoreStatePath = path.join(root, 'last-git-restore.json');
      writeGitBackupState(restoreStatePath, {
        status: 'running',
        stage: 'starting',
        branch,
        mode,
        startedAt,
        finishedAt: null,
        durationMs: null,
        safetyDumpPath: null,
        verifiedSummary: null,
        preRestoreBranch: null,
        restoredBranch: null,
        errorMessage: null,
      });
      const logStream = createWriteStream(path.join(logsDir, 'restore.log'), { flags: 'a' });
      logStream.write(
        `\n[${startedAt}] Starting Git restore (branch=${branch}, mode=${mode})...\n`,
      );
      const job = spawn(
        nodeExe,
        [path.join(root, 'restore-from-git.mjs'), '--branch', branch, '--mode', mode, '--yes'],
        {
          cwd: root,
          env: baseEnv,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      job.stdout.pipe(logStream);
      job.stderr.pipe(logStream);
      job.on('exit', (code) => {
        logStream.write(`[${new Date().toISOString()}] Git restore exited with code ${code}\n`);
        logStream.end();
        restoreInFlight = false;
      });
      writeJson(res, 202, { ok: true, status: 'started', branch, mode });
      return;
    }

    writeJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
    log(`Control API error (${req.method} ${req.url}): ${err?.stack || err}`);
    writeJson(res, statusCode, { ok: false, error: err?.message || String(err) });
  }
});

await new Promise((resolve, reject) => {
  controlServer.once('error', reject);
  controlServer.listen(CONTROL_PORT, '127.0.0.1', resolve);
});
log(`Blue-green control plane listening on http://127.0.0.1:${CONTROL_PORT}`);
log(`All LedgerWorks services initialized (active slot: ${currentState.active}).`);

// Watchdog: keep PostgreSQL alive if it ever stops unexpectedly
setInterval(() => {
  if (shuttingDown) return;
  if (!isPostgresReady()) {
    log('PostgreSQL health check failed; attempting restart...');
    ensurePostgresRunning().catch((err) =>
      log(`PostgreSQL watchdog error: ${err?.message || err}`),
    );
  }
}, 30_000);

// 7. Automatic daily encrypted backup scheduler (DB + storage + Git branch + complete repo; every 24h, login & internet catch-up)
const DAILY_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
let backupInFlight = false;
let restoreInFlight = false;
function readLastBackupMs() {
  const marker = path.join(root, 'last-backup.txt');
  if (!existsSync(marker)) return 0;
  const parsed = Date.parse(readFileSync(marker, 'utf8').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function triggerBackupIfDue({ reason = '24h-timer', force = false } = {}) {
  if (shuttingDown) {
    return { ok: false, status: 'shutting_down' };
  }
  const now = new Date();
  const todayKey = formatLocalDateKey(now);
  const lastMs = readLastBackupMs();
  const lastBackupAt = lastMs > 0 ? new Date(lastMs).toISOString() : null;
  const gitState = readGitBackupState(path.join(root, 'last-git-backup.json'));
  const lastGitBackupDate = typeof gitState?.date === 'string' ? gitState.date : null;
  const gitBackupEnabled = !['false', '0', 'no'].includes(
    String(cfg.GIT_BACKUP_ENABLED ?? 'true').toLowerCase(),
  );

  if (backupInFlight) {
    return { ok: true, status: 'already_running', lastBackupAt, lastGitBackupDate };
  }
  const ageMs = Date.now() - lastMs;
  const localDue =
    lastMs <= 0 ||
    ageMs >= DAILY_BACKUP_INTERVAL_MS ||
    formatLocalDateKey(new Date(lastMs)) !== todayKey;
  const gitDue = gitBackupEnabled && isGitBackupDueToday(gitState, now);

  if (!force && !localDue && !gitDue) {
    return {
      ok: true,
      status: 'not_due',
      lastBackupAt,
      lastGitBackupDate,
      nextDueAt: new Date(lastMs + DAILY_BACKUP_INTERVAL_MS).toISOString(),
    };
  }

  backupInFlight = true;
  const logStream = createWriteStream(path.join(logsDir, 'backup.log'), { flags: 'a' });
  const scriptArgs = [path.join(root, 'backup-run.mjs'), ...(force ? [] : ['--if-due'])];
  logStream.write(
    `\n[${new Date().toISOString()}] Starting daily DB+code backup (reason=${reason}, localDue=${localDue}, gitDue=${gitDue}, force=${force})...\n`,
  );
  const job = spawn(nodeExe, scriptArgs, {
    cwd: root,
    env: baseEnv,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  job.stdout.pipe(logStream);
  job.stderr.pipe(logStream);
  job.on('exit', (code) => {
    logStream.write(`[${new Date().toISOString()}] Daily backup exited with code ${code}\n`);
    logStream.end();
    backupInFlight = false;
  });
  return { ok: true, status: 'started', reason, lastBackupAt, lastGitBackupDate, localDue, gitDue };
}

function scheduleDailyBackup() {
  triggerBackupIfDue({ reason: '24h-timer' });
}
setTimeout(scheduleDailyBackup, 60_000);
setInterval(scheduleDailyBackup, 15 * 60 * 1000);

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  slotRuntime.blue.desired = false;
  slotRuntime.green.desired = false;
  log('Shutting down LedgerWorks blue-green supervisor...');
  try {
    controlServer.close();
  } catch {
    // Best-effort shutdown.
  }
  try {
    lockServer.close();
  } catch {
    // Best-effort shutdown.
  }
  for (const c of children) {
    try {
      c.kill();
    } catch {
      // Child may have already exited.
    }
  }
  try {
    execFileSync(path.join(pgBin, 'pg_ctl.exe'), ['-D', pgData, '-m', 'fast', 'stop'], {
      env: baseEnv,
      stdio: 'ignore',
      windowsHide: true,
    });
  } catch {
    // PostgreSQL may already be stopped.
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
