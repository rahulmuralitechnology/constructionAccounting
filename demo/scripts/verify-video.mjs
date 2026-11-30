import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assertApproved, loadEnv } from './lib.mjs';

function parseRoleArg(argv) {
  const arg = argv.find((a) => a.startsWith('--role='));
  if (!arg) throw new Error('Usage: node demo/scripts/verify-video.mjs --role=<slug>');
  return arg.slice('--role='.length).trim();
}

function probeMedia(filePath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
    { encoding: 'utf8' },
  );
  return JSON.parse(out);
}

function validateSrt(srtPath) {
  const txt = readFileSync(srtPath, 'utf8').trim();
  if (!txt) throw new Error('SRT file is empty');
  if (/[\u0D00-\u0D7F]/.test(txt)) {
    throw new Error('SRT file contains Malayalam characters — subtitles must be English only.');
  }
  const blocks = txt.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    if (lines.length < 3) throw new Error(`Invalid SRT block: ${block}`);
    if (!/^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/.test(lines[1])) {
      throw new Error(`Invalid SRT timestamp: ${lines[1]}`);
    }
    const textLines = lines.slice(2);
    if (textLines.length > 2) {
      throw new Error(`SRT cue exceeds 2 lines (${textLines.length}): ${block}`);
    }
  }
  return { cueCount: blocks.length };
}

function main() {
  loadEnv();
  const roleSlug = parseRoleArg(process.argv.slice(2));
  assertApproved(roleSlug);

  const roleDir = path.resolve(`demo/roles/${roleSlug}`);
  const outDir = path.join(roleDir, 'output');
  const baseMp4 = path.join(outDir, `${roleSlug}-demo.mp4`);
  const srtPath = path.join(outDir, `${roleSlug}-demo.srt`);
  const subtitledMp4 = path.join(outDir, `${roleSlug}-demo-subtitled.mp4`);
  const timelinePath = path.join(roleDir, 'timeline.json');
  const durationsPath = path.join(roleDir, 'audio/durations.json');

  for (const f of [baseMp4, srtPath, subtitledMp4, timelinePath, durationsPath]) {
    if (!existsSync(f)) throw new Error(`Missing deliverable: ${f}`);
  }

  const timeline = JSON.parse(readFileSync(timelinePath, 'utf8'));
  const durations = JSON.parse(readFileSync(durationsPath, 'utf8'));
  const srtInfo = validateSrt(srtPath);

  const baseProbe = probeMedia(baseMp4);
  const subProbe = probeMedia(subtitledMp4);

  const checkStream = (probe, label) => {
    const v = probe.streams.find((s) => s.codec_type === 'video');
    const a = probe.streams.find((s) => s.codec_type === 'audio');
    if (!v || !a) throw new Error(`${label} missing video or audio stream`);
    if (v.width !== 1920 || v.height !== 1080) {
      throw new Error(`${label} resolution ${v.width}x${v.height} !== 1920x1080`);
    }
    if (v.codec_name !== 'h264') throw new Error(`${label} video codec ${v.codec_name} !== h264`);
    if (a.codec_name !== 'aac') throw new Error(`${label} audio codec ${a.codec_name} !== aac`);
    const vDur = Number(v.duration ?? probe.format.duration);
    const aDur = Number(a.duration ?? probe.format.duration);
    if (Math.abs(vDur - aDur) > 2.5) {
      throw new Error(`${label} A/V duration mismatch: video=${vDur}s audio=${aDur}s`);
    }
    return {
      durationSec: Number(Number(probe.format.duration).toFixed(3)),
      videoCodec: v.codec_name,
      audioCodec: a.codec_name,
      resolution: `${v.width}x${v.height}`,
      fps: v.r_frame_rate,
      audioDurationSec: Number(aDur.toFixed(3)),
    };
  };

  const baseStats = checkStream(baseProbe, `${roleSlug}-demo.mp4`);
  const subStats = checkStream(subProbe, `${roleSlug}-demo-subtitled.mp4`);

  if (timeline.scenes.length !== durations.scenes.length) {
    throw new Error(
      `Scene count mismatch: timeline=${timeline.scenes.length} vs audio=${durations.scenes.length}`,
    );
  }

  // Extract a review frame every 5 seconds from subtitled MP4
  const framesDir = path.join(outDir, 'review-frames');
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  execFileSync(
    'ffmpeg',
    ['-y', '-i', subtitledMp4, '-vf', 'fps=1/5', path.join(framesDir, 'frame-%03d.png')],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const frames = readdirSync(framesDir)
    .filter((f) => f.endsWith('.png'))
    .sort();
  if (frames.length === 0) throw new Error('No review frames extracted');

  const report = {
    roleSlug,
    verifiedAt: new Date().toISOString(),
    status: 'PASSED',
    sceneCount: timeline.scenes.length,
    totalAudioSpeechSec: durations.totalAudioDurationSec,
    srtCueCount: srtInfo.cueCount,
    baseVideo: baseStats,
    subtitledVideo: subStats,
    reviewFrameCount: frames.length,
    reviewFramesDir: `demo/roles/${roleSlug}/output/review-frames`,
  };

  const reportPath = path.join(outDir, 'verification.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`Verification PASSED for ${roleSlug}:`, JSON.stringify(report));
}

try {
  main();
} catch (err) {
  console.error('Verification FAILED:', err.message);
  process.exit(1);
}
