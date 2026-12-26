import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptAes256Gcm } from './git-backup-lib.mjs';

function parseCliArgs(argv) {
  const positionals = [];
  let key = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--key') {
      key = argv[i + 1] ?? '';
      i += 1;
    } else if (arg.startsWith('--key=')) {
      key = arg.slice('--key='.length);
    } else {
      positionals.push(arg);
    }
  }
  return { inputPath: positionals[0], outputPath: positionals[1], key };
}

function loadKeyFromEnvFile(envPath) {
  if (!envPath || !existsSync(envPath)) return null;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*BACKUP_ENCRYPTION_KEY=(.*)$/);
    if (match) return match[1].trim();
  }
  return null;
}

const { inputPath, outputPath, key: keyArg } = parseCliArgs(process.argv.slice(2));
if (!inputPath || !outputPath) {
  console.error('Usage: node deploy/windows/decrypt-backup.mjs <input.enc> <output> [--key <key>]');
  process.exit(1);
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const localAppDataServerEnv = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'LedgerWorks', 'server', '.env')
  : null;

const key =
  keyArg ||
  process.env.BACKUP_ENCRYPTION_KEY ||
  loadKeyFromEnvFile(path.join(scriptDir, '.env')) ||
  loadKeyFromEnvFile(localAppDataServerEnv);

if (!key) {
  console.error(
    'Missing BACKUP_ENCRYPTION_KEY. Pass --key <key>, set BACKUP_ENCRYPTION_KEY, or ensure %LOCALAPPDATA%\\LedgerWorks\\server\\.env exists.',
  );
  process.exit(1);
}

const encrypted = readFileSync(inputPath);
const decrypted = decryptAes256Gcm(encrypted, key);
mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
writeFileSync(outputPath, decrypted);
console.log(`Decrypted ${encrypted.length} bytes -> ${outputPath} (${decrypted.length} bytes)`);
