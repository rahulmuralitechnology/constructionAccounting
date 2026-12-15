import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const SLOT_PORTS = Object.freeze({
  blue: 3001,
  green: 3002,
});

export const VALID_SLOTS = Object.freeze(['blue', 'green']);
export const LOCK_PORT = 48080;
export const CONTROL_PORT = 48081;
export const CADDY_ADMIN_ADDR = '127.0.0.1:2019';

/**
 * Validates that a slot name is either `'blue'` or `'green'`.
 */
export function assertValidSlot(slot) {
  if (slot !== 'blue' && slot !== 'green') {
    throw new Error(`Invalid deployment slot "${String(slot)}". Expected "blue" or "green".`);
  }
  return slot;
}

/**
 * Returns the opposite slot (`'blue'` <-> `'green'`).
 */
export function otherSlot(slot) {
  assertValidSlot(slot);
  return slot === 'blue' ? 'green' : 'blue';
}

/**
 * Returns the loopback HTTP port assigned to the given slot.
 */
export function portForSlot(slot) {
  assertValidSlot(slot);
  return SLOT_PORTS[slot];
}

/**
 * Converts a filesystem path into a Caddy-safe forward-slash path with no trailing slash.
 */
export function normalizeCaddyPath(fsPath) {
  if (typeof fsPath !== 'string' || fsPath.trim().length === 0) {
    throw new Error('rootDir must be a non-empty path string');
  }
  const forward = fsPath.replace(/\\/g, '/').replace(/\/+$/, '');
  return forward || '/';
}

/**
 * Renders the live Windows Caddyfile pointing `/api/*`, `/updates/*`, and static web assets
 * at the active blue/green slot, with loopback-only Caddy admin enabled for zero-downtime reload.
 */
export function renderCaddyfile({ rootDir, activeSlot }) {
  const slot = assertValidSlot(activeSlot);
  const port = portForSlot(slot);
  const webRoot = `${normalizeCaddyPath(rootDir)}/slots/${slot}/web`;

  return [
    '{',
    `\tadmin ${CADDY_ADMIN_ADDR}`,
    '\tservers {',
    '\t\ttrusted_proxies static private_ranges',
    '\t}',
    '}',
    '',
    ':8080 {',
    '\tencode zstd gzip',
    '',
    '\theader {',
    '\t\tX-Content-Type-Options "nosniff"',
    '\t\tX-Frame-Options "DENY"',
    '\t\tReferrer-Policy "strict-origin-when-cross-origin"',
    `\t\tX-LedgerWorks-Web-Slot "${slot}"`,
    '\t}',
    '',
    '\thandle_path /api/* {',
    `\t\treverse_proxy 127.0.0.1:${port} {`,
    '\t\t\theader_up -X-LedgerWorks-Tunnel',
    '\t\t\theader_up -X-LedgerWorks-Auditor-Host',
    '\t\t}',
    '\t}',
    '',
    '\thandle /updates/* {',
    `\t\treverse_proxy 127.0.0.1:${port}`,
    '\t}',
    '',
    '\thandle /assets/* {',
    `\t\troot * "${webRoot}"`,
    '\t\t@existing_asset file',
    '\t\theader @existing_asset Cache-Control "public, max-age=31536000, immutable"',
    '\t\tfile_server',
    '\t}',
    '',
    '\thandle {',
    `\t\troot * "${webRoot}"`,
    '\t\theader {',
    '\t\t\tCache-Control "no-cache, no-store, must-revalidate"',
    '\t\t\tPragma "no-cache"',
    '\t\t\tExpires "0"',
    '\t\t}',
    '\t\ttry_files {path} /index.html',
    '\t\tfile_server',
    '\t}',
    '}',
    '',
  ].join('\n');
}

/**
 * Returns the initial slot state metadata structure.
 */
export function defaultSlotState() {
  return {
    active: 'blue',
    previous: null,
    ports: { ...SLOT_PORTS },
    updatedAt: null,
    releases: {},
  };
}

/**
 * Reads and validates `active-slot.json`, returning `defaultSlotState()` when missing.
 */
export function readSlotState(statePath) {
  if (!existsSync(statePath)) {
    return defaultSlotState();
  }
  const raw = readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  const active = assertValidSlot(parsed?.active);
  const previous =
    parsed?.previous === 'blue' || parsed?.previous === 'green' ? parsed.previous : null;
  return {
    active,
    previous,
    ports: { ...SLOT_PORTS },
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null,
    releases:
      parsed?.releases && typeof parsed.releases === 'object' && !Array.isArray(parsed.releases)
        ? parsed.releases
        : {},
  };
}

/**
 * Writes `active-slot.json` atomically via a temp file + rename.
 */
export function writeSlotStateAtomic(statePath, state) {
  const active = assertValidSlot(state?.active);
  const previous =
    state?.previous === 'blue' || state?.previous === 'green' ? state.previous : null;
  const payload = {
    active,
    previous,
    ports: { ...SLOT_PORTS },
    updatedAt: typeof state?.updatedAt === 'string' ? state.updatedAt : new Date().toISOString(),
    releases:
      state?.releases && typeof state.releases === 'object' && !Array.isArray(state.releases)
        ? state.releases
        : {},
  };
  mkdirSync(path.dirname(statePath), { recursive: true });
  const tmpPath = `${statePath}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, statePath);
  return payload;
}
