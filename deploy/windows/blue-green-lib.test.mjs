import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  CADDY_ADMIN_ADDR,
  CONTROL_PORT,
  LOCK_PORT,
  SLOT_PORTS,
  assertValidSlot,
  defaultSlotState,
  normalizeCaddyPath,
  otherSlot,
  portForSlot,
  readSlotState,
  renderCaddyfile,
  writeSlotStateAtomic,
} from './blue-green-lib.mjs';

test('slot helpers validate and map ports symmetrically', () => {
  assert.equal(LOCK_PORT, 48080);
  assert.equal(CONTROL_PORT, 48081);
  assert.equal(CADDY_ADMIN_ADDR, '127.0.0.1:2019');
  assert.deepEqual(SLOT_PORTS, { blue: 3001, green: 3002 });

  assert.equal(assertValidSlot('blue'), 'blue');
  assert.equal(assertValidSlot('green'), 'green');
  assert.throws(() => assertValidSlot('red'), /Invalid deployment slot/);
  assert.throws(() => assertValidSlot(undefined), /Invalid deployment slot/);

  assert.equal(otherSlot('blue'), 'green');
  assert.equal(otherSlot('green'), 'blue');
  assert.throws(() => otherSlot('yellow'), /Invalid deployment slot/);

  assert.equal(portForSlot('blue'), 3001);
  assert.equal(portForSlot('green'), 3002);
  assert.throws(() => portForSlot('staging'), /Invalid deployment slot/);
});

test('normalizeCaddyPath converts Windows backslashes and trims trailing slashes', () => {
  assert.equal(
    normalizeCaddyPath('C:\\Users\\User\\AppData\\Local\\LedgerWorks\\server\\'),
    'C:/Users/User/AppData/Local/LedgerWorks/server',
  );
  assert.equal(normalizeCaddyPath('/srv/ledgerworks///'), '/srv/ledgerworks');
  assert.throws(() => normalizeCaddyPath(''), /non-empty/);
});

test('renderCaddyfile outputs valid Caddyfile for blue and green slots', () => {
  const blueCfg = renderCaddyfile({
    rootDir: 'C:\\Users\\User\\AppData\\Local\\LedgerWorks\\server\\',
    activeSlot: 'blue',
  });
  assert.match(blueCfg, /admin 127\.0\.0\.1:2019/);
  assert.match(blueCfg, /X-LedgerWorks-Web-Slot "blue"/);
  assert.match(blueCfg, /reverse_proxy 127\.0\.0\.1:3001/);
  assert.match(
    blueCfg,
    /root \* "C:\/Users\/User\/AppData\/Local\/LedgerWorks\/server\/slots\/blue\/web"/,
  );
  assert.match(blueCfg, /handle \/assets\/\*/);
  assert.match(blueCfg, /Cache-Control "public, max-age=31536000, immutable"/);
  assert.match(blueCfg, /Cache-Control "no-cache, no-store, must-revalidate"/);
  assert.match(blueCfg, /Pragma "no-cache"/);
  assert.doesNotMatch(blueCfg, /\\/);

  const greenCfg = renderCaddyfile({
    rootDir: 'C:\\Users\\User\\AppData\\Local\\LedgerWorks\\server',
    activeSlot: 'green',
  });
  assert.match(greenCfg, /X-LedgerWorks-Web-Slot "green"/);
  assert.match(greenCfg, /reverse_proxy 127\.0\.0\.1:3002/);
  assert.match(
    greenCfg,
    /root \* "C:\/Users\/User\/AppData\/Local\/LedgerWorks\/server\/slots\/green\/web"/,
  );
  assert.match(greenCfg, /handle \/assets\/\*/);
  assert.match(greenCfg, /Cache-Control "public, max-age=31536000, immutable"/);
  assert.match(greenCfg, /Cache-Control "no-cache, no-store, must-revalidate"/);
  assert.match(greenCfg, /Pragma "no-cache"/);
});

test('readSlotState and writeSlotStateAtomic persist and validate slot state', () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lw-bg-'));
  try {
    const statePath = path.join(tmpDir, 'nested', 'active-slot.json');
    assert.deepEqual(readSlotState(statePath), defaultSlotState());

    const written = writeSlotStateAtomic(statePath, {
      active: 'green',
      previous: 'blue',
      updatedAt: '2026-12-15T07:30:00.000Z',
      releases: { green: { gitSha: 'abc123', appVersion: '1.2.3' } },
    });
    assert.equal(written.active, 'green');
    assert.equal(written.previous, 'blue');

    const reloaded = readSlotState(statePath);
    assert.deepEqual(reloaded, written);

    const raw = readFileSync(statePath, 'utf8');
    assert.match(raw, /"active": "green"/);

    // Strip UTF-8 BOM if written by Windows PowerShell 5.1
    const bomPath = path.join(tmpDir, 'bom-slot.json');
    writeFileSync(bomPath, `\uFEFF${raw}`, 'utf8');
    assert.deepEqual(readSlotState(bomPath), written);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
