import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ALL_ROLES = [
  'owner',
  'company-admin',
  'accountant',
  'project-manager',
  'approver',
  'cashier',
  'auditor',
];

export function loadEnv(envPath = path.resolve('.env')) {
  if (!existsSync(envPath)) {
    throw new Error(`Missing .env file at ${envPath}`);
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
  if (env.DEMO_ENVIRONMENT !== 'staging') {
    throw new Error(`Refusing to run: DEMO_ENVIRONMENT must be "staging" (got "${env.DEMO_ENVIRONMENT}")`);
  }
  return env;
}

export function assertApproved(roleSlug) {
  const approvalsPath = path.resolve('demo/approvals.json');
  if (!existsSync(approvalsPath)) {
    throw new Error('Missing demo/approvals.json — Phase 1 and Phase 2 approvals are required.');
  }
  const approvals = JSON.parse(readFileSync(approvalsPath, 'utf8'));
  if (!approvals.phase1Approved || !approvals.phase2Approved) {
    throw new Error('Phase 1 and Phase 2 must both be approved in demo/approvals.json before recording.');
  }
  if (!Array.isArray(approvals.approvedRoles) || !approvals.approvedRoles.includes(roleSlug)) {
    throw new Error(`Role "${roleSlug}" is not in approvedRoles in demo/approvals.json.`);
  }
  return approvals;
}

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function parseScript(roleSlug) {
  const scriptPath = path.resolve(`demo/roles/${roleSlug}/script.md`);
  if (!existsSync(scriptPath)) {
    throw new Error(`Missing storyboard script: ${scriptPath}`);
  }
  const txt = readFileSync(scriptPath, 'utf8');

  const roleName = txt.match(/^- \*\*Role Name:\*\* (.+)$/m)?.[1]?.trim() ?? roleSlug;
  const videoTitle =
    txt.match(/^- \*\*Video Title:\*\* `([^`]+)`/m)?.[1]?.trim() ?? `LedgerWorks – ${roleName}`;

  const sceneHeaderRe = /^### (scene-\d+) — (.+)$/gm;
  const matches = [...txt.matchAll(sceneHeaderRe)];
  if (matches.length === 0) {
    throw new Error(`No scenes found in ${scriptPath}`);
  }

  const scenes = matches.map((m, idx) => {
    const start = m.index;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : txt.length;
    const block = txt.slice(start, end);

    const sceneId = m[1].trim();
    const title = m[2].trim();
    const feature =
      block.match(/^- \*\*Feature Being Demonstrated:\*\* (.+)$/m)?.[1]?.trim() ?? '';
    const startingRoute =
      block.match(/^- \*\*Starting Route:\*\* `([^`]+)`/m)?.[1]?.trim() ?? '';
    const targetDurationSec = Number(
      block.match(/^- \*\*Target On-Screen Duration:\*\* (\d+)s/m)?.[1] ?? 10,
    );

    const voMatch = block.match(
      /- \*\*Malayalam Voiceover:\*\*\n([\s\S]*?)\n- \*\*English Subtitle Translation:\*\*/,
    );
    const narrationText = (voMatch?.[1] ?? '')
      .split('\n')
      .map((line) => line.replace(/^\s*>\s*/, '').trim())
      .filter(Boolean)
      .join(' ');

    const subMatch = block.match(
      /- \*\*English Subtitle Translation:\*\*\n([\s\S]*?)\n- \*\*Transition Instructions:\*\*/,
    );
    const subtitleCues = (subMatch?.[1] ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^-\s*`\d+`:\s+/.test(line))
      .map((line) => line.replace(/^-\s*`\d+`:\s+/, '').trim());

    if (!narrationText) {
      throw new Error(`Missing Malayalam voiceover in ${roleSlug}/${sceneId}`);
    }
    if (subtitleCues.length === 0) {
      throw new Error(`Missing English subtitles in ${roleSlug}/${sceneId}`);
    }

    return {
      sceneId,
      title,
      feature,
      startingRoute,
      targetDurationSec,
      narrationText,
      subtitleCues,
      subtitleText: subtitleCues.join(' '),
    };
  });

  return {
    roleSlug,
    roleName,
    videoTitle,
    scenes,
  };
}
