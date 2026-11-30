import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const outDir = path.join(repoRoot, 'demo/handover');
const outMp4 = path.join(outDir, 'LedgerWorks-Live-Device-Install.mp4');
const outSrt = path.join(outDir, 'LedgerWorks-Live-Device-Install.srt');
const outTimeline = path.join(outDir, 'live-install-timeline.json');
const scratchDir = '/Users/rahulm/.gemini/antigravity/brain/7029128d-4f22-4ba1-8ae5-e896d3bc9a88/scratch';
const logPath = path.join(scratchDir, 'live-install-log.json');
const pwPath = path.join(scratchDir, '.owner-pw');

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
      padding: 52px 96px 230px 96px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      overflow: hidden;
    }
    .header { margin-bottom: 24px; }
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
      margin-bottom: 14px;
    }
    h1 {
      font-size: 48px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.15;
      color: #ffffff;
    }
    .subhead {
      margin-top: 8px;
      font-size: 22px;
      color: #cbd5e1;
      line-height: 1.4;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 28px;
      align-items: stretch;
    }
    .card {
      background: rgba(15, 23, 42, 0.8);
      border: 1px solid rgba(148, 163, 184, 0.26);
      border-radius: 20px;
      padding: 24px 28px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    .card-title {
      font-size: 21px;
      font-weight: 700;
      color: #5eead4;
      margin-bottom: 12px;
    }
    .terminal {
      background: #030712;
      border: 1px solid rgba(45, 212, 191, 0.3);
      border-radius: 14px;
      padding: 18px 22px;
      font-family: ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace;
      font-size: 17px;
      line-height: 1.5;
      color: #e2e8f0;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .cmd { color: #5eead4; font-weight: 600; }
    .ok { color: #4ade80; font-weight: 600; }
    .dim { color: #94a3b8; }
    ul.steps {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 11px;
      font-size: 20px;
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
      margin-top: 14px;
      padding: 10px 18px;
      border-radius: 12px;
      background: rgba(34, 197, 94, 0.14);
      border: 1px solid rgba(74, 222, 128, 0.4);
      color: #86efac;
      font-size: 18px;
      font-weight: 600;
    }
    .center-hero {
      text-align: center;
      padding: 60px 76px;
      border-radius: 28px;
      background: rgba(15, 23, 42, 0.8);
      border: 1px solid rgba(45, 212, 191, 0.32);
      box-shadow: 0 32px 80px rgba(0, 0, 0, 0.55);
      max-width: 1460px;
      margin: 0 auto;
    }
    .center-hero h1 { font-size: 60px; margin-bottom: 18px; }
    .center-hero p { font-size: 27px; color: #cbd5e1; line-height: 1.45; }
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
  if (!existsSync(logPath) || !existsSync(pwPath)) {
    throw new Error(`Missing install log or password file in ${scratchDir}`);
  }
  const log = JSON.parse(readFileSync(logPath, 'utf8'));
  const ownerPassword = readFileSync(pwPath, 'utf8').trim();
  const baseURL = log.clientUrl;

  const tmpVideoDir = path.join(outDir, '.tmp-live-video');
  const rawWebm = path.join(outDir, '.live-raw-recording.webm');
  const baseMp4 = path.join(outDir, '.live-base.mp4');
  const pngDir = path.join(outDir, '.live-sub-pngs');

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
      6,
      [
        'Live recording: installing the zero-source LedgerWorks client build on this Mac.',
        'Running side-by-side at https://localhost:9443 with a brand-new database and Group Owner.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="center-hero">
            <div class="pill">LIVE DEVICE INSTALLATION RECORDING</div>
            <h1>LedgerWorks — Live Setup &amp; Owner Bootstrapping</h1>
            <p>Installed on This Device &bull; Zero Source Code &bull; ${escapeHtml(baseURL)}</p>
          </div>`,
        );
      },
    );

    // scene-02: Step 1 — Copy Zero-Source Bundle to ~/LedgerWorks
    await runScene(
      'scene-02',
      'Step 1: Copy Zero-Source Bundle to ~/LedgerWorks',
      11,
      [
        'Step 1: We copied only release/ledgerworks-client-1.0.0 into ~/LedgerWorks.',
        'Source code check confirmed zero .ts, .tsx, Dockerfile, or .env secret files inside.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 1 &bull; COPY ZERO-SOURCE BUNDLE</div>
            <h1>Install Folder: <code class="inline">~/LedgerWorks</code></h1>
            <p class="subhead">Only compiled container images, compose config, helper scripts, and docs were copied.</p>
          </div>
          <div class="card">
            <div class="card-title">Captured Terminal Output (ls -la ~/LedgerWorks)</div>
            <div class="terminal"><span class="cmd">$ cp -R release/ledgerworks-client-1.0.0 ~/LedgerWorks
$ ls -la ~/LedgerWorks</span>
${escapeHtml(log.lsOutput)}
<span class="ok">Source check: ${log.zeroSourceCount} source files (.ts / .tsx / Dockerfile / .env)</span></div>
          </div>`,
        );
      },
    );

    // scene-03: Step 2 — Load Pre-Built Docker Images
    await runScene(
      'scene-03',
      'Step 2: Load Pre-Built Docker Images',
      11,
      [
        'Step 2: Ran docker load on the compressed archive to import all 4 runtime images.',
        'No source code, package manager, or build toolchain ran during installation.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 2 &bull; IMPORT CONTAINER IMAGES</div>
            <h1>Loaded Pre-Built Images via <code class="inline">docker load</code></h1>
            <p class="subhead">Imported postgres, api, web (Caddy + SPA), and SeaweedFS directly from images/*.tar.gz.</p>
          </div>
          <div class="card">
            <div class="card-title">Captured Terminal Output</div>
            <div class="terminal"><span class="cmd">$ docker load -i ~/LedgerWorks/images/ledgerworks-images-1.0.0-amd64.tar.gz</span>
${escapeHtml(log.dockerLoadOutput)}</div>
          </div>`,
        );
      },
    );

    // scene-04: Step 3 — Generate Fresh deploy/.env & Set Ports 9080/9443
    await runScene(
      'scene-04',
      'Step 3: Generate Fresh deploy/.env & Ports 9080/9443',
      11,
      [
        'Step 3: Generated deploy/.env with unique random database, MFA, and backup encryption keys.',
        'Configured ports 9080 and 9443 so this install runs cleanly alongside your existing stack.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 3 &bull; FRESH CLIENT ENCRYPTION KEYS</div>
            <h1>Generated <code class="inline">deploy/.env</code> &amp; Ports 9080 / 9443</h1>
            <p class="subhead">Every install receives its own random secrets via <code class="inline">init-env.mjs</code> (permissions 0600).</p>
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-title">Key Generator Output</div>
              <div class="terminal"><span class="cmd">$ node ~/LedgerWorks/deploy/scripts/init-env.mjs</span>
${escapeHtml(log.initEnvOutput)}</div>
            </div>
            <div class="card">
              <div class="card-title">Active Client Configuration (Masked)</div>
              <div class="terminal">${escapeHtml(log.envSummaryLines.join('\n'))}</div>
            </div>
          </div>`,
        );
      },
    );

    // scene-05: Step 4 — Start Isolated Client Stack & Export CA Cert
    await runScene(
      'scene-05',
      'Step 4: Start Stack (-p ledgerworks-client) & Export CA Cert',
      13,
      [
        'Step 4: Started isolated containers under project ledgerworks-client and exported ledgerworks-ca.crt.',
        'Health check on https://localhost:9443/api/health returned healthy database and storage.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 4 &bull; START CONTAINERS &amp; EXPORT HTTPS CA</div>
            <h1>Running Containers &amp; Exported CA Certificate</h1>
            <p class="subhead">Isolated project <code class="inline">ledgerworks-client</code> leaves existing <code class="inline">:8443</code> staging untouched.</p>
          </div>
          <div class="card">
            <div class="card-title">Captured Service Status &amp; Health Check</div>
            <div class="terminal"><span class="cmd">$ docker compose -p ledgerworks-client -f deploy/docker-compose.yml ps -a</span>
${escapeHtml(log.psOutput)}

<span class="cmd">$ ls -lh ~/LedgerWorks/ledgerworks-ca.crt</span>
${escapeHtml(log.caCertLs)}
<span class="cmd">$ curl -sk https://localhost:9443/api/health</span>
<span class="ok">${escapeHtml(log.healthJson)}</span></div>
          </div>`,
        );
      },
    );

    // scene-06: Step 5 — Create First Group Owner via CLI
    await runScene(
      'scene-06',
      'Step 5: Create First Group Owner via CLI',
      11,
      [
        'Step 5: Bootstrapped the first Group Owner (owner@ledgerworks.local) using dist/cli.js inside api.',
        'You can later enforce mandatory 2FA anytime by running require-mfa for that email.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="header">
            <div class="pill">STEP 5 &bull; FIRST GROUP OWNER CREATION</div>
            <h1>Created Group Owner (<code class="inline">owner@ledgerworks.local</code>)</h1>
            <p class="subhead">Executed against the compiled server inside the running <code class="inline">api</code> container.</p>
          </div>
          <div class="card">
            <div class="card-title">Captured Owner Bootstrap Command</div>
            <div class="terminal"><span class="cmd">$ docker compose -p ledgerworks-client -f deploy/docker-compose.yml exec -T api \\
  node dist/cli.js create-user \\
  --email owner@ledgerworks.local \\
  --name "Managing Director" \\
  --password-stdin --owner</span>
<span class="ok">${escapeHtml(log.createUserOutput)}</span>

<span class="dim"># Enforce mandatory 2FA once TOTP app is ready:</span>
<span class="cmd">$ docker compose -p ledgerworks-client -f deploy/docker-compose.yml exec -T api \\
  node dist/cli.js require-mfa --email owner@ledgerworks.local</span></div>
          </div>`,
        );
      },
    );

    // scene-07: Step 6 (LIVE BROWSER) — First Owner Sign-In on https://localhost:9443
    await runScene(
      'scene-07',
      'Step 6 (Live Browser): Sign In at https://localhost:9443',
      12,
      [
        'Step 6: Opened the newly installed app at https://localhost:9443 and signed in as Group Owner.',
        'The fresh database welcomes Managing Director with an empty workspace ready for company setup.',
      ],
      async () => {
        await page.goto(`${baseURL}/`);
        await page.waitForLoadState('networkidle').catch(() => {});
        await installVisualAids(page);

        const emailField = page.getByLabel('Email');
        await highlight(page, emailField, 350);
        await emailField.fill(log.ownerEmail);

        const passField = page.getByLabel('Password');
        await highlight(page, passField, 350);
        await passField.fill(ownerPassword);

        await clickSmooth(page, page.getByRole('button', { name: 'Sign in' }), 600);
        await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible({
          timeout: 15000,
        });
        await installVisualAids(page);
        await highlight(page, page.getByRole('heading', { level: 1, name: /^Welcome/ }), 700);
      },
    );

    // scene-08: Step 7 (LIVE BROWSER) — Verify Owner User (/users) & MFA Security (/security)
    await runScene(
      'scene-08',
      'Step 7 (Live Browser): Verify Owner (/users) & MFA (/security)',
      12,
      [
        'Step 7: Checked Users (/users)—confirming Managing Director is registered as Owner.',
        'Opened Security settings (/security) where you can enroll your two-step TOTP authenticator.',
      ],
      async () => {
        await clickNavLink(page, 'Users');
        await expect(page.getByText(log.ownerEmail)).toBeVisible({ timeout: 10000 });
        await highlight(page, page.getByText(log.ownerEmail).first(), 900);

        await clickNavLink(page, 'Security settings');
        await smoothScroll(page, 320, 700);
      },
    );

    // scene-09: Step 8 (LIVE BROWSER) — Ready to Create First Company (/companies)
    await runScene(
      'scene-09',
      'Step 8 (Live Browser): Create First Company (/companies)',
      11,
      [
        'Step 8: Opened Companies (/companies) and clicked New company to start adding your legal entity.',
        'Fill in the company legal name, code, GSTIN, state, and financial year to begin bookkeeping.',
      ],
      async () => {
        await clickNavLink(page, 'Companies');
        await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
        await clickSmooth(page, page.getByRole('button', { name: 'New company' }), 550);
        await installVisualAids(page);
        await smoothScroll(page, 280, 700);
      },
    );

    // scene-10: Outro Card
    await runScene(
      'scene-10',
      'Outro Summary Card',
      7,
      [
        'LedgerWorks is live on this device at https://localhost:9443 with owner@ledgerworks.local ready.',
        'Trust ~/LedgerWorks/ledgerworks-ca.crt in Keychain or mobile devices for zero HTTPS warnings.',
      ],
      async () => {
        await showSlide(
          page,
          `<div class="center-hero">
            <div class="pill">INSTALLATION VERIFIED &amp; RUNNING</div>
            <h1>Ready to Use on This Device</h1>
            <p>App URL: <code class="inline">https://localhost:9443</code> &bull; Install Dir: <code class="inline">~/LedgerWorks</code></p>
            <p style="margin-top:16px;">CA Cert: <code class="inline">~/LedgerWorks/ledgerworks-ca.crt</code> &bull; Owner: <code class="inline">owner@ledgerworks.local</code></p>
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

  const cues = buildSrtCues(timeline);
  const srtContent = cues
    .map((c) => `${c.index}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text}\n`)
    .join('\n');
  writeFileSync(outSrt, srtContent, 'utf8');
  console.log(`Generated English SRT (${cues.length} cues): ${outSrt}`);

  await renderSubtitlePngs(cues, pngDir);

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

  console.log(`Live install video ready: ${outMp4}`);
}

main().catch((err) => {
  console.error('Live install video recording failed:', err.stderr?.toString() || err.message);
  process.exit(1);
});
