import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const deployDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(deployDir, '.env');

const secret = () => randomBytes(24).toString('hex');
const template = readFileSync(path.join(deployDir, '.env.example'), 'utf8');

if (!existsSync(envPath)) {
  writeFileSync(
    envPath,
    template.replaceAll('=change-me', () => `=${secret()}`),
    { mode: 0o600 },
  );
  console.log(`Created ${envPath} with generated secrets. Keep this file safe and backed up.`);
  process.exit(0);
}

// Existing installations: add secrets introduced by newer versions, never touching current values.
const keysIn = (text) =>
  new Set(text.split('\n').flatMap((line) => line.match(/^([A-Z0-9_]+)=/)?.[1] ?? []));
const existing = keysIn(readFileSync(envPath, 'utf8'));
const missing = template
  .split('\n')
  .filter((line) => line.endsWith('=change-me'))
  .map((line) => line.split('=')[0])
  .filter((key) => !existing.has(key));

if (missing.length > 0) {
  appendFileSync(envPath, `\n${missing.map((key) => `${key}=${secret()}`).join('\n')}\n`);
  console.log(`Added ${missing.join(', ')} to ${envPath}. Keep this file safe and backed up.`);
}
