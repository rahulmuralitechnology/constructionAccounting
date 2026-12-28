import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'reports');
const outPath = path.join(outDir, 'npm-audit.json');
mkdirSync(outDir, { recursive: true });

const result = spawnSync('pnpm', ['audit', '--json'], {
  cwd: rootDir,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  shell: process.platform === 'win32',
});

const raw = (result.stdout ?? '').trim();
if (!raw) {
  console.error('pnpm audit produced no JSON output.');
  if (result.stderr) console.error(result.stderr);
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(raw);
} catch (err) {
  console.error('Failed to parse pnpm audit JSON output:', err.message);
  if (result.stderr) console.error(result.stderr);
  process.exit(1);
}

const vulns = parsed?.metadata?.vulnerabilities;
if (!vulns || typeof vulns !== 'object') {
  console.error('pnpm audit JSON is missing metadata.vulnerabilities.');
  process.exit(1);
}

writeFileSync(outPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');

const info = Number(vulns.info ?? 0);
const low = Number(vulns.low ?? 0);
const moderate = Number(vulns.moderate ?? 0);
const high = Number(vulns.high ?? 0);
const critical = Number(vulns.critical ?? 0);
console.log(
  `pnpm audit summary: critical=${critical}, high=${high}, moderate=${moderate}, low=${low}, info=${info} -> reports/npm-audit.json`,
);

if (high > 0 || critical > 0) {
  process.exit(1);
}
