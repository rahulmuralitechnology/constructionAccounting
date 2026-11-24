import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const deployDir = path.join(repoRoot, 'deploy');

export function loadDeployEnv() {
  const envPath = path.join(deployDir, '.env');
  const merged = { ...process.env };
  if (!existsSync(envPath)) return merged;
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (!(key in merged)) merged[key] = val;
  }
  return merged;
}

export function resolveComposeFiles(mode = process.env.LEDGERWORKS_COMPOSE_MODE) {
  const base = ['-f', path.join(deployDir, 'docker-compose.yml')];
  const devFile = path.join(deployDir, 'docker-compose.dev.yml');
  if (mode === 'prod') return base;
  if (mode === 'dev') return [...base, '-f', devFile];
  if (existsSync(devFile)) {
    try {
      const running = execFileSync(
        'docker',
        ['compose', ...base, '-f', devFile, 'ps', '--services', '--filter', 'status=running'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      );
      if (running.split(/\r?\n/).some((name) => name.trim() === 'mail')) {
        return [...base, '-f', devFile];
      }
    } catch {
      // Fall back cleanly to base compose file.
    }
  }
  return base;
}

export function composeExec(composeFiles, service, commandArgs, options = {}) {
  const args = ['compose', ...composeFiles, 'exec', '-T'];
  if (options.user) args.push('-u', options.user);
  for (const [key, value] of Object.entries(options.env ?? {})) {
    args.push('-e', `${key}=${value}`);
  }
  args.push(service, ...commandArgs);
  try {
    return execFileSync('docker', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      input: options.input,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr).trim() : '';
    const stdout = err?.stdout ? String(err.stdout).trim() : '';
    const details = [stderr, stdout].filter(Boolean).join('\n');
    throw new Error(details ? `${err.message}\n${details}` : err.message, { cause: err });
  }
}

export function recordBackupRun(composeFiles, payload) {
  composeExec(
    composeFiles,
    'api',
    ['node', 'dist/cli.js', 'record-backup', '--json-stdin'],
    { input: JSON.stringify(payload) },
  );
}
