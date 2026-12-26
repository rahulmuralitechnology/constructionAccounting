import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decryptAes256Gcm,
  readChunkedEncryptedFiles,
  unpackEncryptedBufferToEntries,
} from './git-backup-lib.mjs';

function parseCliArgs(argv) {
  const positionals = [];
  let key = null;
  let unpack = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--key') {
      key = argv[i + 1] ?? '';
      i += 1;
    } else if (arg.startsWith('--key=')) {
      key = arg.slice('--key='.length);
    } else if (arg === '--unpack') {
      unpack = true;
    } else {
      positionals.push(arg);
    }
  }
  return { inputPath: positionals[0], outputPath: positionals[1], key, unpack };
}

function loadKeyFromEnvFile(envPath) {
  if (!envPath || !existsSync(envPath)) return null;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*BACKUP_ENCRYPTION_KEY=(.*)$/);
    if (match) return match[1].trim();
  }
  return null;
}

function resolveChunkPaths(inputPath) {
  if (existsSync(inputPath) && !/\.part\d{3}$/.test(inputPath)) {
    return [inputPath];
  }
  const basePath = inputPath.replace(/\.part\d{3}$/, '');
  const dir = path.dirname(path.resolve(basePath));
  const baseName = path.basename(basePath);
  const parts = readdirSync(dir)
    .filter((f) => f.startsWith(`${baseName}.part`) && /\.part\d{3}$/.test(f))
    .sort()
    .map((f) => path.join(dir, f));
  if (parts.length > 0) return parts;
  return [inputPath];
}

const { inputPath, outputPath, key: keyArg, unpack } = parseCliArgs(process.argv.slice(2));
if (!inputPath || !outputPath) {
  console.error(
    'Usage:\n  node deploy/windows/decrypt-backup.mjs <input.enc> <output> [--key <key>]\n  node deploy/windows/decrypt-backup.mjs --unpack <input.lwpack.enc> <outputDir> [--key <key>]',
  );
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

if (unpack) {
  const chunkPaths = resolveChunkPaths(inputPath);
  const encrypted = readChunkedEncryptedFiles(chunkPaths);
  const { entries } = unpackEncryptedBufferToEntries(encrypted, key);
  const resolvedOut = path.resolve(outputPath);
  mkdirSync(resolvedOut, { recursive: true });
  for (const entry of entries) {
    const dest = path.resolve(resolvedOut, entry.key.replace(/^[/\\]+/, ''));
    if (!dest.startsWith(resolvedOut + path.sep) && dest !== resolvedOut) {
      throw new Error(`Unsafe entry path rejected during unpack: ${entry.key}`);
    }
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, entry.data);
  }
  console.log(
    `Unpacked ${entries.length} entries from ${chunkPaths.length} file(s) (${encrypted.length} bytes) -> ${resolvedOut}`,
  );
} else {
  const encrypted = readFileSync(inputPath);
  const decrypted = decryptAes256Gcm(encrypted, key);
  mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  writeFileSync(outputPath, decrypted);
  console.log(`Decrypted ${encrypted.length} bytes -> ${outputPath} (${decrypted.length} bytes)`);
}
