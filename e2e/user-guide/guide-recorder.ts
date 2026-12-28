import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { DEPLOY_URL } from '../support/deployment';

export type GuideStepKind = 'section' | 'field' | 'select' | 'action' | 'review';

export interface GuideStepRecord {
  kind: GuideStepKind;
  label: string;
  sampleValue: string;
  why: string;
  narration: string;
  status: 'passed' | 'failed';
  startMs: number;
  endMs: number;
}

export interface GuideMeta {
  id: string;
  number: number;
  title: string;
  category: string;
  role: string;
  companyName: string;
  routes: string[];
  durationSec: number;
  videoFile: string;
  vttFile: string;
  srtFile: string;
  steps: GuideStepRecord[];
  recordedAt: string;
}

interface Cue {
  startMs: number;
  endMs: number;
  text: string;
  audioPath: string;
}

export interface GuideRecorderOptions {
  id: string;
  number: number;
  title: string;
  category: string;
  role: string;
  companyName?: string;
  routes: string[];
}

export interface ExplainFieldOptions {
  label: string;
  why: string;
  narration: string;
  slowType?: boolean;
}

export interface ExplainSelectOptions {
  label: string;
  valueDisplay: string;
  why: string;
  narration: string;
}

export interface ExplainActionOptions {
  label: string;
  why: string;
  narration: string;
}

export interface GuideSession {
  page: Page;
  context: BrowserContext;
  narrate: (text: string, waitUntilDone?: boolean) => Promise<void>;
  moveCursorTo: (locator: Locator) => Promise<{ x: number; y: number }>;
  section: (title: string, narration: string) => Promise<void>;
  explainAndFill: (locator: Locator, value: string, opts: ExplainFieldOptions) => Promise<void>;
  explainAndSelect: (
    comboboxLocator: Locator,
    optionLocator: Locator,
    opts: ExplainSelectOptions,
  ) => Promise<void>;
  explainAndClick: (locator: Locator, opts: ExplainActionOptions) => Promise<void>;
  fillDate: (groupLocator: Locator, isoDate: string, opts: ExplainFieldOptions) => Promise<void>;
  highlightRegion: (locator: Locator, opts: ExplainActionOptions) => Promise<void>;
  clearFocus: () => Promise<void>;
  finish: () => Promise<GuideMeta>;
}

const OUT_ROOT = path.resolve('recordings/user-guide');
const VIDEOS_DIR = path.join(OUT_ROOT, 'videos');
const SUBS_DIR = path.join(OUT_ROOT, 'subtitles');
const META_DIR = path.join(OUT_ROOT, '.meta');
const TTS_CACHE_DIR = path.resolve('test-results/.tts-guide-cache');
const TMP_VIDEO_ROOT = path.resolve('test-results/.guide-tmp');

const TTS_VOICE = process.env.LW_GUIDE_VOICE ?? 'Rishi';
const TTS_RATE = process.env.LW_GUIDE_RATE ?? '168';

function ensureDirs() {
  for (const dir of [OUT_ROOT, VIDEOS_DIR, SUBS_DIR, META_DIR, TTS_CACHE_DIR, TMP_VIDEO_ROOT]) {
    mkdirSync(dir, { recursive: true });
  }
}

function synthesizeSpeechCached(text: string): { audioPath: string; durationMs: number } {
  const hash = createHash('sha256')
    .update(`${TTS_VOICE}:${TTS_RATE}:${text}`)
    .digest('hex')
    .slice(0, 20);
  const audioPath = path.join(TTS_CACHE_DIR, `${hash}.aiff`);
  const durPath = path.join(TTS_CACHE_DIR, `${hash}.dur.json`);

  if (existsSync(audioPath) && existsSync(durPath)) {
    const cached = JSON.parse(readFileSync(durPath, 'utf8')) as { durationMs: number };
    return { audioPath, durationMs: cached.durationMs };
  }

  execFileSync('say', ['-v', TTS_VOICE, '-r', TTS_RATE, '-o', audioPath, text], {
    stdio: 'pipe',
  });
  const durRaw = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      audioPath,
    ],
    { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  ).trim();
  const durationMs = Math.max(900, Math.ceil(Number.parseFloat(durRaw || '1') * 1000));
  writeFileSync(durPath, JSON.stringify({ durationMs }), 'utf8');
  return { audioPath, durationMs };
}

function fmtSrt(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const h = Math.floor(clamped / 3_600_000);
  const m = Math.floor((clamped % 3_600_000) / 60_000);
  const s = Math.floor((clamped % 60_000) / 1000);
  const msPart = clamped % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(msPart).padStart(3, '0')}`;
}

function fmtVtt(ms: number): string {
  return fmtSrt(ms).replace(',', '.');
}

function writeSubtitles(id: string, cues: Cue[]): { srtPath: string; vttPath: string } {
  const srtPath = path.join(SUBS_DIR, `${id}.srt`);
  const vttPath = path.join(SUBS_DIR, `${id}.vtt`);

  const srtBlocks = cues.map(
    (cue, idx) => `${idx + 1}\n${fmtSrt(cue.startMs)} --> ${fmtSrt(cue.endMs)}\n${cue.text}\n`,
  );
  writeFileSync(srtPath, srtBlocks.join('\n'), 'utf8');

  const vttBlocks = cues.map(
    (cue) => `${fmtVtt(cue.startMs)} --> ${fmtVtt(cue.endMs)}\n${cue.text}\n`,
  );
  writeFileSync(vttPath, `WEBVTT\n\n${vttBlocks.join('\n')}`, 'utf8');

  return { srtPath, vttPath };
}

const GUIDE_OVERLAY_INIT = () => {
  const mount = () => {
    if (!document.documentElement || document.getElementById('__lw_guide_styles')) return;

    const style = document.createElement('style');
    style.id = '__lw_guide_styles';
    style.textContent = `
      #__lw_spotlight {
        position: fixed;
        z-index: 2147483640;
        pointer-events: none;
        border: 3px solid #f59e0b;
        border-radius: 8px;
        box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.24), 0 8px 24px rgba(15, 23, 42, 0.22);
        background: rgba(254, 243, 199, 0.08);
        transition: left 280ms ease, top 280ms ease, width 280ms ease, height 280ms ease, opacity 200ms ease;
        opacity: 0;
      }
      #__lw_spotlight[data-visible="true"] {
        opacity: 1;
      }

      #__lw_callout {
        position: fixed;
        z-index: 2147483645;
        pointer-events: none;
        width: 390px;
        max-width: calc(100vw - 32px);
        background: rgba(15, 23, 42, 0.94);
        border: 1px solid rgba(245, 158, 11, 0.55);
        border-left: 4px solid #f59e0b;
        border-radius: 12px;
        padding: 10px 14px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        display: none;
      }
      #__lw_callout[data-visible="true"] {
        display: block;
      }
      #__lw_callout[data-corner="tr"] {
        top: 56px;
        right: 16px;
        bottom: auto;
        left: auto;
      }
      #__lw_callout[data-corner="bl"] {
        bottom: 72px;
        left: 16px;
        top: auto;
        right: auto;
      }
      #__lw_callout[data-corner="br"] {
        bottom: 72px;
        right: 16px;
        top: auto;
        left: auto;
      }
      #__lw_callout_title::after {
        content: attr(data-text);
        display: block;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.04em;
        color: #fbbf24;
        margin-bottom: 4px;
      }
      #__lw_callout_value[data-text=""] { display: none; }
      #__lw_callout_value::after {
        content: attr(data-text);
        display: block;
        font-size: 13px;
        font-weight: 600;
        color: #f8fafc;
        background: rgba(30, 41, 59, 0.9);
        border: 1px solid rgba(148, 163, 184, 0.3);
        border-radius: 6px;
        padding: 4px 8px;
        margin-bottom: 6px;
        word-break: break-word;
      }
      #__lw_callout_why[data-text=""] { display: none; }
      #__lw_callout_why::after {
        content: attr(data-text);
        display: block;
        font-size: 12px;
        line-height: 1.4;
        color: #cbd5e1;
      }

      #__lw_chapter_badge {
        position: fixed;
        top: 10px;
        right: 12px;
        z-index: 2147483646;
        pointer-events: none;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #__lw_chapter_badge[data-badge=""] { display: none; }
      #__lw_chapter_badge::after {
        content: attr(data-badge);
        display: inline-block;
        padding: 5px 13px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.04em;
        color: #ffffff;
        background: rgba(15, 23, 42, 0.90);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
        border: 1px solid rgba(56, 189, 248, 0.45);
      }

      #__lw_caption_bar {
        position: fixed;
        bottom: 12px;
        left: 50%;
        transform: translateX(-50%);
        max-width: min(90vw, 980px);
        z-index: 2147483646;
        pointer-events: none;
        text-align: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #__lw_caption_bar[data-caption=""] { display: none; }
      #__lw_caption_bar::after {
        content: attr(data-caption);
        display: inline-block;
        padding: 7px 16px;
        border-radius: 10px;
        font-size: 14px;
        line-height: 1.38;
        font-weight: 500;
        color: #f8fafc;
        background: rgba(15, 23, 42, 0.88);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        border: 1px solid rgba(255, 255, 255, 0.16);
      }

      #__lw_intro_card {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        z-index: 2147483646;
        pointer-events: none;
        width: 560px;
        max-width: calc(100vw - 48px);
        background: rgba(15, 23, 42, 0.95);
        border: 2px solid #38bdf8;
        border-radius: 16px;
        padding: 22px 26px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.52);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        text-align: left;
        display: none;
      }
      #__lw_intro_card[data-visible="true"] {
        display: block;
      }
      #__lw_intro_eyebrow::after {
        content: attr(data-text);
        display: block;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.08em;
        color: #38bdf8;
        margin-bottom: 6px;
      }
      #__lw_intro_title::after {
        content: attr(data-text);
        display: block;
        font-size: 20px;
        font-weight: 800;
        color: #f8fafc;
        line-height: 1.25;
        margin-bottom: 8px;
      }
      #__lw_intro_meta::after {
        content: attr(data-text);
        display: block;
        font-size: 13px;
        color: #cbd5e1;
      }

      #__lw_cursor {
        position: fixed;
        left: 0;
        top: 0;
        width: 28px;
        height: 28px;
        z-index: 2147483647;
        pointer-events: none;
        transform: translate(640px, 360px);
        transition: transform 460ms cubic-bezier(0.22, 1, 0.36, 1);
        filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.45));
      }

      #__lw_ripple {
        position: fixed;
        left: 0;
        top: 0;
        width: 34px;
        height: 34px;
        margin-left: -17px;
        margin-top: -17px;
        border-radius: 999px;
        border: 3px solid #f59e0b;
        background: rgba(245, 158, 11, 0.25);
        z-index: 2147483647;
        pointer-events: none;
        opacity: 0;
        transform: translate(-100px, -100px) scale(0.3);
      }
      #__lw_ripple.pulse {
        animation: __lw_ripple_anim 520ms ease-out forwards;
      }
      @keyframes __lw_ripple_anim {
        0% { opacity: 0.95; transform: translate(var(--rx), var(--ry)) scale(0.3); }
        100% { opacity: 0; transform: translate(var(--rx), var(--ry)) scale(2.2); }
      }
    `;
    (document.head ?? document.documentElement).appendChild(style);

    const spotlight = document.createElement('div');
    spotlight.id = '__lw_spotlight';
    spotlight.setAttribute('aria-hidden', 'true');
    spotlight.setAttribute('data-visible', 'false');

    const callout = document.createElement('div');
    callout.id = '__lw_callout';
    callout.setAttribute('aria-hidden', 'true');
    callout.setAttribute('data-visible', 'false');
    callout.setAttribute('data-corner', 'tr');
    const cTitle = document.createElement('div');
    cTitle.id = '__lw_callout_title';
    cTitle.setAttribute('data-text', '');
    const cValue = document.createElement('div');
    cValue.id = '__lw_callout_value';
    cValue.setAttribute('data-text', '');
    const cWhy = document.createElement('div');
    cWhy.id = '__lw_callout_why';
    cWhy.setAttribute('data-text', '');
    callout.appendChild(cTitle);
    callout.appendChild(cValue);
    callout.appendChild(cWhy);

    const badge = document.createElement('div');
    badge.id = '__lw_chapter_badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.setAttribute('data-badge', '');

    const caption = document.createElement('div');
    caption.id = '__lw_caption_bar';
    caption.setAttribute('aria-hidden', 'true');
    caption.setAttribute('data-caption', '');

    const intro = document.createElement('div');
    intro.id = '__lw_intro_card';
    intro.setAttribute('aria-hidden', 'true');
    intro.setAttribute('data-visible', 'false');
    const iEye = document.createElement('div');
    iEye.id = '__lw_intro_eyebrow';
    iEye.setAttribute('data-text', '');
    const iTitle = document.createElement('div');
    iTitle.id = '__lw_intro_title';
    iTitle.setAttribute('data-text', '');
    const iMeta = document.createElement('div');
    iMeta.id = '__lw_intro_meta';
    iMeta.setAttribute('data-text', '');
    intro.appendChild(iEye);
    intro.appendChild(iTitle);
    intro.appendChild(iMeta);

    const cursor = document.createElement('div');
    cursor.id = '__lw_cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.innerHTML = `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 2L22 14.5L13.5 16.5L17.5 24.5L14.2 26L10.2 18L4 22.5V2Z" fill="#0F172A" stroke="#F8FAFC" stroke-width="2" stroke-linejoin="round"/></svg>`;

    const ripple = document.createElement('div');
    ripple.id = '__lw_ripple';
    ripple.setAttribute('aria-hidden', 'true');

    const root = document.body ?? document.documentElement;
    root.appendChild(spotlight);
    root.appendChild(callout);
    root.appendChild(badge);
    root.appendChild(caption);
    root.appendChild(intro);
    root.appendChild(cursor);
    root.appendChild(ripple);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
};

export async function startGuideRecording(
  playwright: PlaywrightWorkerArgs['playwright'],
  options: GuideRecorderOptions,
): Promise<GuideSession> {
  ensureDirs();
  const chTmpDir = path.join(TMP_VIDEO_ROOT, `${options.id}-${Date.now()}`);
  mkdirSync(chTmpDir, { recursive: true });

  const browser = await playwright.chromium.launch({
    headless: false,
    args: ['--window-size=1300,790'],
  });
  const context = await browser.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: chTmpDir, size: { width: 1280, height: 720 } },
  });
  await context.addInitScript(GUIDE_OVERLAY_INIT);

  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  const companyName = options.companyName ?? 'Kaveri InfraBuild Projects Pvt. Ltd.';
  const startedAtMs = Date.now();
  const cues: Cue[] = [];
  const steps: GuideStepRecord[] = [];
  let lastCueEndMs = 0;

  let cursorX = 640;
  let cursorY = 360;
  let currentBadge = `USER GUIDE ${String(options.number).padStart(2, '0')} · ${options.category.toUpperCase()}`;
  let currentCaption = '';

  async function syncBasicOverlay() {
    try {
      await page.evaluate(
        ({ badge, caption, cx, cy }) => {
          const b = document.getElementById('__lw_chapter_badge');
          if (b) b.setAttribute('data-badge', badge);
          const c = document.getElementById('__lw_caption_bar');
          if (c) c.setAttribute('data-caption', caption);
          const cur = document.getElementById('__lw_cursor');
          if (cur) cur.style.transform = `translate(${Math.round(cx)}px, ${Math.round(cy)}px)`;
        },
        { badge: currentBadge, caption: currentCaption, cx: cursorX, cy: cursorY },
      );
    } catch {
      // Mid-navigation; restored on load.
    }
  }

  page.on('load', () => {
    void syncBasicOverlay();
  });

  await page.goto('/');

  async function waitUntilSpeechFinishes(extraMs = 0) {
    const nowElapsed = Date.now() - startedAtMs;
    const waitMs = Math.max(0, lastCueEndMs - nowElapsed) + extraMs;
    if (waitMs > 0) {
      await page.waitForTimeout(waitMs);
    }
  }

  async function narrate(text: string, waitUntilDone = true): Promise<void> {
    const { audioPath, durationMs } = synthesizeSpeechCached(text);
    const nowElapsed = Date.now() - startedAtMs;
    if (lastCueEndMs > nowElapsed) {
      await page.waitForTimeout(lastCueEndMs - nowElapsed);
    }
    const startMs = Date.now() - startedAtMs;
    const endMs = startMs + durationMs;
    lastCueEndMs = endMs + 180;
    currentCaption = text;
    await syncBasicOverlay();
    cues.push({ startMs, endMs, text, audioPath });
    if (waitUntilDone) {
      await page.waitForTimeout(durationMs + 280);
    }
  }

  async function clearFocus(): Promise<void> {
    try {
      await page.evaluate(() => {
        const sp = document.getElementById('__lw_spotlight');
        if (sp) sp.setAttribute('data-visible', 'false');
        const co = document.getElementById('__lw_callout');
        if (co) co.setAttribute('data-visible', 'false');
      });
    } catch {
      // Ignore if navigating
    }
  }

  async function setSpotlightAndCallout(
    box: { x: number; y: number; width: number; height: number },
    title: string,
    valueText: string,
    whyText: string,
  ) {
    const corner = box.y < 300 ? (box.x < 640 ? 'br' : 'bl') : 'tr';
    try {
      await page.evaluate(
        ({ bx, by, bw, bh, cTitle, cVal, cWhy, cCorner }) => {
          const sp = document.getElementById('__lw_spotlight');
          if (sp) {
            sp.style.left = `${Math.max(2, bx - 4)}px`;
            sp.style.top = `${Math.max(2, by - 4)}px`;
            sp.style.width = `${bw + 8}px`;
            sp.style.height = `${bh + 8}px`;
            sp.setAttribute('data-visible', 'true');
          }
          const co = document.getElementById('__lw_callout');
          const t = document.getElementById('__lw_callout_title');
          const v = document.getElementById('__lw_callout_value');
          const w = document.getElementById('__lw_callout_why');
          if (co && t && v && w) {
            t.setAttribute('data-text', cTitle);
            v.setAttribute('data-text', cVal);
            w.setAttribute('data-text', cWhy);
            co.setAttribute('data-corner', cCorner);
            co.setAttribute('data-visible', 'true');
          }
        },
        {
          bx: box.x,
          by: box.y,
          bw: box.width,
          bh: box.height,
          cTitle: title,
          cVal: valueText,
          cWhy: whyText,
          cCorner: corner,
        },
      );
    } catch {
      // Mid-navigation
    }
  }

  async function moveCursorTo(locator: Locator): Promise<{ x: number; y: number }> {
    await locator.waitFor({ state: 'visible' });
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) {
      return { x: cursorX, y: cursorY };
    }
    cursorX = box.x + Math.min(box.width * 0.5, box.width - 6);
    cursorY = box.y + Math.min(box.height * 0.5, box.height - 6);
    await syncBasicOverlay();
    await page.waitForTimeout(490);
    return { x: cursorX, y: cursorY };
  }

  async function triggerClickRipple(x: number, y: number) {
    try {
      await page.evaluate(
        ({ rx, ry }) => {
          const rp = document.getElementById('__lw_ripple');
          if (!rp) return;
          rp.classList.remove('pulse');
          rp.style.setProperty('--rx', `${Math.round(rx)}px`);
          rp.style.setProperty('--ry', `${Math.round(ry)}px`);
          void rp.offsetWidth;
          rp.classList.add('pulse');
        },
        { rx: x, ry: y },
      );
    } catch {
      // Ignore
    }
  }

  async function showIntroCard(visible: boolean) {
    try {
      await page.evaluate(
        ({ vis, eye, title, meta }) => {
          const card = document.getElementById('__lw_intro_card');
          const iEye = document.getElementById('__lw_intro_eyebrow');
          const iTitle = document.getElementById('__lw_intro_title');
          const iMeta = document.getElementById('__lw_intro_meta');
          if (card && iEye && iTitle && iMeta) {
            iEye.setAttribute('data-text', eye);
            iTitle.setAttribute('data-text', title);
            iMeta.setAttribute('data-text', meta);
            card.setAttribute('data-visible', vis ? 'true' : 'false');
          }
        },
        {
          vis: visible,
          eye: `SAAMS ACCOUNTINGS · USER GUIDE ${String(options.number).padStart(2, '0')}`,
          title: options.title,
          meta: `Role: ${options.role}   |   Sample Co: ${companyName}`,
        },
      );
    } catch {
      // Ignore
    }
  }

  // Intro title banner + opening narration
  await showIntroCard(true);
  await narrate(
    `Welcome to Guide ${options.number}: ${options.title}. Today we are working as ${options.role} for ${companyName}. Let us walk through each screen slowly, step by step.`,
    true,
  );
  await showIntroCard(false);

  async function section(title: string, narration: string): Promise<void> {
    await clearFocus();
    currentBadge = `GUIDE ${String(options.number).padStart(2, '0')} · ${title}`;
    await syncBasicOverlay();
    const startMs = Date.now() - startedAtMs;
    await narrate(narration, true);
    const endMs = Date.now() - startedAtMs;
    steps.push({
      kind: 'section',
      label: title,
      sampleValue: '',
      why: '',
      narration,
      status: 'passed',
      startMs,
      endMs,
    });
  }

  async function explainAndFill(
    locator: Locator,
    value: string,
    opts: ExplainFieldOptions,
  ): Promise<void> {
    await locator.waitFor({ state: 'visible' });
    await locator.scrollIntoViewIfNeeded();
    const box = (await locator.boundingBox()) ?? { x: cursorX, y: cursorY, width: 200, height: 40 };
    await setSpotlightAndCallout(
      box,
      `FIELD · ${opts.label}`,
      `Enter: ${value}`,
      `Why: ${opts.why}`,
    );
    const pt = await moveCursorTo(locator);
    const startMs = Date.now() - startedAtMs;
    await narrate(opts.narration, false);

    await triggerClickRipple(pt.x, pt.y);
    await locator.click();
    await page.waitForTimeout(160);
    await locator.fill('');
    if (opts.slowType === false || value.length > 48) {
      await locator.fill(value);
    } else {
      await locator.pressSequentially(value, { delay: 42 });
    }
    await waitUntilSpeechFinishes(420);
    const endMs = Date.now() - startedAtMs;
    steps.push({
      kind: 'field',
      label: opts.label,
      sampleValue: value,
      why: opts.why,
      narration: opts.narration,
      status: 'passed',
      startMs,
      endMs,
    });
  }

  async function explainAndSelect(
    comboboxLocator: Locator,
    optionLocator: Locator,
    opts: ExplainSelectOptions,
  ): Promise<void> {
    await comboboxLocator.waitFor({ state: 'visible' });
    await comboboxLocator.scrollIntoViewIfNeeded();
    const box = (await comboboxLocator.boundingBox()) ?? {
      x: cursorX,
      y: cursorY,
      width: 220,
      height: 40,
    };
    await setSpotlightAndCallout(
      box,
      `SELECT · ${opts.label}`,
      `Choose: ${opts.valueDisplay}`,
      `Why: ${opts.why}`,
    );
    const pt = await moveCursorTo(comboboxLocator);
    const startMs = Date.now() - startedAtMs;
    await narrate(opts.narration, false);

    await triggerClickRipple(pt.x, pt.y);
    await comboboxLocator.click();
    await optionLocator.waitFor({ state: 'visible' });
    const optPt = await moveCursorTo(optionLocator);
    await triggerClickRipple(optPt.x, optPt.y);
    await optionLocator.click();

    await waitUntilSpeechFinishes(380);
    const endMs = Date.now() - startedAtMs;
    steps.push({
      kind: 'select',
      label: opts.label,
      sampleValue: opts.valueDisplay,
      why: opts.why,
      narration: opts.narration,
      status: 'passed',
      startMs,
      endMs,
    });
  }

  async function explainAndClick(locator: Locator, opts: ExplainActionOptions): Promise<void> {
    await locator.waitFor({ state: 'visible' });
    await locator.scrollIntoViewIfNeeded();
    const box = (await locator.boundingBox()) ?? { x: cursorX, y: cursorY, width: 160, height: 38 };
    await setSpotlightAndCallout(box, `ACTION · ${opts.label}`, '', `Why: ${opts.why}`);
    const pt = await moveCursorTo(locator);
    const startMs = Date.now() - startedAtMs;
    await narrate(opts.narration, false);
    await page.waitForTimeout(750);
    await triggerClickRipple(pt.x, pt.y);
    await locator.click();
    await waitUntilSpeechFinishes(520);
    const endMs = Date.now() - startedAtMs;
    steps.push({
      kind: 'action',
      label: opts.label,
      sampleValue: '',
      why: opts.why,
      narration: opts.narration,
      status: 'passed',
      startMs,
      endMs,
    });
  }

  async function fillDate(
    groupLocator: Locator,
    isoDate: string,
    opts: ExplainFieldOptions,
  ): Promise<void> {
    const [year, month, day] = isoDate.split('-');
    const displayDmy = `${day}/${month}/${year}`;
    await groupLocator.waitFor({ state: 'visible' });
    await groupLocator.scrollIntoViewIfNeeded();
    const box = (await groupLocator.boundingBox()) ?? {
      x: cursorX,
      y: cursorY,
      width: 220,
      height: 40,
    };
    await setSpotlightAndCallout(
      box,
      `DATE · ${opts.label}`,
      `Enter: ${displayDmy}`,
      `Why: ${opts.why}`,
    );
    const firstSpin = groupLocator.getByRole('spinbutton').first();
    const pt = await moveCursorTo(firstSpin);
    const startMs = Date.now() - startedAtMs;
    await narrate(opts.narration, false);
    await triggerClickRipple(pt.x, pt.y);
    await firstSpin.click();
    await page.keyboard.type(`${day}${month}${year}`, { delay: 65 });
    await waitUntilSpeechFinishes(380);
    const endMs = Date.now() - startedAtMs;
    steps.push({
      kind: 'field',
      label: opts.label,
      sampleValue: displayDmy,
      why: opts.why,
      narration: opts.narration,
      status: 'passed',
      startMs,
      endMs,
    });
  }

  async function highlightRegion(locator: Locator, opts: ExplainActionOptions): Promise<void> {
    await locator.waitFor({ state: 'visible' });
    await locator.scrollIntoViewIfNeeded();
    const box = (await locator.boundingBox()) ?? { x: 40, y: 120, width: 600, height: 180 };
    await setSpotlightAndCallout(box, `REVIEW · ${opts.label}`, '', `Why: ${opts.why}`);
    cursorX = Math.min(1220, box.x + 28);
    cursorY = Math.min(680, box.y + 24);
    await syncBasicOverlay();
    await page.waitForTimeout(420);
    const startMs = Date.now() - startedAtMs;
    await narrate(opts.narration, true);
    await page.waitForTimeout(400);
    const endMs = Date.now() - startedAtMs;
    steps.push({
      kind: 'review',
      label: opts.label,
      sampleValue: '',
      why: opts.why,
      narration: opts.narration,
      status: 'passed',
      startMs,
      endMs,
    });
  }

  async function finish(): Promise<GuideMeta> {
    await clearFocus();
    await waitUntilSpeechFinishes(650);

    const elapsedSec = Math.max(4, (Date.now() - startedAtMs) / 1000);
    const recordedVideo = page.video();
    await context.close();
    await browser.close();

    const webmPath = recordedVideo ? await recordedVideo.path() : null;
    if (!webmPath || !existsSync(webmPath)) {
      throw new Error(`Recorded WebM not found for guide ${options.id}`);
    }

    const { srtPath } = writeSubtitles(options.id, cues);
    const outMp4Path = path.join(VIDEOS_DIR, `${options.id}.mp4`);

    const durStr = (elapsedSec + 1.0).toFixed(2);
    const inputs: string[] = ['-y', '-i', webmPath];
    for (const cue of cues) {
      inputs.push('-i', cue.audioPath);
    }
    inputs.push('-i', srtPath);
    const subInputIndex = 1 + cues.length;

    const filterParts: string[] = [];
    if (cues.length > 0) {
      const delayedLabels: string[] = [];
      for (let i = 0; i < cues.length; i += 1) {
        const cue = cues[i]!;
        const inIdx = 1 + i;
        const label = `v${i}`;
        filterParts.push(
          `[${inIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${Math.round(cue.startMs)}|${Math.round(cue.startMs)}[${label}]`,
        );
        delayedLabels.push(`[${label}]`);
      }
      filterParts.push(
        `${delayedLabels.join('')}amix=inputs=${cues.length}:normalize=0,volume=1.22[voice]`,
      );
    } else {
      filterParts.push(`anullsrc=r=44100:cl=stereo:d=${durStr}[voice]`);
    }

    const fadeOutStart = Math.max(0.2, elapsedSec - 1.2).toFixed(2);
    filterParts.push(
      `aevalsrc=0.28*sin(2*PI*130.81*t)+0.22*sin(2*PI*196.00*t)+0.22*sin(2*PI*246.94*t)+0.16*sin(2*PI*293.66*t)+0.12*sin(2*PI*329.63*t):s=44100:d=${durStr},aformat=sample_fmts=fltp:channel_layouts=stereo,lowpass=f=680,volume=0.042,afade=t=in:ss=0:d=1.0,afade=t=out:st=${fadeOutStart}:d=1.2[bgm]`,
    );
    filterParts.push(
      `[voice][bgm]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]`,
    );

    execFileSync(
      'ffmpeg',
      [
        ...inputs,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '0:v:0',
        '-map',
        '[aout]',
        '-map',
        `${subInputIndex}:s:0`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-c:s',
        'mov_text',
        '-metadata:s:s:0',
        'language=eng',
        '-movflags',
        '+faststart',
        '-shortest',
        outMp4Path,
      ],
      { stdio: 'pipe' },
    );

    rmSync(chTmpDir, { recursive: true, force: true });

    const finalDurRaw = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        outMp4Path,
      ],
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
    ).trim();

    const meta: GuideMeta = {
      id: options.id,
      number: options.number,
      title: options.title,
      category: options.category,
      role: options.role,
      companyName,
      routes: options.routes,
      durationSec: Math.round(Number.parseFloat(finalDurRaw || String(elapsedSec)) * 10) / 10,
      videoFile: `videos/${options.id}.mp4`,
      vttFile: `subtitles/${options.id}.vtt`,
      srtFile: `subtitles/${options.id}.srt`,
      steps,
      recordedAt: new Date().toISOString(),
    };

    writeFileSync(path.join(META_DIR, `${options.id}.json`), JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  }

  return {
    page,
    context,
    narrate,
    moveCursorTo,
    section,
    explainAndFill,
    explainAndSelect,
    explainAndClick,
    fillDate,
    highlightRegion,
    clearFocus,
    finish,
  };
}
