import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const outDir = path.join(repoRoot, 'demo/handover');
const outMp4 = path.join(outDir, 'LedgerWorks-Client-Setup-Handover-Guide.mp4');
const outSrt = path.join(outDir, 'LedgerWorks-Client-Setup-Handover-Guide.srt');
const outTimeline = path.join(outDir, 'timeline.json');

function loadDemoEnv(envPath = path.join(repoRoot, '.env')) {
  if (!existsSync(envPath)) {
    throw new Error(`Missing .env at ${envPath}`);
  }
  const raw = readFileSync(envPath, 'utf8');
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  if (!env.DEMO_OWNER_EMAIL || !env.DEMO_OWNER_PASSWORD) {
    throw new Error('Missing DEMO_OWNER_EMAIL or DEMO_OWNER_PASSWORD in .env');
  }
  return {
    baseURL: (env.DEMO_APP_URL || 'https://localhost:8443').replace(/\/$/, ''),
    ownerEmail: env.DEMO_OWNER_EMAIL,
    ownerPassword: env.DEMO_OWNER_PASSWORD,
  };
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function slideDocument(bodyHtml) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 1920px;
      height: 1080px;
      background: radial-gradient(circle at 18% 18%, #0f3d3e 0%, #0b1320 55%, #060911 100%);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #f8fafc;
      padding: 56px 96px 230px 96px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      overflow: hidden;
    }
    .header { margin-bottom: 28px; }
    .pill {
      display: inline-block;
      padding: 8px 20px;
      border-radius: 999px;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #5eead4;
      background: rgba(20, 184, 166, 0.14);
      border: 1px solid rgba(94, 234, 212, 0.35);
      margin-bottom: 16px;
    }
    h1 {
      font-size: 52px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.15;
      color: #ffffff;
    }
    .subhead {
      margin-top: 10px;
      font-size: 24px;
      color: #cbd5e1;
      line-height: 1.4;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 28px;
      align-items: stretch;
    }
    .grid-4 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px 28px;
    }
    .card {
      background: rgba(15, 23, 42, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 20px;
      padding: 26px 30px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    .card-title {
      font-size: 22px;
      font-weight: 700;
      color: #5eead4;
      margin-bottom: 14px;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .terminal {
      background: #030712;
      border: 1px solid rgba(45, 212, 191, 0.3);
      border-radius: 16px;
      padding: 22px 26px;
      font-family: ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace;
      font-size: 19px;
      line-height: 1.55;
      color: #e2e8f0;
      white-space: pre-wrap;
    }
    .cmd { color: #5eead4; font-weight: 600; }
    .ok { color: #4ade80; font-weight: 600; }
    .warn { color: #fbbf24; font-weight: 600; }
    .dim { color: #94a3b8; }
    ul.steps {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-size: 21px;
      line-height: 1.42;
      color: #e2e8f0;
    }
    ul.steps li strong { color: #ffffff; }
    code.inline {
      font-family: ui-monospace, Menlo, Consolas, monospace;
      font-size: 0.92em;
      padding: 2px 8px;
      border-radius: 6px;
      background: rgba(30, 41, 59, 0.9);
      color: #5eead4;
      border: 1px solid rgba(94, 234, 212, 0.22);
    }
    .badge-ok {
      display: inline-block;
      margin-top: 16px;
      padding: 10px 18px;
      border-radius: 12px;
      background: rgba(34, 197, 94, 0.14);
      border: 1px solid rgba(74, 222, 128, 0.4);
      color: #86efac;
      font-size: 19px;
      font-weight: 600;
    }
    .center-hero {
      text-align: center;
      padding: 64px 80px;
      border-radius: 28px;
      background: rgba(15, 23, 42, 0.78);
      border: 1px solid rgba(45, 212, 191, 0.32);
      box-shadow: 0 32px 80px rgba(0, 0, 0, 0.55);
      max-width: 1460px;
      margin: 0 auto;
    }
    .center-hero h1 { font-size: 64px; margin-bottom: 20px; }
    .center-hero p { font-size: 28px; color: #cbd5e1; line-height: 1.45; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

async function showSlide(page, bodyHtml) {
  await page.setContent(slideDocument(bodyHtml), { waitUntil: 'load' });
}

async function installVisualAids(page) {
  await page.evaluate(() => {
    if (!document.getElementById('lw-demo-cursor')) {
      const style = document.createElement('style');
      style.id = 'lw-demo-style';
      style.textContent = `
        #lw-demo-cursor {
          position: fixed;
          left: -40px;
          top: -40px;
          width: 24px;
          height: 24px;
          border-radius: 50%;
          background: rgba(13, 148, 136, 0.9);
          border: 3px solid #ffffff;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
          pointer-events: none;
          z-index: 2147483647;
          transform: translate(-50%, -50%);
          transition: left 0.35s cubic-bezier(0.22, 1, 0.36, 1), top 0.35s cubic-bezier(0.22, 1, 0.36, 1), transform 0.15s ease;
        }
        #lw-demo-cursor.clicking {
          transform: translate(-50%, -50%) scale(1.45);
          background: rgba(245, 158, 11, 0.95);
        }
        #lw-demo-highlight {
          position: fixed;
          display: none;
          border: 3px solid #f59e0b;
          border-radius: 10px;
          background: rgba(245, 158, 11, 0.08);
          box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.16);
          pointer-events: none;
          z-index: 2147483646;
          transition: all 0.25s ease;
        }
      `;
      document.head.appendChild(style);

      const cursor = document.createElement('div');
      cursor.id = 'lw-demo-cursor';
      document.body.appendChild(cursor);

      const hl = document.createElement('div');
      hl.id = 'lw-demo-highlight';
      document.body.appendChild(hl);
    }
  });
}

async function clearHighlight(page) {
  await page
    .evaluate(() => {
      const hl = document.getElementById('lw-demo-highlight');
      if (hl) hl.style.display = 'none';
    })
    .catch(() => {});
}

async function highlight(page, locator, pauseMs = 350) {
  await installVisualAids(page);
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox().catch(() => null);
  if (!box) return;
  await page.evaluate(({ x, y, width, height }) => {
    const cursor = document.getElementById('lw-demo-cursor');
    if (cursor) {
      cursor.style.left = `${x + width / 2}px`;
      cursor.style.top = `${y + height / 2}px`;
    }
    const hl = document.getElementById('lw-demo-highlight');
    if (hl) {
      hl.style.display = 'block';
      hl.style.left = `${Math.max(0, x - 6)}px`;
      hl.style.top = `${Math.max(0, y - 6)}px`;
      hl.style.width = `${width + 12}px`;
      hl.style.height = `${height + 12}px`;
    }
  }, box);
  await page.waitForTimeout(pauseMs);
}

async function clickSmooth(page, locator, pauseAfterMs = 450) {
  await highlight(page, locator, 300);
  await page.evaluate(() => {
    document.getElementById('lw-demo-cursor')?.classList.add('clicking');
  });
  await locator.click();
  await page.evaluate(() => {
    document.getElementById('lw-demo-cursor')?.classList.remove('clicking');
  });
  await page.waitForTimeout(pauseAfterMs);
  await installVisualAids(page).catch(() => {});
}

async function smoothScroll(page, deltaY, pauseAfterMs = 450) {
  await page.evaluate((dy) => {
    window.scrollBy({ top: dy, behavior: 'smooth' });
  }, deltaY);
  await page.waitForTimeout(pauseAfterMs);
}

async function clickNavLink(page, label) {
  const link = page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: label, exact: true });
  await clickSmooth(page, link, 500);
  await page.waitForLoadState('networkidle').catch(() => {});
  await installVisualAids(page);
}

function wrapLine(text, maxLen = 56) {
  if (text.length <= maxLen) return text;
  const words = text.split(' ');
  let line1 = '';
  let line2 = '';
  const half = Math.ceil(text.length / 2) + 4;
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= half && !line2) {
      line1 = (line1 + ' ' + w).trim();
    } else {
      line2 = (line2 + ' ' + w).trim();
    }
  }
  return line2 ? `${line1}\n${line2}` : line1;
}

function buildSrtCues(timeline) {
  const cues = [];
  let index = 1;
  for (const scene of timeline) {
    const start = scene.startSec + 0.08;
    const end = Math.max(start + 1.0, scene.endSec - 0.1);
    const totalWeights = scene.cues.reduce((acc, c) => acc + Math.max(10, c.length), 0);
    let cursor = start;
    for (let i = 0; i < scene.cues.length; i++) {
      const weight = Math.max(10, scene.cues[i].length) / totalWeights;
      const slice = (end - start) * weight;
      const cueEnd = i === scene.cues.length - 1 ? end : cursor + slice - 0.04;
      cues.push({
        index: index++,
        startSec: Number(cursor.toFixed(3)),
        endSec: Number(Math.max(cursor + 0.5, cueEnd).toFixed(3)),
        text: wrapLine(scene.cues[i]),
      });
      cursor += slice;
    }
  }
  return cues;
}

function formatSrtTime(sec) {
  const clamped = Math.max(0, sec);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

async function renderSubtitlePngs(cues, pngDir) {
  rmSync(pngDir, { recursive: true, force: true });
  mkdirSync(pngDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 180 }, deviceScaleFactor: 1 });
    for (const cue of cues) {
      const linesHtml = cue.text
        .split('\n')
        .slice(0, 2)
        .map((l) => `<div>${escapeHtml(l)}</div>`)
        .join('');
      await page.setContent(
        `<!doctype html>
        <html>
        <head><meta charset="utf-8" />
        <style>
          html, body {
            margin: 0; padding: 0;
            width: 1920px; height: 180px;
            background: transparent;
            display: flex; align-items: center; justify-content: center;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          }
          .sub {
            max-width: 1520px;
            padding: 16px 34px;
            border-radius: 14px;
            background: rgba(15, 23, 42, 0.88);
            border: 1px solid rgba(148, 163, 184, 0.35);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
            color: #ffffff;
            font-size: 36px;
            font-weight: 600;
            line-height: 1.32;
            text-align: center;
            text-shadow: 0 2px 4px rgba(0, 0, 0, 0.65);
          }
        </style>
        </head>
        <body><div class="sub">${linesHtml}</div></body>
        </html>`,
        { waitUntil: 'load' },
      );
      const outPng = path.join(pngDir, `cue-${String(cue.index).padStart(3, '0')}.png`);
      await page.screenshot({ path: outPng, omitBackground: true });
      cue.pngPath = outPng;
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const { baseURL, ownerEmail, ownerPassword } = loadDemoEnv();
  const tmpVideoDir = path.join(outDir, '.tmp-video');
  const rawWebm = path.join(outDir, '.raw-recording.webm');
  const baseMp4 = path.join(outDir, '.base.mp4');
  const pngDir = path.join(outDir, '.sub-pngs');

  rmSync(tmpVideoDir, { recursive: true, force: true });
  mkdirSync(tmpVideoDir, { recursive: true });

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    ignoreHTTPSErrors: true,
    recordVideo: { dir: tmpVideoDir, size: { width: 1920, height: 1080 } },
  });

  const recordingStartMs = Date.now();
  const page = await context.newPage();
  const timeline = [];

  async function runScene(sceneId, title, targetSec, cues, fn) {
    const startMs = Date.now();
    const startSec = Number(((startMs - recordingStartMs) / 1000).toFixed(3));
    console.log(`Recording ${sceneId}: ${title}`);
    await fn();
    const elapsedMs = Date.now() - startMs;
    const targetMs = Math.round(targetSec * 1000);
    if (elapsedMs < targetMs) {
      await page.waitForTimeout(targetMs - elapsedMs);
    }
    await clearHighlight(page);
    const endSec = Number(((Date.now() - recordingStartMs) / 1000).toFixed(3));
    timeline.push({
      sceneId,
      title,
      startSec,
      endSec,
      actualDurationSec: Number((endSec - startSec).toFixed(3)),
      cues,
    });
  }

  try {
    // scene-01: Intro Title Card
    await runScene(
      'scene-01',
      'Intro Title Card',
      7,
      [
        'Welcome to the end-to-end LedgerWorks client handover and setup walkthrough.',
        'Build once on your dev laptop and deploy on a client PC or server with zero source code.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="center-hero">
            <div class="pill">DEVELOPER TO CLIENT HANDOVER</div>
            <h1>LedgerWorks — Client Setup &amp; Handover Guide</h1>
            <p>Zero-Source Deployment &bull; First Owner &bull; First Company &bull; Windows &amp; Mobile &bull; Backups</p>
          </div>`,
        );
      },
    );

    // scene-02: Step 1 — Build Zero-Source Bundle on Dev Laptop
    await runScene(
      'scene-02',
      'Step 1: Build Zero-Source Bundle on Dev Laptop',
      12,
      [
        'Step 1: On your dev laptop, run pnpm deploy:bundle to package linux/amd64 images and scripts.',
        'The bundler strips Dockerfiles and verifies zero source code inside release/ledgerworks-client-1.0.0.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 1 OF 7 &bull; DEVELOPER LAPTOP BUILD</div>
            <h1>Build Zero-Source Client Bundle</h1>
            <p class="subhead">Compile linux/amd64 Docker images and export operational scripts — zero source files.</p>
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-title">Dev Laptop Terminal</div>
              <div class="terminal"><span class="cmd">$ pnpm deploy:bundle</span>
$ docker buildx build --platform linux/amd64 ...
Exporting 4 linux/amd64 images:
  &bull; ledgerworks-postgres:1.0.0
  &bull; ledgerworks-api:1.0.0
  &bull; ledgerworks-web:1.0.0
  &bull; chrislusf/seaweedfs:4.50
<span class="ok">Zero-source-code audit PASSED (20 bundle files checked).</span>
<span class="ok">Client bundle ready: release/ledgerworks-client-1.0.0</span></div>
            </div>
            <div class="card">
              <div class="card-title">Handover Folder Tree (440.7 MB Archive)</div>
              <ul class="steps">
                <li><code class="inline">images/ledgerworks-images-1.0.0-amd64.tar.gz</code> — pre-built containers</li>
                <li><code class="inline">deploy/docker-compose.yml</code> — build-free Compose</li>
                <li><code class="inline">scripts/</code> — <code class="inline">start-client.ps1</code>, <code class="inline">create-first-owner.ps1</code>, <code class="inline">start-client.sh</code></li>
                <li><code class="inline">windows-app/</code> — Desktop NSIS <code class="inline">.exe</code> instructions / binary</li>
                <li><code class="inline">docs/</code> &amp; <code class="inline">CLIENT-SETUP-GUIDE.md</code></li>
              </ul>
              <div class="badge-ok">Zero .ts, .tsx, Dockerfile, .env, apps/, or packages/</div>
            </div>
          </div>`,
        );
      },
    );

    // scene-03: Step 2 — Transfer to Client PC & Start Server
    await runScene(
      'scene-03',
      'Step 2: Transfer to Client PC & Start Server',
      13,
      [
        'Step 2: Copy only the release folder to C:\\LedgerWorks and run .\\scripts\\start-client.ps1.',
        'Set LEDGERWORKS_HOST, PUBLIC_URL, and SMTP in deploy\\.env, back it up off-server, and start containers.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 2 OF 7 &bull; CLIENT SERVER SETUP</div>
            <h1>Start Server &amp; Generate Client Keys</h1>
            <p class="subhead">Prerequisites: Docker Desktop (WSL2) on Windows or Docker Engine on Linux, plus Node.js &ge; 22.</p>
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-title">Windows PC (PowerShell) or Linux Server</div>
              <div class="terminal"><span class="dim"># Copy only ledgerworks-client-1.0.0 -&gt; C:\\LedgerWorks</span>
<span class="cmd">PS C:\\LedgerWorks&gt; .\\scripts\\start-client.ps1</span>
Loading pre-built Docker images...
<span class="warn">Created deploy\\.env with fresh random encryption keys.</span>
Starting LedgerWorks containers...
Exporting Caddy Root CA -&gt; ./ledgerworks-ca.crt
<span class="dim"># Linux server alternative:</span>
<span class="cmd">$ ./scripts/start-client.sh</span></div>
            </div>
            <div class="card">
              <div class="card-title">Review deploy/.env Before First Launch</div>
              <ul class="steps">
                <li><strong>Host &amp; Ports:</strong> <code class="inline">LEDGERWORKS_HOST=ledgerworks.office.local</code>, <code class="inline">HTTP_PORT=80</code>, <code class="inline">HTTPS_PORT=443</code></li>
                <li><strong>Public URL:</strong> <code class="inline">PUBLIC_URL=https://ledgerworks.office.local</code></li>
                <li><strong>Email:</strong> set real <code class="inline">SMTP_HOST</code>, <code class="inline">SMTP_PORT</code>, <code class="inline">SMTP_USER</code>, <code class="inline">SMTP_PASSWORD</code>, <code class="inline">MAIL_FROM</code></li>
                <li><strong>Critical Backup:</strong> copy <code class="inline">deploy/.env</code> off-server (stores <code class="inline">MFA_ENCRYPTION_KEY</code> &amp; <code class="inline">BACKUP_ENCRYPTION_KEY</code>)</li>
              </ul>
            </div>
          </div>`,
        );
      },
    );

    // scene-04: Step 3 — Create First Group Owner & Enforce MFA
    await runScene(
      'scene-04',
      'Step 3: Create First Group Owner & Enforce MFA',
      11,
      [
        'Step 3: Fresh databases start with no users—run .\\scripts\\create-first-owner.ps1 to create the Group Owner.',
        'The script creates the Owner account and enforces mandatory two-step MFA right away.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 3 OF 7 &bull; INITIAL USER PROVISIONING</div>
            <h1>Create First Group Owner &amp; Enforce MFA</h1>
            <p class="subhead">Fresh deployments start with zero accounts — bootstrap the Group Owner via CLI.</p>
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-title">Windows PowerShell Helper</div>
              <div class="terminal"><span class="cmd">PS C:\\LedgerWorks&gt; .\\scripts\\create-first-owner.ps1</span>
Owner email: owner@clientcompany.in
Owner full name: Managing Director
Initial password (12+ chars): ************
<span class="ok">First Group Owner created and MFA enforced.</span></div>
            </div>
            <div class="card">
              <div class="card-title">Linux / Direct Docker CLI Equivalent</div>
              <div class="terminal"><span class="cmd">$ docker compose -f deploy/docker-compose.yml exec -i api \\
  node dist/cli.js create-user \\
  --email owner@clientcompany.in \\
  --name "Director" --password-stdin --owner</span>

<span class="cmd">$ docker compose -f deploy/docker-compose.yml exec -T api \\
  node dist/cli.js require-mfa --email owner@clientcompany.in</span></div>
            </div>
          </div>`,
        );
      },
    );

    // scene-05: Step 4 — Trust HTTPS CA Certificate on All Devices & Mobile PWAs
    await runScene(
      'scene-05',
      'Step 4: Trust HTTPS CA Certificate & Mobile PWA',
      14,
      [
        'Step 4: Install ledgerworks-ca.crt on every PC and phone so HTTPS works with zero browser warnings.',
        'On iPhone and Android, trust the CA certificate and install LedgerWorks to the Home Screen as a PWA.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 4 OF 7 &bull; DEVICE CERTIFICATE TRUST &amp; MOBILE</div>
            <h1>Trust <code class="inline">ledgerworks-ca.crt</code> Across All Devices</h1>
            <p class="subhead">Remote staff outside office LAN: enable <code class="inline">--profile tailscale</code> &amp; set <code class="inline">LEDGERWORKS_TAILSCALE_HOST</code>.</p>
          </div>
          <div class="grid-4">
            <div class="card">
              <div class="card-title">Windows 10/11 Staff PCs</div>
              <div class="terminal" style="font-size:17px;">Import-Certificate -FilePath "C:\\Temp\\ledgerworks-ca.crt" \`
  -CertStoreLocation "Cert:\\LocalMachine\\Root"</div>
            </div>
            <div class="card">
              <div class="card-title">macOS &amp; Linux</div>
              <div class="terminal" style="font-size:17px;">sudo security add-trusted-cert -d -r trustRoot -k \\
  /Library/Keychains/System.keychain ./ledgerworks-ca.crt
sudo cp ledgerworks-ca.crt /usr/local/share/ca-certificates/ &amp;&amp; sudo update-ca-certificates</div>
            </div>
            <div class="card">
              <div class="card-title">iPhone / iPad (Safari PWA)</div>
              <ul class="steps" style="font-size:19px;">
                <li>1. AirDrop <code class="inline">ledgerworks-ca.crt</code> &rarr; <strong>VPN &amp; Device Management</strong> (Install)</li>
                <li>2. <strong>About &rarr; Certificate Trust Settings</strong> &rarr; Enable full trust</li>
                <li>3. Open Safari to <code class="inline">https://&lt;HOST&gt;</code> &rarr; <strong>Add to Home Screen</strong></li>
              </ul>
            </div>
            <div class="card">
              <div class="card-title">Android (Chrome PWA)</div>
              <ul class="steps" style="font-size:19px;">
                <li>1. <strong>Security &rarr; Encryption &amp; credentials &rarr; Install CA certificate</strong></li>
                <li>2. Select <code class="inline">ledgerworks-ca.crt</code></li>
                <li>3. Open Chrome to <code class="inline">https://&lt;HOST&gt;</code> &rarr; <strong>Install app</strong></li>
              </ul>
            </div>
          </div>`,
        );
      },
    );

    // scene-06: Step 5A (LIVE APP) — First Owner Sign-In & MFA Setup
    await runScene(
      'scene-06',
      'Step 5A (Live): First Owner Sign-In & MFA Setup',
      12,
      [
        'Step 5: Open https://<LEDGERWORKS_HOST> and sign in with the Group Owner account you created.',
        'Open Security settings (/security) and enroll your TOTP authenticator app for two-step verification.',
      ],
      async () => {
        await page.goto(`${baseURL}/`);
        await page.waitForLoadState('networkidle').catch(() => {});
        await installVisualAids(page);

        const emailField = page.getByLabel('Email');
        await highlight(page, emailField, 250);
        await emailField.fill(ownerEmail);

        const passField = page.getByLabel('Password');
        await highlight(page, passField, 250);
        await passField.fill(ownerPassword);

        await clickSmooth(page, page.getByRole('button', { name: 'Sign in' }), 500);
        await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible({
          timeout: 15000,
        });
        await installVisualAids(page);

        await clickNavLink(page, 'Security settings');
        await smoothScroll(page, 380, 500);
      },
    );

    // scene-07: Step 5B (LIVE APP) — Create First Company
    await runScene(
      'scene-07',
      'Step 5B (Live): Create First Company (/companies)',
      11,
      [
        'Next, open Companies (/companies) and click New company to set up your first legal entity.',
        'Enter the legal name, short code, GSTIN, state, and financial year, then save the company.',
      ],
      async () => {
        await clickNavLink(page, 'Companies');
        await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
        await clickSmooth(page, page.getByRole('button', { name: 'New company' }), 500);
        await installVisualAids(page);
        await smoothScroll(page, 280, 600);
      },
    );

    // scene-08: Step 5C (LIVE APP) — Configure Company Books, Chart, Tax, TDS, Workflows & Projects
    await runScene(
      'scene-08',
      'Step 5C (Live): Configure Chart, Tax, TDS, Workflows & Projects',
      14,
      [
        'Inside your new company, configure Chart of accounts, Opening balances, Tax codes, and TDS rules.',
        'Set up Approval workflows and Projects before staff begin live voucher and bill entry.',
      ],
      async () => {
        await clickNavLink(page, 'Home');
        const firstCompanyBtn = page
          .getByRole('list', { name: 'Your companies' })
          .getByRole('button')
          .first();
        await clickSmooth(page, firstCompanyBtn, 500);
        await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();

        for (const label of ['Chart of accounts', 'Tax codes', 'TDS & summaries', 'Approval workflows', 'Projects']) {
          await clickNavLink(page, label);
          await page.waitForTimeout(550);
        }
      },
    );

    // scene-09: Step 5D (LIVE APP) — Invite Staff Across All 6 Roles (/users)
    await runScene(
      'scene-09',
      'Step 5D (Live): Invite Staff Across All 6 Roles (/users)',
      11,
      [
        'Open Users (/users) and click Invite user to onboard staff with company-scoped permissions.',
        'Assign roles from company_admin, accountant, project_manager, approver, cashier, and auditor.',
      ],
      async () => {
        await clickNavLink(page, 'Users');
        await clickSmooth(page, page.getByRole('button', { name: 'Invite user' }), 500);
        const dialog = page.getByRole('dialog');
        if ((await dialog.count()) > 0) {
          await highlight(page, dialog, 900);
          await clickSmooth(page, dialog.getByRole('button', { name: 'Cancel' }), 400);
        }
      },
    );

    // scene-10: Step 6A — Windows Desktop App (.exe) Build & Staff PC Install
    await runScene(
      'scene-10',
      'Step 6A: Windows Desktop App (.exe) Build & Staff PC Install',
      12,
      [
        'Step 6: For offline-capable Windows PCs, build LedgerWorks-Setup-1.0.0.exe on Windows and place it in windows-app/.',
        'Run the installer on staff PCs, set the server URL on /server, sign in, and copy the Device ID.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 6 OF 7 &bull; WINDOWS DESKTOP APP (OFFLINE MODE)</div>
            <h1>Windows Desktop Installer (<code class="inline">.exe</code>)</h1>
            <p class="subhead">Optional offline-ready desktop client — installs compiled app &amp; shortcuts with zero source code.</p>
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-title">Build Installer on Windows PC / CI</div>
              <div class="terminal" style="font-size:18px;"># 1. Update publish[0].url in apps/desktop/electron-builder.yml
# 2. Set CSC_LINK &amp; CSC_KEY_PASSWORD (signed prod)
<span class="cmd">$ pnpm install --frozen-lockfile
$ pnpm --filter @ledgerworks/desktop run package:win</span>
<span class="dim"># 3. Copy LedgerWorks-Setup-1.0.0.exe &amp; latest.yml -&gt; windows-app/</span></div>
            </div>
            <div class="card">
              <div class="card-title">On Each Staff Windows PC</div>
              <ul class="steps">
                <li><strong>1.</strong> Trust <code class="inline">ledgerworks-ca.crt</code> (Admin PowerShell)</li>
                <li><strong>2.</strong> Run <code class="inline">LedgerWorks-Setup-1.0.0.exe</code></li>
                <li><strong>3.</strong> Open <code class="inline">/server</code> &rarr; enter Office LAN &amp; Tailscale URLs</li>
                <li><strong>4.</strong> Sign in &amp; copy the Device ID on <code class="inline">/home</code></li>
              </ul>
            </div>
          </div>`,
        );
      },
    );

    // scene-11: Step 6B (LIVE APP) — Approve Staff PCs for Offline Mode (/devices)
    await runScene(
      'scene-11',
      'Step 6B (Live): Approve Staff PCs (/devices)',
      10,
      [
        'As Owner, open Devices (/devices), assign a unique voucher prefix like PC1, and approve the staff PC.',
        'Back on the staff PC, clicking Check again activates encrypted Offline ready mode.',
      ],
      async () => {
        await page.goto(`${baseURL}/devices`);
        await page.waitForLoadState('networkidle').catch(() => {});
        await installVisualAids(page);
        await smoothScroll(page, 400, 450);
        const saveLimitsBtn = page.getByRole('button', { name: 'Save offline limits' });
        if ((await saveLimitsBtn.count()) > 0) {
          await highlight(page, saveLimitsBtn, 700);
        }
      },
    );

    // scene-12: Step 7 (LIVE APP + Terminal) — Backups, Restore Drill & Nightly Cron
    await runScene(
      'scene-12',
      'Step 7: Backups, Restore Drill & Nightly Cron',
      13,
      [
        'Step 7: Open Backups & recovery (/backups) and run Verify storage & archiver before go-live.',
        'Run an initial full backup, verify a staging restore drill, and enable nightly automated backups.',
      ],
      async () => {
        await clickNavLink(page, 'Backups & recovery');
        const verifyBtn = page.getByRole('button', { name: 'Verify storage & archiver' });
        if ((await verifyBtn.count()) > 0) {
          await highlight(page, verifyBtn, 900);
        }
        await page.waitForTimeout(3500);

        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 7 OF 7 &bull; ENCRYPTED BACKUPS &amp; RESTORE DRILL</div>
            <h1>Verify Backup, Staging Restore &amp; Nightly Cron</h1>
            <p class="subhead">Confirm PITR recovery works before handing over live company books.</p>
          </div>
          <div class="card">
            <div class="card-title">Client Server Backup &amp; Automation Commands</div>
            <div class="terminal"><span class="dim"># 1. Run first full encrypted backup</span>
<span class="cmd">$ node deploy/scripts/backup-run.mjs --type full --mode prod</span>

<span class="dim"># 2. Verify restore integrity against staging DB</span>
<span class="cmd">$ node deploy/scripts/restore-staging.mjs --mode prod</span>

<span class="dim"># 3. Install nightly cron schedule (Linux server)</span>
<span class="cmd">$ ./deploy/scripts/install-backup-cron.sh</span></div>
          </div>`,
        );
      },
    );

    // scene-13: Outro Card
    await runScene(
      'scene-13',
      'Outro Checklist Card',
      7,
      [
        'Your zero-source LedgerWorks client setup is complete—ready for desktop, web, and mobile teams.',
        'See CLIENT-SETUP-GUIDE.md and docs/go-live-checklist.md inside the release bundle for full reference.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="center-hero">
            <div class="pill">HANDOVER COMPLETE &bull; ZERO SOURCE CODE</div>
            <h1>Ready for Client Go-Live</h1>
            <p>Web &bull; Mobile PWA (iOS &amp; Android) &bull; Offline Windows Desktop App</p>
            <p style="margin-top:24px; font-size:22px; color:#94a3b8;">Full Reference: <code class="inline">CLIENT-SETUP-GUIDE.md</code> &amp; <code class="inline">docs/go-live-checklist.md</code></p>
          </div>`,
        );
      },
    );

    const video = page.video();
    await context.close();
    if (video) {
      copyFileSync(await video.path(), rawWebm);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  writeFileSync(
    outTimeline,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        viewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
        totalDurationSec: timeline.length ? timeline[timeline.length - 1].endSec : 0,
        scenes: timeline,
      },
      null,
      2,
    ),
    'utf8',
  );

  // Build SRT & render PNG subtitle overlays
  const cues = buildSrtCues(timeline);
  const srtContent = cues
    .map((c) => `${c.index}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text}\n`)
    .join('\n');
  writeFileSync(outSrt, srtContent, 'utf8');
  console.log(`Generated English SRT (${cues.length} cues): ${outSrt}`);

  await renderSubtitlePngs(cues, pngDir);

  // Encode base silent MP4 (1920x1080, 30fps, H.264)
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      rawWebm,
      '-vf',
      'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-an',
      '-movflags',
      '+faststart',
      baseMp4,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  // Overlay burned-in subtitles cleanly
  const subInputs = ['-i', baseMp4];
  const overlayChain = [];
  let prevLabel = '0:v';
  cues.forEach((cue, i) => {
    const inputIdx = i + 1;
    subInputs.push('-i', cue.pngPath);
    const outLabel = i === cues.length - 1 ? 'vout' : `v${i}`;
    overlayChain.push(
      `[${prevLabel}][${inputIdx}:v]overlay=0:H-h-36:enable='between(t,${cue.startSec.toFixed(3)},${cue.endSec.toFixed(3)})'[${outLabel}]`,
    );
    prevLabel = outLabel;
  });

  execFileSync(
    'ffmpeg',
    [
      '-y',
      ...subInputs,
      '-filter_complex',
      overlayChain.join(';'),
      '-map',
      '[vout]',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '30',
      '-an',
      '-movflags',
      '+faststart',
      outMp4,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  rmSync(tmpVideoDir, { recursive: true, force: true });
  rmSync(pngDir, { recursive: true, force: true });
  rmSync(rawWebm, { force: true });
  rmSync(baseMp4, { force: true });

  console.log(`Handover video ready: ${outMp4}`);
}

main().catch((err) => {
  console.error('Handover video generation failed:', err.stderr?.toString() || err.message);
  process.exit(1);
});
