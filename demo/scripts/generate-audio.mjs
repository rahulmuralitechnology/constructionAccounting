import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ALL_ROLES, assertApproved, loadEnv, parseScript, sha256 } from './lib.mjs';

function parseArgs(argv) {
  let role = null;
  let all = false;
  let force = false;
  for (const arg of argv) {
    if (arg.startsWith('--role=')) role = arg.slice('--role='.length).trim();
    else if (arg === '--all') all = true;
    else if (arg === '--force') force = true;
  }
  if (!role && !all) {
    throw new Error('Usage: node demo/scripts/generate-audio.mjs --role=<slug> | --all [--force]');
  }
  return { roles: all ? ALL_ROLES : [role], force };
}

function probeDurationSec(filePath) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ],
    { encoding: 'utf8' },
  ).trim();
  const dur = Number(out);
  if (!Number.isFinite(dur) || dur <= 0.3) {
    throw new Error(`Invalid audio duration (${out}) for ${filePath}`);
  }
  return Number(dur.toFixed(3));
}

function synthesizeScene({ text, voiceId, modelId, languageCode, outputPath }) {
  const args = [
    'text-to-speech',
    'convert',
    '--voice-id',
    voiceId,
    '--model-id',
    modelId,
    '--output-format',
    'mp3_44100_128',
    '--voice-settings.stability',
    '0.5',
    '--voice-settings.similarity-boost',
    '0.75',
    '--text',
    text,
    '--output',
    outputPath,
  ];
  if (languageCode && modelId !== 'eleven_multilingual_v2') {
    args.push('--language-code', languageCode);
  }
  execFileSync('elevenlabs', args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
}

function main() {
  const { roles, force } = parseArgs(process.argv.slice(2));
  const env = loadEnv();
  const modelId = env.ELEVENLABS_MODEL_ID || 'eleven_v4';
  const voiceId = env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
  const languageCode = env.ELEVENLABS_LANGUAGE_CODE || 'ml';

  for (const roleSlug of roles) {
    assertApproved(roleSlug);
    const script = parseScript(roleSlug);
    const audioDir = path.resolve(`demo/roles/${roleSlug}/audio`);
    mkdirSync(audioDir, { recursive: true });

    const manifestPath = path.join(audioDir, 'durations.json');
    const prevManifest = existsSync(manifestPath)
      ? JSON.parse(readFileSync(manifestPath, 'utf8'))
      : null;
    const prevByScene = new Map((prevManifest?.scenes ?? []).map((s) => [s.sceneId, s]));

    console.log(
      `Generating audio for "${roleSlug}" (${script.scenes.length} scenes, model=${modelId}, voice=${voiceId}, lang=${languageCode})...`,
    );

    const scenesOut = [];
    for (const scene of script.scenes) {
      const audioFile = `${scene.sceneId}.mp3`;
      const audioPath = path.join(audioDir, audioFile);
      const narrationHash = sha256(scene.narrationText);
      const cached = prevByScene.get(scene.sceneId);

      const canReuse =
        !force &&
        existsSync(audioPath) &&
        statSync(audioPath).size > 1000 &&
        cached &&
        cached.narrationHash === narrationHash &&
        prevManifest?.modelId === modelId &&
        prevManifest?.voiceId === voiceId &&
        prevManifest?.languageCode === languageCode;

      if (canReuse) {
        console.log(`  [cached] ${audioFile} (${cached.durationSec}s)`);
        scenesOut.push(cached);
        continue;
      }

      synthesizeScene({
        text: scene.narrationText,
        voiceId,
        modelId,
        languageCode,
        outputPath: audioPath,
      });

      const size = statSync(audioPath).size;
      if (size <= 1000) {
        throw new Error(`Generated audio file too small (${size} bytes): ${audioPath}`);
      }
      const durationSec = probeDurationSec(audioPath);
      const holdDurationSec = Number((durationSec + 0.5).toFixed(3));
      console.log(`  [generated] ${audioFile} (${durationSec}s, hold ${holdDurationSec}s, ${size} bytes)`);

      scenesOut.push({
        sceneId: scene.sceneId,
        title: scene.title,
        audioFile,
        durationSec,
        holdDurationSec,
        narrationText: scene.narrationText,
        subtitleText: scene.subtitleText,
        subtitleCues: scene.subtitleCues,
        narrationHash,
      });
    }

    const totalAudioDurationSec = Number(
      scenesOut.reduce((acc, s) => acc + s.durationSec, 0).toFixed(3),
    );
    const totalHoldDurationSec = Number(
      scenesOut.reduce((acc, s) => acc + s.holdDurationSec, 0).toFixed(3),
    );

    const manifest = {
      roleSlug,
      roleName: script.roleName,
      modelId,
      voiceId,
      languageCode,
      generatedAt: new Date().toISOString(),
      totalAudioDurationSec,
      totalHoldDurationSec,
      scenes: scenesOut,
    };

    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`Wrote ${manifestPath} (total audio=${totalAudioDurationSec}s, total hold=${totalHoldDurationSec}s)`);
  }
}

try {
  main();
} catch (err) {
  console.error('Audio generation failed:', err.message);
  process.exit(1);
}
