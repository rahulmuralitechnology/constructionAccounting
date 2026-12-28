import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { DEPLOY_URL } from '../support/deployment';

export type StepKind = 'positive' | 'negative' | 'edge';

export interface ChapterStepRecord {
  kind: StepKind;
  title: string;
  narration: string;
  status: 'passed' | 'failed';
  startMs: number;
  endMs: number;
}

export interface ChapterMeta {
  id: string;
  number: number;
  title: string;
  category: string;
  routes: string[];
  durationSec: number;
  videoFile: string;
  vttFile: string;
  srtFile: string;
  steps: ChapterStepRecord[];
  recordedAt: string;
}

interface Cue {
  startMs: number;
  endMs: number;
  text: string;
  audioPath: string;
}

export interface ChapterRecorderOptions {
  id: string;
  number: number;
  title: string;
  category: string;
  routes: string[];
}

export interface ChapterSession {
  page: Page;
  context: BrowserContext;
  narrate: (text: string, minWaitMs?: number) => Promise<void>;
  step: (
    kind: StepKind,
    title: string,
    narration: string,
    fn: () => Promise<void>,
  ) => Promise<void>;
  finish: () => Promise<ChapterMeta>;
}

const OUT_ROOT = path.resolve('recordings/all-chapters');
const VIDEOS_DIR = path.join(OUT_ROOT, 'videos');
const SUBS_DIR = path.join(OUT_ROOT, 'subtitles');
const META_DIR = path.join(OUT_ROOT, '.meta');
const TTS_CACHE_DIR = path.resolve('test-results/.tts-cache');
const TMP_VIDEO_ROOT = path.resolve('test-results/.chapter-tmp');

const TTS_VOICE = process.env.LW_TTS_VOICE ?? 'Rishi';
const TTS_RATE = process.env.LW_TTS_RATE ?? '205';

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
  const durationMs = Math.max(800, Math.ceil(Number.parseFloat(durRaw || '1') * 1000));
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

const OVERLAY_INIT_SCRIPT = () => {
  const mount = () => {
    if (!document.documentElement || document.getElementById('__lw_overlay_styles')) return;
    const style = document.createElement('style');
    style.id = '__lw_overlay_styles';
    style.textContent = `
      #__lw_chapter_badge {
        position: fixed;
        top: 10px;
        right: 12px;
        z-index: 2147483647;
        pointer-events: none;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #__lw_chapter_badge[data-badge=""] { display: none; }
      #__lw_chapter_badge::after {
        content: attr(data-badge);
        display: inline-block;
        padding: 5px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.04em;
        color: #ffffff;
        background: rgba(15, 23, 42, 0.88);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
        border: 1px solid rgba(255, 255, 255, 0.22);
      }
      #__lw_chapter_badge[data-kind="positive"]::after {
        background: rgba(5, 122, 85, 0.92);
      }
      #__lw_chapter_badge[data-kind="negative"]::after {
        background: rgba(185, 28, 28, 0.92);
      }
      #__lw_chapter_badge[data-kind="edge"]::after {
        background: rgba(67, 56, 202, 0.92);
      }
      #__lw_caption_bar {
        position: fixed;
        bottom: 14px;
        left: 50%;
        transform: translateX(-50%);
        max-width: min(88vw, 960px);
        z-index: 2147483647;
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
        line-height: 1.35;
        font-weight: 500;
        color: #f8fafc;
        background: rgba(15, 23, 42, 0.86);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        border: 1px solid rgba(255, 255, 255, 0.16);
      }
    `;
    (document.head ?? document.documentElement).appendChild(style);

    const badge = document.createElement('div');
    badge.id = '__lw_chapter_badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.setAttribute('data-badge', '');
    badge.setAttribute('data-kind', 'positive');

    const caption = document.createElement('div');
    caption.id = '__lw_caption_bar';
    caption.setAttribute('aria-hidden', 'true');
    caption.setAttribute('data-caption', '');

    (document.body ?? document.documentElement).appendChild(badge);
    (document.body ?? document.documentElement).appendChild(caption);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
};

export async function startChapterRecording(
  playwright: PlaywrightWorkerArgs['playwright'],
  options: ChapterRecorderOptions,
): Promise<ChapterSession> {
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
  await context.addInitScript(OVERLAY_INIT_SCRIPT);

  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const startedAtMs = Date.now();
  const cues: Cue[] = [];
  const steps: ChapterStepRecord[] = [];
  let lastCueEndMs = 0;
  let currentBadge = `CH ${String(options.number).padStart(2, '0')} · INTRO`;
  let currentKind = 'positive';
  let currentCaption = options.title;

  async function syncOverlay() {
    try {
      await page.evaluate(
        ({ badge, kind, caption }) => {
          const b = document.getElementById('__lw_chapter_badge');
          if (b) {
            b.setAttribute('data-badge', badge);
            b.setAttribute('data-kind', kind);
          }
          const c = document.getElementById('__lw_caption_bar');
          if (c) {
            c.setAttribute('data-caption', caption);
          }
        },
        { badge: currentBadge, kind: currentKind, caption: currentCaption },
      );
    } catch {
      // Page may be mid-navigation; next navigation restores attributes on settle.
    }
  }

  page.on('load', () => {
    void syncOverlay();
  });

  await page.goto('/');

  async function narrate(text: string, minWaitMs = 0) {
    const { audioPath, durationMs } = synthesizeSpeechCached(text);
    const nowElapsed = Date.now() - startedAtMs;
    if (lastCueEndMs > nowElapsed) {
      await page.waitForTimeout(lastCueEndMs - nowElapsed);
    }
    const startMs = Date.now() - startedAtMs;
    const endMs = startMs + durationMs;
    lastCueEndMs = endMs + 150;
    currentCaption = text;
    await syncOverlay();
    cues.push({ startMs, endMs, text, audioPath });
    if (minWaitMs > 0) {
      await page.waitForTimeout(minWaitMs);
    }
  }

  async function step(kind: StepKind, title: string, narration: string, fn: () => Promise<void>) {
    const chTag = `CH ${String(options.number).padStart(2, '0')} · ${kind.toUpperCase()} · ${title}`;
    currentBadge = chTag;
    currentKind = kind;
    await syncOverlay();

    const stepStartMs = Date.now() - startedAtMs;
    await narrate(narration);
    await fn();
    await page.waitForTimeout(220);
    const stepEndMs = Date.now() - startedAtMs;

    steps.push({
      kind,
      title,
      narration,
      status: 'passed',
      startMs: stepStartMs,
      endMs: stepEndMs,
    });
  }

  // Opening chapter intro cue
  await narrate(`Chapter ${options.number}: ${options.title}.`);

  async function finish(): Promise<ChapterMeta> {
    const nowElapsed = Date.now() - startedAtMs;
    const remainingSpeak = Math.max(0, lastCueEndMs - nowElapsed);
    await page.waitForTimeout(remainingSpeak + 450);

    const elapsedSec = Math.max(3, (Date.now() - startedAtMs) / 1000);
    const recordedVideo = page.video();
    await context.close();
    await browser.close();

    const webmPath = recordedVideo ? await recordedVideo.path() : null;
    if (!webmPath || !existsSync(webmPath)) {
      throw new Error(`Recorded WebM not found for chapter ${options.id}`);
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
        `${delayedLabels.join('')}amix=inputs=${cues.length}:normalize=0,volume=1.18[voice]`,
      );
    } else {
      filterParts.push(`anullsrc=r=44100:cl=stereo:d=${durStr}[voice]`);
    }

    const fadeOutStart = Math.max(0.2, elapsedSec - 1.2).toFixed(2);
    filterParts.push(
      `aevalsrc=0.28*sin(2*PI*130.81*t)+0.22*sin(2*PI*196.00*t)+0.22*sin(2*PI*246.94*t)+0.16*sin(2*PI*293.66*t)+0.12*sin(2*PI*329.63*t):s=44100:d=${durStr},aformat=sample_fmts=fltp:channel_layouts=stereo,lowpass=f=720,volume=0.04,afade=t=in:ss=0:d=1.0,afade=t=out:st=${fadeOutStart}:d=1.2[bgm]`,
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
        '22',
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

    const meta: ChapterMeta = {
      id: options.id,
      number: options.number,
      title: options.title,
      category: options.category,
      routes: options.routes,
      durationSec:
        Math.round((Number.parseFloat(finalDurRaw || String(elapsedSec)) || elapsedSec) * 10) / 10,
      videoFile: `videos/${options.id}.mp4`,
      vttFile: `subtitles/${options.id}.vtt`,
      srtFile: `subtitles/${options.id}.srt`,
      steps,
      recordedAt: new Date().toISOString(),
    };

    writeFileSync(path.join(META_DIR, `${options.id}.json`), JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  }

  return { page, context, narrate, step, finish };
}
