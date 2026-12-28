import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const deployDir = path.join(repoRoot, 'deploy');
const desktopDir = path.join(repoRoot, 'apps/desktop');

function parseArgs(argv) {
  const desktopPkg = JSON.parse(readFileSync(path.join(desktopDir, 'package.json'), 'utf8'));
  let version = desktopPkg.version || '1.0.0';
  let platform = 'linux/amd64';
  let skipDocker = false;
  let skipWinExe = false;
  let withRemoteImages = false;

  for (const arg of argv) {
    if (arg.startsWith('--version=')) version = arg.slice('--version='.length).trim();
    else if (arg.startsWith('--platform=')) platform = arg.slice('--platform='.length).trim();
    else if (arg === '--skip-docker') skipDocker = true;
    else if (arg === '--skip-win-exe') skipWinExe = true;
    else if (arg === '--with-remote-images') withRemoteImages = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node deploy/scripts/build-client-bundle.mjs [options]

Options:
  --version=<ver>       Release version tag (default: ${version})
  --platform=<plat>     Target Docker platform (default: linux/amd64)
  --with-remote-images  Also pull & export Tailscale, Cloudflare Tunnel, and ngrok images
  --skip-docker         Skip building/exporting Docker images
  --skip-win-exe        Skip packaging Windows Desktop NSIS installer
`);
      process.exit(0);
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }
  return { version, platform, skipDocker, skipWinExe, withRemoteImages };
}

function runCmd(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: repoRoot, stdio: 'inherit', ...opts });
}

function stripComposeBuilds(composeRaw, version) {
  let out = composeRaw;
  out = out.replace(/^x-api-build:\s*&api-build\r?\n(?:[ \t]+.*\r?\n)+/m, '');
  out = out.replace(/^[ \t]+build:\s*\*api-build\r?\n/gm, '');
  out = out.replace(/^[ \t]+build:\r?\n(?:[ \t]+(?:context|dockerfile):.*\r?\n)+/gm, '');
  out = out.replaceAll('${APP_VERSION:-0.0.0}', `\${APP_VERSION:-${version}}`);

  if (
    /^\s+build:/m.test(out) ||
    /Dockerfile/i.test(out) ||
    !/^services:/m.test(out) ||
    !/^ {2}postgres:/m.test(out) ||
    !/^ {2}storage:/m.test(out) ||
    !/^ {2}api:/m.test(out) ||
    !/^ {2}web:/m.test(out)
  ) {
    throw new Error(
      'Generated client docker-compose.yml is malformed or still contains build directives',
    );
  }
  return out;
}

function buildClientEnvExample(rawEnvExample, version) {
  return rawEnvExample
    .replace(/^LEDGERWORKS_HOST=.*$/m, 'LEDGERWORKS_HOST=ledgerworks.office.local')
    .replace(/^HTTP_PORT=.*$/m, 'HTTP_PORT=80')
    .replace(/^HTTPS_PORT=.*$/m, 'HTTPS_PORT=443')
    .replace(/^APP_VERSION=.*$/m, `APP_VERSION=${version}`)
    .replace(/^# PUBLIC_URL=.*$/m, 'PUBLIC_URL=https://ledgerworks.office.local');
}

function writeStartScripts(scriptsDir, imageArchiveName) {
  const startPs1 = [
    'param(',
    '  [switch]$SkipImageLoad',
    ')',
    '$ErrorActionPreference = "Stop"',
    '$BundleRoot = Split-Path -Parent $PSScriptRoot',
    'Set-Location $BundleRoot',
    '',
    'Write-Host "=== LedgerWorks Zero-Source Client Setup ===" -ForegroundColor Cyan',
    '',
    'if (-not $SkipImageLoad) {',
    '  $Archive = Join-Path $BundleRoot "images\\' + imageArchiveName + '"',
    '  if (-not (Test-Path $Archive)) { throw "Missing image archive: $Archive" }',
    '  Write-Host "Loading pre-built Docker images from $Archive ..."',
    '  docker load -i $Archive',
    '  if ($LASTEXITCODE -ne 0) { throw "docker load failed" }',
    '}',
    '',
    '$EnvFile = Join-Path $BundleRoot "deploy\\.env"',
    'if (-not (Test-Path $EnvFile)) {',
    '  node "deploy\\scripts\\init-env.mjs"',
    '  Write-Host ""',
    '  Write-Host "IMPORTANT: Created deploy\\.env with fresh random encryption keys." -ForegroundColor Yellow',
    '  Write-Host "Edit deploy\\.env now to set LEDGERWORKS_HOST, PUBLIC_URL, and SMTP_* settings,"',
    '  Write-Host "then press Enter to start LedgerWorks (and back up deploy\\.env off this PC!)."',
    '  Read-Host "Press Enter once deploy\\.env is reviewed"',
    '}',
    '',
    'Write-Host "Starting LedgerWorks containers..."',
    'docker compose -f deploy/docker-compose.yml up -d --wait',
    'if ($LASTEXITCODE -ne 0) { throw "docker compose up failed" }',
    '',
    'Write-Host "Exporting Caddy Root CA certificate to ledgerworks-ca.crt..."',
    'docker compose -f deploy/docker-compose.yml cp web:/data/caddy/pki/authorities/local/root.crt ./ledgerworks-ca.crt',
    '',
    'Write-Host "Checking service status..."',
    'docker compose -f deploy/docker-compose.yml ps -a',
    'Write-Host ""',
    'Write-Host "Setup complete! Next run: .\\scripts\\create-first-owner.ps1" -ForegroundColor Green',
    '',
  ].join('\n');

  writeFileSync(path.join(scriptsDir, 'start-client.ps1'), startPs1, 'utf8');

  const createOwnerPs1 = [
    '$ErrorActionPreference = "Stop"',
    '$BundleRoot = Split-Path -Parent $PSScriptRoot',
    'Set-Location $BundleRoot',
    '',
    '$Email = Read-Host "Owner email (e.g. owner@clientcompany.in)"',
    '$Name = Read-Host "Owner full name (e.g. Managing Director)"',
    '$SecurePw = Read-Host "Initial password (12+ chars)" -AsSecureString',
    '$Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePw)',
    'try {',
    '  $PlainPw = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)',
    '} finally {',
    '  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)',
    '}',
    '',
    'if ($PlainPw.Length -lt 12) { throw "Password must be at least 12 characters." }',
    '',
    '$PlainPw | docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js create-user --email "$Email" --name "$Name" --password-stdin --owner',
    'if ($LASTEXITCODE -ne 0) { throw "create-user failed" }',
    '',
    'docker compose -f deploy/docker-compose.yml exec -T api node dist/cli.js require-mfa --email "$Email"',
    'if ($LASTEXITCODE -ne 0) { throw "require-mfa failed" }',
    '',
    'Write-Host ""',
    'Write-Host "First Group Owner created and MFA enforced for $Email." -ForegroundColor Green',
    'Write-Host "Open your browser / Windows Desktop app and sign in to create your first company (/companies)."',
    '',
  ].join('\n');

  writeFileSync(path.join(scriptsDir, 'create-first-owner.ps1'), createOwnerPs1, 'utf8');

  const startSh = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'BUNDLE_ROOT="$(cd "$(dirname "$0")/.." && pwd)"',
    'cd "$BUNDLE_ROOT"',
    '',
    'if [[ -f "images/' + imageArchiveName + '" ]]; then',
    '  echo "Loading pre-built Docker images..."',
    '  docker load -i "images/' + imageArchiveName + '"',
    'fi',
    '',
    'if [[ ! -f "deploy/.env" ]]; then',
    '  node deploy/scripts/init-env.mjs',
    '  echo "Created deploy/.env. Review LEDGERWORKS_HOST, PUBLIC_URL, and SMTP_* before going live!"',
    'fi',
    '',
    'docker compose -f deploy/docker-compose.yml up -d --wait',
    'docker compose -f deploy/docker-compose.yml cp web:/data/caddy/pki/authorities/local/root.crt ./ledgerworks-ca.crt',
    'docker compose -f deploy/docker-compose.yml ps -a',
    '',
  ].join('\n');

  writeFileSync(path.join(scriptsDir, 'start-client.sh'), startSh, {
    encoding: 'utf8',
    mode: 0o755,
  });
}

function writeClientSetupGuide(bundleDir, version, imageArchiveName, hasWinExe) {
  const exeStatus = hasWinExe
    ? '`windows-app/LedgerWorks-Setup-' + version + '.exe` is included and ready for staff PCs.'
    : '`windows-app/` contains `BUILD-ON-WINDOWS.txt` (run `pnpm --filter @ledgerworks/desktop run package:win` on a Windows PC/CI with Authenticode cert to produce `LedgerWorks-Setup-' +
      version +
      '.exe`).';

  const guide = [
    '# LedgerWorks Client Setup Guide (Zero Source Code Bundle — v' + version + ')',
    '',
    'This folder contains **compiled production containers and operational scripts only** — zero application source code (no `.ts`, `.tsx`, `apps/`, or `packages/`).',
    '',
    '---',
    '',
    '## Folder Contents',
    '',
    '- `images/' +
      imageArchiveName +
      '` — Pre-built Linux/amd64 container images (`postgres`, `api`, `web`, `storage`)',
    '- `deploy/` — Build-free `docker-compose.yml`, `.env.example`, backup/cron scripts',
    '- `scripts/` — `start-client.ps1`, `create-first-owner.ps1`, `start-client.sh`',
    '- `windows-app/` — ' + exeStatus,
    '- `docs/` — Deployment Guide PDF, Customer User Manual PDF, Go-Live Checklist',
    '',
    '---',
    '',
    '## Step 1: Start the Server on Client Windows PC (Docker Desktop) or Linux Server',
    '',
    'Prerequisites on target server: **Docker** (Docker Desktop with WSL2 on Windows, or Docker Engine on Linux) and **Node.js >= 22**.',
    '',
    '### Option A — Windows PC Server (PowerShell)',
    '1. Copy this `ledgerworks-client-' + version + '` folder to `C:\\LedgerWorks`.',
    '2. Run:',
    '   ```powershell',
    '   cd C:\\LedgerWorks',
    '   .\\scripts\\start-client.ps1',
    '   ```',
    '3. When `deploy\\.env` is created for the first time, review:',
    '   - `LEDGERWORKS_HOST` (e.g. `ledgerworks.office.local` or LAN IP)',
    '   - `HTTP_PORT=80`, `HTTPS_PORT=443`',
    '   - `PUBLIC_URL` (e.g. `https://ledgerworks.office.local`)',
    '   - Real `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`',
    '4. **Back up `deploy\\.env` off-server** (contains `MFA_ENCRYPTION_KEY` and `BACKUP_ENCRYPTION_KEY`).',
    '',
    '### Option B — Linux Server (Bash)',
    '```sh',
    './scripts/start-client.sh',
    '```',
    '',
    '---',
    '',
    '## Step 2: Create the First Owner User (Initial Setup)',
    '',
    'On a fresh database, no users exist yet. Run:',
    '',
    '```powershell',
    '.\\scripts\\create-first-owner.ps1',
    '```',
    '',
    '*(Or directly: `docker compose -f deploy/docker-compose.yml exec -i api node dist/cli.js create-user --email owner@client.in --name "Director" --password-stdin --owner` followed by `require-mfa`.)*',
    '',
    '---',
    '',
    '## Step 3: Trust HTTPS Certificate on All Devices (Zero Warnings)',
    '',
    'The startup script exports `ledgerworks-ca.crt`. Install it on every client device:',
    '',
    '- **Windows 10/11 Staff PCs (Admin PowerShell):**',
    '  ```powershell',
    '  Import-Certificate -FilePath "C:\\Temp\\ledgerworks-ca.crt" -CertStoreLocation "Cert:\\LocalMachine\\Root"',
    '  ```',
    '- **macOS:** `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ./ledgerworks-ca.crt`',
    '- **Linux:** `sudo cp ledgerworks-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates`',
    '- **iPhone / iPad:** AirDrop `ledgerworks-ca.crt` → **Settings → General → VPN & Device Management** (install profile) → **Settings → General → About → Certificate Trust Settings** → **Enable full trust** → open Safari → **Add to Home Screen**.',
    '- **Android:** **Settings → Security → Encryption & credentials → Install a certificate → CA certificate** → select `ledgerworks-ca.crt` → open Chrome → **Install app**.',
    '',
    '---',
    '',
    '## Step 4: Set Up First Company, Books & Staff in the App',
    '',
    '1. Open `https://<LEDGERWORKS_HOST>` and sign in with the Owner account created in Step 2.',
    '2. Enroll your two-step TOTP authenticator app in **Security settings** (`/security`).',
    '3. Open **Companies** (`/companies`) → **New company**: enter legal name, short code, GSTIN, state, and Financial Year.',
    '4. Configure **Chart of accounts** (`/chart`), **Opening balances** (`/opening-balances`), **Tax codes** (`/tax-codes`), **TDS & summaries** (`/tds`), and **Projects** (`/projects`).',
    '5. Open **Users** (`/users`) → **Invite user** to onboard staff (`accountant`).',
    '',
    '---',
    '',
    '## Step 5: Install Windows Desktop App on Staff PCs (Optional Offline Mode)',
    '',
    '1. Trust `ledgerworks-ca.crt` on the staff Windows PC (Step 3).',
    '2. Run `LedgerWorks-Setup-' +
      version +
      '.exe` (creates Desktop & Start Menu shortcuts — zero source code installed).',
    '3. Enter your Office LAN URL (and optional Tailscale URL) on `/server`.',
    '4. Staff signs in → copy Device ID on `/home` → Owner opens `/devices`, assigns a unique voucher prefix (e.g. `PC1`), and clicks **Approve**.',
    '5. Staff clicks **Check again** → status becomes **Offline ready**.',
    '',
    '### Optional: Permanent Remote Access URL (ngrok / Tailscale / Cloudflare)',
    '',
    '- For a permanent random URL that survives ISP IP changes (no domain purchase required), set `NGROK_AUTHTOKEN`, `NGROK_DOMAIN`, and `PUBLIC_URL` in `deploy/.env` and start `docker compose -f deploy/docker-compose.yml --profile ngrok up -d`.',
    '- See `deploy/remote-access/README.md` for Tailscale / Headscale, Cloudflare Auditor Tunnel, and ngrok instructions.',
    '',
    '---',
    '',
    '## Step 6: Run Initial Backup & Nightly Cron',
    '',
    '```sh',
    'node deploy/scripts/backup-run.mjs --type full --mode prod',
    'node deploy/scripts/restore-staging.mjs --mode prod',
    '```',
    'On Linux servers, install nightly automation via `./deploy/scripts/install-backup-cron.sh`.',
    '',
  ].join('\n');

  writeFileSync(path.join(bundleDir, 'CLIENT-SETUP-GUIDE.md'), guide, 'utf8');
}

function auditZeroSourceCode(bundleDir) {
  let fileCount = 0;
  function walk(dir) {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      const rel = path.relative(bundleDir, full);
      if (ent.isDirectory()) {
        if (['apps', 'packages', '.git', 'node_modules'].includes(ent.name)) {
          throw new Error(`AUDIT FAILED: forbidden source directory inside bundle: ${rel}`);
        }
        walk(full);
      } else {
        fileCount++;
        if (
          /\.(ts|tsx)$/i.test(ent.name) ||
          /Dockerfile$/i.test(ent.name) ||
          ent.name === '.env' ||
          (ent.name.startsWith('.env.') && ent.name !== '.env.example')
        ) {
          throw new Error(`AUDIT FAILED: forbidden file inside bundle: ${rel}`);
        }
      }
    }
  }
  walk(bundleDir);
  console.log(`Zero-source-code audit PASSED (${fileCount} bundle files checked).`);
}

function main() {
  const { version, platform, skipDocker, skipWinExe, withRemoteImages } = parseArgs(
    process.argv.slice(2),
  );
  const archSlug = platform.split('/')[1] || 'amd64';
  const bundleDir = path.join(repoRoot, 'release', `ledgerworks-client-${version}`);
  const imagesDir = path.join(bundleDir, 'images');
  const clientDeployDir = path.join(bundleDir, 'deploy');
  const clientScriptsDir = path.join(bundleDir, 'scripts');
  const winAppDir = path.join(bundleDir, 'windows-app');
  const docsDir = path.join(bundleDir, 'docs');

  rmSync(bundleDir, { recursive: true, force: true });
  for (const d of [
    bundleDir,
    imagesDir,
    clientDeployDir,
    path.join(clientDeployDir, 'scripts'),
    path.join(clientDeployDir, 'remote-access'),
    clientScriptsDir,
    winAppDir,
    docsDir,
  ]) {
    mkdirSync(d, { recursive: true });
  }

  // 1. Client deploy/ config (stripped of build: and Dockerfiles)
  const rawCompose = readFileSync(path.join(deployDir, 'docker-compose.yml'), 'utf8');
  writeFileSync(
    path.join(clientDeployDir, 'docker-compose.yml'),
    stripComposeBuilds(rawCompose, version),
    'utf8',
  );

  const rawEnvExample = readFileSync(path.join(deployDir, '.env.example'), 'utf8');
  writeFileSync(
    path.join(clientDeployDir, '.env.example'),
    buildClientEnvExample(rawEnvExample, version),
    'utf8',
  );

  copyFileSync(
    path.join(deployDir, 'cloudflared-config.yml'),
    path.join(clientDeployDir, 'cloudflared-config.yml'),
  );
  copyFileSync(
    path.join(deployDir, 'remote-access/setup-tailscale.sh'),
    path.join(clientDeployDir, 'remote-access/setup-tailscale.sh'),
  );
  copyFileSync(
    path.join(deployDir, 'remote-access/setup-ngrok.sh'),
    path.join(clientDeployDir, 'remote-access/setup-ngrok.sh'),
  );
  copyFileSync(
    path.join(deployDir, 'remote-access/README.md'),
    path.join(clientDeployDir, 'remote-access/README.md'),
  );
  for (const s of [
    'init-env.mjs',
    'backup-lib.mjs',
    'backup-run.mjs',
    'backup-run.sh',
    'restore-staging.mjs',
    'restore-staging.sh',
    'install-backup-cron.sh',
  ]) {
    copyFileSync(path.join(deployDir, 'scripts', s), path.join(clientDeployDir, 'scripts', s));
  }

  // 2. Build & export pre-built Docker images (no source code inside web/postgres/api images)
  const imageArchiveName = `ledgerworks-images-${version}-${archSlug}.tar.gz`;
  const archivePath = path.join(imagesDir, imageArchiveName);

  if (!skipDocker) {
    const postgresTag = `ledgerworks-postgres:${version}`;
    const apiTag = `ledgerworks-api:${version}`;
    const webTag = `ledgerworks-web:${version}`;
    const storageTag = 'chrislusf/seaweedfs:4.50';

    runCmd('docker', [
      'buildx',
      'build',
      '--platform',
      platform,
      '--load',
      '-f',
      'deploy/postgres.Dockerfile',
      '-t',
      postgresTag,
      '.',
    ]);
    runCmd('docker', [
      'buildx',
      'build',
      '--platform',
      platform,
      '--load',
      '-f',
      'deploy/api.Dockerfile',
      '-t',
      apiTag,
      '.',
    ]);
    runCmd('docker', [
      'buildx',
      'build',
      '--platform',
      platform,
      '--load',
      '-f',
      'deploy/web.Dockerfile',
      '-t',
      webTag,
      '.',
    ]);
    runCmd('docker', ['pull', '--platform', platform, storageTag]);

    const saveTags = [postgresTag, apiTag, webTag, storageTag];
    if (withRemoteImages) {
      const tsTag = 'tailscale/tailscale:v1.78';
      const cfTag = 'cloudflare/cloudflared:2025.2.0';
      const ngrokTag = 'ngrok/ngrok:alpine';
      runCmd('docker', ['pull', '--platform', platform, tsTag]);
      runCmd('docker', ['pull', '--platform', platform, cfTag]);
      runCmd('docker', ['pull', '--platform', platform, ngrokTag]);
      saveTags.push(tsTag, cfTag, ngrokTag);
    }

    console.log(`Exporting ${saveTags.length} ${platform} images to ${archivePath} ...`);
    execFileSync(
      'sh',
      [
        '-c',
        `docker save --platform '${platform}' ${saveTags.map((t) => `'${t}'`).join(' ')} | gzip -1 > '${archivePath}'`,
      ],
      { cwd: repoRoot, stdio: 'inherit' },
    );
  }

  // 3. Package Windows Desktop NSIS .exe (or leave clear build note if macOS lacks Wine)
  let hasWinExe = false;
  if (!skipWinExe) {
    const hasCert = Boolean(
      (process.env.CSC_LINK || process.env.WIN_CSC_LINK) &&
      (process.env.CSC_KEY_PASSWORD || process.env.WIN_CSC_KEY_PASSWORD),
    );
    const pkgEnv = {
      ...process.env,
      ...(hasCert ? {} : { LEDGERWORKS_ALLOW_UNSIGNED: '1' }),
    };
    const res = spawnSync('pnpm', ['--filter', '@ledgerworks/desktop', 'run', 'package:win'], {
      cwd: repoRoot,
      stdio: 'inherit',
      env: pkgEnv,
    });
    const distInst = path.join(desktopDir, 'dist-installer');
    const exeName = `LedgerWorks-Setup-${version}.exe`;
    const exeSrc = path.join(distInst, exeName);
    const ymlSrc = path.join(distInst, 'latest.yml');
    if (res.status === 0 && existsSync(exeSrc)) {
      copyFileSync(exeSrc, path.join(winAppDir, exeName));
      if (existsSync(ymlSrc)) copyFileSync(ymlSrc, path.join(winAppDir, 'latest.yml'));
      hasWinExe = true;
      console.log(`Packaged Windows installer: ${path.join(winAppDir, exeName)}`);
    } else {
      console.warn(
        'Warning: Windows NSIS .exe could not be packaged on this host (likely missing Wine or Windows signing tools). Writing windows-app/BUILD-ON-WINDOWS.txt.',
      );
    }
  }

  if (!hasWinExe) {
    writeFileSync(
      path.join(winAppDir, 'BUILD-ON-WINDOWS.txt'),
      `Windows NSIS Installer Build Instructions
=======================================

Cross-compiling LedgerWorks-Setup-${version}.exe from macOS requires Wine + NSIS.
To produce the Windows Desktop installer on a Windows 10/11 build machine or CI:

  1. pnpm install --frozen-lockfile
  2. (Signed prod) Set $env:CSC_LINK and $env:CSC_KEY_PASSWORD
     (Unsigned dry test) Set $env:LEDGERWORKS_ALLOW_UNSIGNED = "1"
  3. Update publish[0].url in apps/desktop/electron-builder.yml to client server URL
  4. pnpm --filter @ledgerworks/desktop run package:win

Copy apps/desktop/dist-installer/LedgerWorks-Setup-${version}.exe and latest.yml
into this windows-app/ folder before handing off to the client.
`,
      'utf8',
    );
  }

  // 4. Write PowerShell/Bash helpers, docs, and run audit
  writeStartScripts(clientScriptsDir, imageArchiveName);
  for (const [src, dest] of [
    [
      'docs/deployment-guide/LedgerWorks-Installation-and-Deployment-Guide.pdf',
      'LedgerWorks-Installation-and-Deployment-Guide.pdf',
    ],
    [
      'docs/user-manual/LedgerWorks-Customer-User-Manual.pdf',
      'LedgerWorks-Customer-User-Manual.pdf',
    ],
    ['docs/deployment-guide/go-live-checklist.md', 'go-live-checklist.md'],
  ]) {
    const absSrc = path.join(repoRoot, src);
    if (existsSync(absSrc)) copyFileSync(absSrc, path.join(docsDir, dest));
  }
  writeClientSetupGuide(bundleDir, version, imageArchiveName, hasWinExe);
  auditZeroSourceCode(bundleDir);

  if (!skipDocker && existsSync(archivePath)) {
    const mb = (statSync(archivePath).size / (1024 * 1024)).toFixed(1);
    console.log(`\nClient bundle ready at: ${bundleDir} (images archive: ${mb} MB)`);
  } else {
    console.log(`\nClient bundle structure ready at: ${bundleDir}`);
  }
}

main();
