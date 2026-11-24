import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface StoredKeyEnvelope {
  scheme: 'dpapi' | 'raw';
  data: string;
}

const KEY_FILE = 'offline.key';
const ENVELOPE_VERSION = 0x01;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function shouldUseOsKeyring(safeStorage?: SafeStorageLike): safeStorage is SafeStorageLike {
  // On Windows, DPAPI operates silently without modal prompts. On macOS dev/test profiles,
  // unsigned binaries or isolated LEDGERWORKS_USER_DATA directories can trigger blocking
  // Keychain modals, so we fall back to a 0600-restricted key file in userDataDir.
  return (
    process.platform === 'win32' &&
    !process.env.LEDGERWORKS_USER_DATA &&
    Boolean(safeStorage?.isEncryptionAvailable())
  );
}

/**
 * Loads or generates the installation's 256-bit AES-GCM master key, persisted separately from
 * `offline.db` with 0600 permissions (and wrapped with OS DPAPI when available on Windows).
 */
export function loadOrCreateMasterKey(userDataDir: string, safeStorage?: SafeStorageLike): Buffer {
  mkdirSync(userDataDir, { recursive: true });
  const keyPath = path.join(userDataDir, KEY_FILE);

  if (existsSync(keyPath)) {
    try {
      const parsed = JSON.parse(readFileSync(keyPath, 'utf8')) as Partial<StoredKeyEnvelope>;
      if (parsed.scheme === 'dpapi' && typeof parsed.data === 'string' && safeStorage) {
        const hex = safeStorage.decryptString(Buffer.from(parsed.data, 'base64'));
        const key = Buffer.from(hex, 'hex');
        if (key.byteLength === 32) return key;
      }
      if (parsed.scheme === 'raw' && typeof parsed.data === 'string') {
        const key = Buffer.from(parsed.data, 'base64');
        if (key.byteLength === 32) return key;
      }
    } catch {
      // Fall through to mint a fresh key if the envelope was corrupted.
    }
  }

  const key = randomBytes(32);
  const envelope: StoredKeyEnvelope = shouldUseOsKeyring(safeStorage)
    ? {
        scheme: 'dpapi',
        data: safeStorage.encryptString(key.toString('hex')).toString('base64'),
      }
    : {
        scheme: 'raw',
        data: key.toString('base64'),
      };

  writeFileSync(keyPath, JSON.stringify(envelope), { mode: 0o600 });
  try {
    chmodSync(keyPath, 0o600);
  } catch {
    // Ignore on filesystems that do not support POSIX mode bits.
  }
  return key;
}

/** Destroys the existing master key and mints a fresh 256-bit AES-GCM key on remote wipe. */
export function rotateMasterKey(userDataDir: string, safeStorage?: SafeStorageLike): Buffer {
  rmSync(path.join(userDataDir, KEY_FILE), { force: true });
  return loadOrCreateMasterKey(userDataDir, safeStorage);
}

/** Domain-separated HMAC-SHA256 hex digest so SQLite primary/index keys reveal no plaintext IDs. */
export function hmacIndex(key: Buffer, namespace: string, value: string): string {
  return createHmac('sha256', key).update(`${namespace}:${value}`).digest('hex');
}

/** Authenticated AES-256-GCM encryption bound to `aad` (`[v1 | 12B IV | 16B tag | ciphertext]`). */
export function encryptJson(key: Buffer, aad: string, value: unknown): Uint8Array {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const out = Buffer.allocUnsafe(1 + IV_BYTES + TAG_BYTES + ciphertext.byteLength);
  out[0] = ENVELOPE_VERSION;
  iv.copy(out, 1);
  tag.copy(out, 1 + IV_BYTES);
  ciphertext.copy(out, 1 + IV_BYTES + TAG_BYTES);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

export function decryptJson<T>(key: Buffer, aad: string, blob: Uint8Array): T {
  const buf = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  if (buf.byteLength < 1 + IV_BYTES + TAG_BYTES || buf[0] !== ENVELOPE_VERSION) {
    throw new Error('Encrypted offline record has an invalid envelope.');
  }
  const iv = buf.subarray(1, 1 + IV_BYTES);
  const tag = buf.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const ciphertext = buf.subarray(1 + IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8')) as T;
}
