import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ALL_ROLES, assertApproved, loadEnv, parseScript } from './lib.mjs';

function parseArgs(argv) {
  let role = null;
  let skipAudio = false;
  let forceAudio = false;
  let skipRecord = false;

  for (const arg of argv) {
    if (arg.startsWith('--role=')) role = arg.slice('--role='.length).trim();
    else if (arg === '--skip-audio') skipAudio = true;
    else if (arg === '--force-audio') forceAudio = true;
    else if (arg === '--skip-record') skipRecord = true;
  }

  return {
    roles: role ? [role] : ALL_ROLES,
    skipAudio,
    forceAudio,
    skipRecord,
  };
}

function runNode(scriptPath, args) {
  execFileSync('node', [scriptPath, ...args], { stdio: 'inherit' });
}

function runPlaywright(specPath) {
  execFileSync(
    'pnpm',
    ['exec', 'playwright', 'test', '-c', 'demo/playwright.demo.config.ts', specPath],
    { stdio: 'inherit' },
  );
}

export function buildReadmeReport() {
  const rows = [];
  for (const roleSlug of ALL_ROLES) {
    const script = parseScript(roleSlug);
    const verPath = path.resolve(`demo/roles/${roleSlug}/output/verification.json`);
    const durPath = path.resolve(`demo/roles/${roleSlug}/audio/durations.json`);
    const ver = existsSync(verPath) ? JSON.parse(readFileSync(verPath, 'utf8')) : null;
    const dur = existsSync(durPath) ? JSON.parse(readFileSync(durPath, 'utf8')) : null;

    const featuresCount = script.scenes.length;
    const durationStr = ver
      ? `${ver.subtitledVideo.durationSec}s (${(ver.subtitledVideo.durationSec / 60).toFixed(2)}m)`
      : dur
        ? `Audio ${dur.totalAudioDurationSec}s (not recorded yet)`
        : `Planned ~${script.scenes.reduce((a, s) => a + s.targetDurationSec, 0)}s`;

    const statusStr = ver
      ? `Verified (${ver.status})`
      : 'Pipeline ready (awaiting ElevenLabs quota/run)';

    const outputs = ver
      ? `\`demo/roles/${roleSlug}/output/${roleSlug}-demo.mp4\`, \`.srt\`, \`-subtitled.mp4\``
      : `\`demo/roles/${roleSlug}/script.md\`, \`record.spec.ts\``;

    rows.push({
      roleSlug,
      roleName: script.roleName,
      scenes: featuresCount,
      durationStr,
      statusStr,
      outputs,
      script,
      ver,
    });
  }

  const lines = [
    '# LedgerWorks Multi-Role Demo Video Automation',
    '',
    'Automated multi-role product demo pipeline using **Playwright** (Chromium headed, `1920×1080`, `deviceScaleFactor: 1`), **ElevenLabs** (`eleven_v4`, Malayalam narration `ml`), and **FFmpeg** (H.264/AAC, EBU R128 loudness normalization, English `.srt`, and burned-in English subtitles).',
    '',
    '> **Environment:** Staging only (`DEMO_ENVIRONMENT=staging`, `DEMO_APP_URL=https://localhost:8443`). Never run against production.',
    '> **Role Matrix:** See [Role Access Matrix](role-access-matrix.md) for the full 7-role RBAC permission mapping and observed discrepancies (D1–D9).',
    '',
    '---',
    '',
    '## Role Summary & Verification Status',
    '',
    '| Role | Slug | Scenes | Video Duration | Verification Status | Output / Deliverables |',
    '| :--- | :--- | :---: | :---: | :--- | :--- |',
    ...rows.map(
      (r) =>
        `| **${r.roleName}** | \`${r.roleSlug}\` | ${r.scenes} | ${r.durationStr} | ${r.statusStr} | ${r.outputs} |`,
    ),
    '',
    '---',
    '',
    '## Repeatable Commands',
    '',
    '```bash',
    '# 1. Ensure local Docker staging & fake demo seed data are ready',
    'pnpm deploy:up',
    'node demo/scripts/seed-staging.mjs',
    '',
    '# 2. Run full approved workflow for a single role (audio + record + assemble + verify)',
    'npm run demo:record -- --role=approver',
    '',
    '# 3. Run full approved workflow across all 7 roles (reuses cached audio unless --force-audio is passed)',
    'npm run demo:record',
    '```',
    '',
    '> **Approval Gate:** `demo/scripts/run-demo.mjs` checks `demo/approvals.json` (`phase1Approved` and `phase2Approved`) and refuses to run unapproved roles or non-staging environments.',
    '> **Audio Cache:** `demo/scripts/generate-audio.mjs` hashes each scene’s approved Malayalam narration text and reuses existing `.mp3` clips unless `--force-audio` or text/voice changes occur.',
    '',
    '---',
    '',
    '## Scene Breakdown & Feature Coverage Per Role',
    '',
  ];

  for (const r of rows) {
    lines.push(`### ${r.roleName} (\`${r.roleSlug}\`)`);
    lines.push('');
    lines.push(`- **Feature Inventory:** [demo/roles/${r.roleSlug}/features.md](roles/${r.roleSlug}/features.md)`);
    lines.push(`- **Storyboard Script:** [demo/roles/${r.roleSlug}/script.md](roles/${r.roleSlug}/script.md)`);
    lines.push(`- **Recording Spec:** [demo/roles/${r.roleSlug}/record.spec.ts](roles/${r.roleSlug}/record.spec.ts)`);
    if (r.ver) {
      lines.push(
        `- **Outputs:** \`demo/roles/${r.roleSlug}/output/${r.roleSlug}-demo.mp4\`, \`${r.roleSlug}-demo.srt\`, \`${r.roleSlug}-demo-subtitled.mp4\` (${r.ver.subtitledVideo.resolution}, ${r.ver.subtitledVideo.videoCodec}/${r.ver.subtitledVideo.audioCodec}, ${r.ver.reviewFrameCount} review frames)`,
      );
    }
    lines.push('- **Scenes:**');
    for (const s of r.script.scenes) {
      lines.push(`  - \`${s.sceneId}\`: ${s.title} — ${s.feature}`);
    }
    lines.push('');
  }

  const completed = rows.filter((r) => r.ver?.status === 'PASSED');
  const pending = rows.filter((r) => r.ver?.status !== 'PASSED');

  lines.push('---');
  lines.push('');
  lines.push('## Build Status & Voice Configuration');
  lines.push('');
  if (pending.length === 0) {
    lines.push(
      `- **Status (${completed.length}/${rows.length} Complete):** All ${rows.length} role demo videos are generated, assembled, and verified (\`PASSED\`) using ElevenLabs (\`eleven_v4\`, \`language_code: "ml"\`, consistent voice \`JBFqnCBsd6RMkjVDRZzb\`).`,
    );
    lines.push(
      '- **Optional Voice Upgrade:** To re-synthesize all 7 roles in a native Malayalam voice (such as \`JIvJh3EXj64IfmuvX7gI\` Pranav or \`896Jb7AxcYyesi7deFZe\` Amara) on a paid ElevenLabs tier, update \`ELEVENLABS_VOICE_ID\` in \`.env\` and run \`npm run demo:record -- --force-audio\`.',
    );
  } else {
    lines.push(
      `- **Completed (${completed.length}/${rows.length}):** ${completed.map((r) => `\`${r.roleSlug}\``).join(', ') || 'None'}`,
    );
    lines.push(
      `- **Pending (${pending.length}/${rows.length}):** ${pending.map((r) => `\`${r.roleSlug}\``).join(', ')} — ready to execute via \`npm run demo:record -- --role=<slug>\`.`,
    );
  }
  lines.push('');

  writeFileSync(path.resolve('demo/README.md'), lines.join('\n'), 'utf8');
  console.log('Updated demo/README.md');
}

function main() {
  const { roles, skipAudio, forceAudio, skipRecord } = parseArgs(process.argv.slice(2));
  loadEnv();

  for (const roleSlug of roles) {
    assertApproved(roleSlug);
    console.log(`\n========== Running demo pipeline for role: ${roleSlug} ==========`);

    if (!skipAudio) {
      const audioArgs = [`--role=${roleSlug}`];
      if (forceAudio) audioArgs.push('--force');
      runNode('demo/scripts/generate-audio.mjs', audioArgs);
    }

    if (!skipRecord) {
      runPlaywright(`demo/roles/${roleSlug}/record.spec.ts`);
    }

    runNode('demo/scripts/assemble-video.mjs', [`--role=${roleSlug}`]);
    runNode('demo/scripts/verify-video.mjs', [`--role=${roleSlug}`]);
  }

  buildReadmeReport();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve('demo/scripts/run-demo.mjs');
if (isMain) {
  try {
    main();
  } catch (err) {
    console.error('Demo pipeline failed:', err.message);
    process.exit(1);
  }
}
