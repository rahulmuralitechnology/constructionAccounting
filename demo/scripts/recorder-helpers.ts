import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

export interface DemoEnv {
  [key: string]: string;
}

export function loadDemoEnv(envPath = path.resolve('.env')): DemoEnv {
  if (!existsSync(envPath)) {
    throw new Error(`Missing .env at ${envPath}`);
  }
  const raw = readFileSync(envPath, 'utf8');
  const env: DemoEnv = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  if (env.DEMO_ENVIRONMENT !== 'staging') {
    throw new Error(`Refusing to record: DEMO_ENVIRONMENT must be "staging"`);
  }
  if (!env.DEMO_APP_URL) {
    throw new Error('Missing DEMO_APP_URL in .env');
  }
  return env;
}

export interface SceneTimingTarget {
  sceneId: string;
  durationSec: number;
  holdDurationSec: number;
}

export function loadSceneTimings(roleSlug: string): Map<string, SceneTimingTarget> {
  const manifestPath = path.resolve(`demo/roles/${roleSlug}/audio/durations.json`);
  const map = new Map<string, SceneTimingTarget>();
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      scenes: { sceneId: string; durationSec: number; holdDurationSec: number }[];
    };
    for (const s of manifest.scenes) {
      map.set(s.sceneId, {
        sceneId: s.sceneId,
        durationSec: s.durationSec,
        holdDurationSec: s.holdDurationSec,
      });
    }
    return map;
  }

  // Fallback to script.md target durations if durations.json is not yet generated.
  const scriptPath = path.resolve(`demo/roles/${roleSlug}/script.md`);
  const txt = readFileSync(scriptPath, 'utf8');
  const headers = [...txt.matchAll(/^### (scene-\d+) — .+$/gm)];
  for (let i = 0; i < headers.length; i++) {
    const start = headers[i]!.index!;
    const end = i + 1 < headers.length ? headers[i + 1]!.index! : txt.length;
    const block = txt.slice(start, end);
    const dur = Number(block.match(/^- \*\*Target On-Screen Duration:\*\* (\d+)s/m)?.[1] ?? 10);
    const sceneId = headers[i]![1]!;
    map.set(sceneId, { sceneId, durationSec: Math.max(1, dur - 0.5), holdDurationSec: dur });
  }
  return map;
}

export interface RoleIsolationConfig {
  expectedEmail: string;
  expectedIsOwner: boolean;
  expectedRole: string | null;
  companyCode?: string;
  allowedRoutePatterns: RegExp[];
  forbiddenNavLabels: string[];
}

export interface TimelineEntry {
  sceneId: string;
  startingRoute: string;
  startSec: number;
  endSec: number;
  actualDurationSec: number;
  targetHoldSec: number;
  audioDurationSec: number;
}

export class DemoRecorder {
  readonly roleSlug: string;
  readonly page: Page;
  readonly context: BrowserContext;
  readonly baseURL: string;
  readonly timings: Map<string, SceneTimingTarget>;
  readonly recordingStartMs: number;
  readonly timeline: TimelineEntry[] = [];
  readonly isolation: RoleIsolationConfig;

  constructor(opts: {
    roleSlug: string;
    page: Page;
    context: BrowserContext;
    baseURL: string;
    isolation: RoleIsolationConfig;
    recordingStartMs?: number;
  }) {
    this.roleSlug = opts.roleSlug;
    this.page = opts.page;
    this.context = opts.context;
    this.baseURL = opts.baseURL.replace(/\/$/, '');
    this.isolation = opts.isolation;
    this.timings = loadSceneTimings(opts.roleSlug);
    this.recordingStartMs = opts.recordingStartMs ?? Date.now();
  }

  async showCard(variant: 'intro' | 'outro', title: string, subtitle: string) {
    const badge = variant === 'intro' ? 'PRODUCT WALKTHROUGH' : 'LEDGERWORKS';
    await this.page.setContent(
      `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="utf-8" />
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            width: 1920px;
            height: 1080px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: radial-gradient(circle at 20% 20%, #0f3d3e 0%, #0b1320 55%, #060911 100%);
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            color: #f8fafc;
            overflow: hidden;
          }
          .card {
            text-align: center;
            padding: 72px 96px;
            border-radius: 28px;
            background: rgba(15, 23, 42, 0.72);
            border: 1px solid rgba(45, 212, 191, 0.28);
            box-shadow: 0 32px 80px rgba(0, 0, 0, 0.55);
            max-width: 1360px;
            animation: fadeIn 0.6s ease-out;
          }
          .badge {
            display: inline-block;
            padding: 10px 22px;
            border-radius: 999px;
            font-size: 18px;
            font-weight: 700;
            letter-spacing: 0.16em;
            color: #5eead4;
            background: rgba(20, 184, 166, 0.14);
            border: 1px solid rgba(94, 234, 212, 0.3);
            margin-bottom: 30px;
          }
          h1 {
            font-size: 72px;
            font-weight: 700;
            letter-spacing: -0.02em;
            line-height: 1.15;
            margin-bottom: 22px;
            color: #ffffff;
          }
          p {
            font-size: 30px;
            line-height: 1.45;
            color: #cbd5e1;
            font-weight: 400;
          }
          @keyframes fadeIn {
            from { opacity: 0; transform: translateY(14px); }
            to { opacity: 1; transform: translateY(0); }
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="badge">${badge}</div>
          <h1>${title}</h1>
          <p>${subtitle}</p>
        </div>
      </body>
      </html>`,
      { waitUntil: 'load' },
    );
  }

  async installVisualAids() {
    await this.page.evaluate(() => {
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

      // Subtle privacy blur for sensitive identifiers if any appear outside standard business names.
      const sensitiveSelectors = [
        '[data-field="phone"]',
        '[data-field="accountNumber"]',
        '[data-field="contactPhone"]',
      ];
      for (const sel of sensitiveSelectors) {
        for (const el of document.querySelectorAll(sel)) {
          (el as HTMLElement).style.filter = 'blur(4px)';
        }
      }
    });
  }

  async clearHighlight() {
    await this.page
      .evaluate(() => {
        const hl = document.getElementById('lw-demo-highlight');
        if (hl) hl.style.display = 'none';
      })
      .catch(() => {});
  }

  async highlight(locator: Locator, pauseMs = 350) {
    await this.installVisualAids();
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    const box = await locator.boundingBox().catch(() => null);
    if (!box) return;
    await this.page.evaluate(
      ({ x, y, width, height }) => {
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
      },
      box,
    );
    await this.page.waitForTimeout(pauseMs);
  }

  async clickSmooth(locator: Locator, pauseAfterMs = 450) {
    await this.highlight(locator, 300);
    await this.page.evaluate(() => {
      document.getElementById('lw-demo-cursor')?.classList.add('clicking');
    });
    await locator.click();
    await this.page.evaluate(() => {
      document.getElementById('lw-demo-cursor')?.classList.remove('clicking');
    });
    await this.page.waitForTimeout(pauseAfterMs);
    await this.installVisualAids().catch(() => {});
  }

  async smoothScroll(deltaY: number, pauseAfterMs = 450) {
    await this.page.evaluate((dy) => {
      window.scrollBy({ top: dy, behavior: 'smooth' });
    }, deltaY);
    await this.page.waitForTimeout(pauseAfterMs);
  }

  async gotoRoute(routePath: string) {
    const target = `${this.baseURL}${routePath.startsWith('/') ? routePath : `/${routePath}`}`;
    await this.page.goto(target);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await this.installVisualAids();
    await this.assertRoleIsolation();
  }

  async clickNavLink(label: string) {
    const link = this.page
      .getByRole('navigation', { name: 'Side navigation' })
      .getByRole('link', { name: label, exact: true });
    await this.clickSmooth(link, 500);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await this.installVisualAids();
    await this.assertRoleIsolation();
  }

  async assertRoleIsolation() {
    const currentUrl = this.page.url();
    if (!currentUrl.startsWith('http')) return; // Title / Outro card

    const pathname = new URL(currentUrl).pathname;
    const allowed = this.isolation.allowedRoutePatterns.some((re) => re.test(pathname));
    if (!allowed) {
      throw new Error(`ROLE ISOLATION VIOLATION: route "${pathname}" is outside allowlist for ${this.roleSlug}`);
    }

    const check = await this.page.evaluate(async (forbiddenNav) => {
      const h1 = document.querySelector('h1')?.textContent?.trim() ?? '';
      if (/access denied|forbidden|something went wrong/i.test(h1)) {
        return { error: `Forbidden/error page rendered: h1="${h1}"` };
      }
      const navLinks = [
        ...document.querySelectorAll('nav[aria-label="Side navigation"] a'),
      ].map((a) => a.textContent?.replace(/\d+$/, '').trim() ?? '');
      const badNav = navLinks.filter((lbl) => forbiddenNav.includes(lbl));
      if (badNav.length > 0) {
        return { error: `Forbidden sidebar links visible: ${badNav.join(', ')}` };
      }

      const sessRes = await fetch('/api/auth/session');
      if (!sessRes.ok) {
        return { error: `Session check failed with HTTP ${sessRes.status}` };
      }
      const session = await sessRes.json();
      const compRes = await fetch('/api/me/companies');
      const companies = compRes.ok ? await compRes.json() : [];
      return { session, companies };
    }, this.isolation.forbiddenNavLabels);

    if ('error' in check && check.error) {
      throw new Error(`ROLE ISOLATION VIOLATION (${this.roleSlug}): ${check.error}`);
    }

    const user = check.session?.user;
    if (!user || user.email !== this.isolation.expectedEmail) {
      throw new Error(
        `ROLE ISOLATION VIOLATION: authenticated user changed to "${user?.email}" (expected "${this.isolation.expectedEmail}")`,
      );
    }
    if (Boolean(user.isOwner) !== this.isolation.expectedIsOwner) {
      throw new Error(
        `ROLE ISOLATION VIOLATION: isOwner=${user.isOwner} (expected ${this.isolation.expectedIsOwner})`,
      );
    }
    if (!this.isolation.expectedIsOwner && this.isolation.expectedRole) {
      const code = this.isolation.companyCode ?? 'MIP';
      const membership = (check.companies as { code: string; role: string | null }[]).find(
        (c) => c.code === code,
      );
      if (!membership || membership.role !== this.isolation.expectedRole) {
        throw new Error(
          `ROLE ISOLATION VIOLATION: expected role "${this.isolation.expectedRole}" on ${code}, got "${membership?.role}"`,
        );
      }
    }
  }

  async signIn(email: string, password: string) {
    await this.page.goto(`${this.baseURL}/`);
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await this.installVisualAids();

    const emailField = this.page.getByLabel('Email');
    await this.highlight(emailField, 250);
    await emailField.fill(email);

    const passField = this.page.getByLabel('Password');
    await this.highlight(passField, 250);
    await passField.fill(password);

    const signInBtn = this.page.getByRole('button', { name: 'Sign in' });
    await this.clickSmooth(signInBtn, 500);
    await expect(this.page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible({
      timeout: 15000,
    });
    await this.installVisualAids();
    await this.assertRoleIsolation();
  }

  async runScene(
    sceneId: string,
    startingRoute: string,
    actionFn: () => Promise<void>,
  ): Promise<void> {
    const timing = this.timings.get(sceneId) ?? {
      sceneId,
      durationSec: 10,
      holdDurationSec: 10.5,
    };

    const sceneStartMs = Date.now();
    const startSec = Number(((sceneStartMs - this.recordingStartMs) / 1000).toFixed(3));

    await actionFn();

    const elapsedMs = Date.now() - sceneStartMs;
    if (process.env.DEMO_DRY_RUN === '1') {
      await this.page.waitForTimeout(250);
    } else {
      const targetMs = Math.round(timing.holdDurationSec * 1000);
      if (elapsedMs < targetMs) {
        await this.page.waitForTimeout(targetMs - elapsedMs);
      }
    }
    await this.clearHighlight();

    const endSec = Number(((Date.now() - this.recordingStartMs) / 1000).toFixed(3));
    this.timeline.push({
      sceneId,
      startingRoute,
      startSec,
      endSec,
      actualDurationSec: Number((endSec - startSec).toFixed(3)),
      targetHoldSec: timing.holdDurationSec,
      audioDurationSec: timing.durationSec,
    });
  }

  async finalize() {
    const roleDir = path.resolve(`demo/roles/${this.roleSlug}`);
    const outDir = path.join(roleDir, 'output');

    if (process.env.DEMO_DRY_RUN === '1') {
      await this.context.close();
      rmSync(path.join(outDir, '.tmp-video'), { recursive: true, force: true });
      return;
    }

    mkdirSync(outDir, { recursive: true });

    const timelinePath = path.join(roleDir, 'timeline.json');
    const totalDurationSec =
      this.timeline.length > 0 ? this.timeline[this.timeline.length - 1]!.endSec : 0;

    writeFileSync(
      timelinePath,
      JSON.stringify(
        {
          roleSlug: this.roleSlug,
          recordedAt: new Date().toISOString(),
          viewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
          totalDurationSec,
          scenes: this.timeline,
        },
        null,
        2,
      ),
    );

    const video = this.page.video();
    await this.context.close();
    if (video) {
      const videoSrc = await video.path();
      const rawDest = path.join(outDir, 'raw-recording.webm');
      copyFileSync(videoSrc, rawDest);
    }
  }
}
