import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface DeviceIdentity {
  id: string;
  /** Secret proving this installation owns the ID; the server stores only its hash. */
  token: string;
  name: string;
  platform: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads this installation's identity from the user-data folder, creating it on first launch. */
export function loadDeviceIdentity(userDataDir: string): DeviceIdentity {
  const file = path.join(userDataDir, 'device.json');
  const base = { name: os.hostname(), platform: `${process.platform}-${process.arch}` };
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8')) as Partial<DeviceIdentity>;
    if (typeof stored.id === 'string' && UUID.test(stored.id) && typeof stored.token === 'string') {
      return { ...base, id: stored.id, token: stored.token };
    }
  } catch {
    // First launch, or an unreadable file: create a new identity below.
  }
  const identity = { id: randomUUID(), token: randomBytes(32).toString('base64url') };
  mkdirSync(userDataDir, { recursive: true });
  writeFileSync(file, JSON.stringify(identity), { mode: 0o600 });
  return { ...base, ...identity };
}

/** Replaces `device.json` with a fresh installation identity after a remote wipe. */
export function rotateDeviceIdentity(userDataDir: string): DeviceIdentity {
  const file = path.join(userDataDir, 'device.json');
  const base = { name: os.hostname(), platform: `${process.platform}-${process.arch}` };
  const identity = { id: randomUUID(), token: randomBytes(32).toString('base64url') };
  mkdirSync(userDataDir, { recursive: true });
  writeFileSync(file, JSON.stringify(identity), { mode: 0o600 });
  return { ...base, ...identity };
}
