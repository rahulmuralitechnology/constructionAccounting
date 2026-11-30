import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { assertApproved, loadEnv } from './lib.mjs';

function parseRoleArg(argv) {
  const arg = argv.find((a) => a.startsWith('--role='));
  if (!arg) throw new Error('Usage: node demo/scripts/assemble-video.mjs --role=<slug>');
  return arg.slice('--role='.length).trim();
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

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildEnglishSrtCues(timeline, durations) {
  const durMap = new Map(durations.scenes.map((s) => [s.sceneId, s]));
  const cues = [];
  let index = 1;

  for (const tScene of timeline.scenes) {
    const dScene = durMap.get(tScene.sceneId);
    if (!dScene) {
      throw new Error(`Scene ${tScene.sceneId} missing from durations.json`);
    }
    const rawLines = dScene.subtitleCues ?? [dScene.subtitleText];
    // Verify strictly English-only (no Malayalam Unicode)
    for (const line of rawLines) {
      if (/[\u0D00-\u0D7F]/.test(line)) {
        throw new Error(`Malayalam characters found in English subtitle cue for ${tScene.sceneId}`);
      }
    }

    // Group cues so each rendered subtitle overlay shows max 2 lines at a time.
    // Since each cue in script.md is a concise single sentence/clause (<= 75 chars),
    // render each cue wrapped to at most 2 balanced lines!
    const totalWeights = rawLines.reduce((acc, l) => acc + Math.max(10, l.length), 0);
    const speakWindow = Math.min(dScene.durationSec, Math.max(0.8, tScene.actualDurationSec - 0.15));
    let cursor = tScene.startSec + 0.05;

    for (let i = 0; i < rawLines.length; i++) {
      const text = rawLines[i];
      const weight = Math.max(10, text.length) / totalWeights;
      const sliceDur = speakWindow * weight;
      const end = i === rawLines.length - 1 ? tScene.startSec + speakWindow : cursor + sliceDur - 0.04;

      // Wrap gracefully into <= 2 lines if longer than 50 chars
      let displayText = text;
      if (text.length > 50) {
        const words = text.split(' ');
        let line1 = '';
        let line2 = '';
        for (const w of words) {
          if ((line1 + ' ' + w).trim().length <= Math.ceil(text.length / 2) + 4 && !line2) {
            line1 = (line1 + ' ' + w).trim();
          } else {
            line2 = (line2 + ' ' + w).trim();
          }
        }
        displayText = line2 ? `${line1}\n${line2}` : line1;
      }

      cues.push({
        index: index++,
        startSec: Number(cursor.toFixed(3)),
        endSec: Number(Math.max(cursor + 0.4, end).toFixed(3)),
        text: displayText,
      });
      cursor += sliceDur;
    }
  }
  return cues;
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
            background: rgba(15, 23, 42, 0.86);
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
  loadEnv();
  const roleSlug = parseRoleArg(process.argv.slice(2));
  assertApproved(roleSlug);

  const roleDir = path.resolve(`demo/roles/${roleSlug}`);
  const outDir = path.join(roleDir, 'output');
  const rawVideo = path.join(outDir, 'raw-recording.webm');
  const timelinePath = path.join(roleDir, 'timeline.json');
  const durationsPath = path.join(roleDir, 'audio/durations.json');

  for (const req of [rawVideo, timelinePath, durationsPath]) {
    if (!existsSync(req)) {
      throw new Error(`Missing required file for assembly: ${req}`);
    }
  }

  const timeline = JSON.parse(readFileSync(timelinePath, 'utf8'));
  const durations = JSON.parse(readFileSync(durationsPath, 'utf8'));

  // 1. Write English SRT
  const cues = buildEnglishSrtCues(timeline, durations);
  const srtPath = path.join(outDir, `${roleSlug}-demo.srt`);
  const srtContent = cues
    .map((c) => `${c.index}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text}\n`)
    .join('\n');
  writeFileSync(srtPath, srtContent, 'utf8');
  console.log(`Generated English SRT (${cues.length} cues): ${srtPath}`);

  // 2. Build synchronized & loudnorm-normalized Malayalam narration track
  const narrationM4a = path.join(outDir, '.tmp-narration.m4a');
  const audioInputs = [];
  const audioFilters = [];
  const mixInputs = [];

  timeline.scenes.forEach((tScene, idx) => {
    const mp3Path = path.join(roleDir, 'audio', `${tScene.sceneId}.mp3`);
    if (!existsSync(mp3Path)) {
      throw new Error(`Missing audio clip: ${mp3Path}`);
    }
    const delayMs = Math.max(0, Math.round(tScene.startSec * 1000));
    const fadeOutStart = Math.max(0.05, Number((tScene.audioDurationSec - 0.03).toFixed(3)));
    audioInputs.push('-i', mp3Path);
    audioFilters.push(
      `[${idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,afade=t=in:st=0:d=0.02,afade=t=out:st=${fadeOutStart}:d=0.025,adelay=${delayMs}|${delayMs}[a${idx}]`,
    );
    mixInputs.push(`[a${idx}]`);
  });

  const totalDur = Math.max(timeline.totalDurationSec, 1);
  const filterComplex = [
    ...audioFilters,
    `${mixInputs.join('')}amix=inputs=${timeline.scenes.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${totalDur.toFixed(3)},loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
  ].join(';');

  execFileSync(
    'ffmpeg',
    [
      '-y',
      ...audioInputs,
      '-filter_complex',
      filterComplex,
      '-map',
      '[aout]',
      '-t',
      totalDur.toFixed(3),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      narrationM4a,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  console.log('Assembled & normalized Malayalam AAC narration track.');

  // 3. Produce base <role>-demo.mp4 (H.264 + AAC, 1920x1080, 30fps)
  const baseMp4 = path.join(outDir, `${roleSlug}-demo.mp4`);
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      rawVideo,
      '-i',
      narrationM4a,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-vf',
      'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-shortest',
      '-movflags',
      '+faststart',
      baseMp4,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  console.log(`Assembled base MP4: ${baseMp4}`);

  // 4. Render subtitle PNG overlays & burn into <role>-demo-subtitled.mp4
  const pngDir = path.join(outDir, '.sub-pngs');
  await renderSubtitlePngs(cues, pngDir);

  const subtitledMp4 = path.join(outDir, `${roleSlug}-demo-subtitled.mp4`);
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
      '-map',
      '0:a',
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
      '-c:a',
      'copy',
      '-movflags',
      '+faststart',
      subtitledMp4,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  console.log(`Assembled subtitled MP4: ${subtitledMp4}`);

  // Cleanup temp artifacts
  rmSync(pngDir, { recursive: true, force: true });
  rmSync(narrationM4a, { force: true });
}

main().catch((err) => {
  console.error('Assembly failed:', err.stderr?.toString() || err.message);
  process.exit(1);
});
