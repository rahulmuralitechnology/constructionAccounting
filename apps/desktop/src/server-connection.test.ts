import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createServerConnection,
  detectServer,
  loadServerAddresses,
  type ServerProbe,
} from './server-connection';

const LAN = 'https://ledger.office:8443';
const TAILSCALE = 'https://ledger.tail1234.ts.net';

const reachable =
  (...urls: string[]): ServerProbe =>
  async (url) =>
    urls.includes(url);

const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'lw-server-'));

describe('detectServer', () => {
  it('[FR-012] [evidence:unit_test] prefers the office network when it answers', async () => {
    expect(
      await detectServer({ lan: LAN, tailscale: TAILSCALE }, reachable(LAN, TAILSCALE)),
    ).toEqual({ state: 'connected', url: LAN, network: 'lan' });
  });

  it('falls back to Tailscale when the office network is unreachable', async () => {
    expect(await detectServer({ lan: LAN, tailscale: TAILSCALE }, reachable(TAILSCALE))).toEqual({
      state: 'connected',
      url: TAILSCALE,
      network: 'tailscale',
    });
  });

  it('reports every address it tried when none answers', async () => {
    expect(await detectServer({ lan: LAN, tailscale: '' }, reachable())).toEqual({
      state: 'unreachable',
      tried: [LAN],
    });
  });
});

describe('server addresses', () => {
  it('uses installer defaults until addresses are saved, then remembers them', async () => {
    const dir = tempDir();
    const env = { LEDGERWORKS_SERVER_URL: LAN };
    expect(loadServerAddresses(dir, env)).toEqual({ lan: LAN, tailscale: '' });

    const connection = createServerConnection({
      userDataDir: dir,
      env,
      probe: reachable(TAILSCALE),
    });
    expect(await connection.current()).toMatchObject({ state: 'unreachable' });
    expect(await connection.save({ lan: LAN, tailscale: `${TAILSCALE}/` })).toMatchObject({
      network: 'tailscale',
    });
    expect(loadServerAddresses(dir, env)).toEqual({ lan: LAN, tailscale: TAILSCALE });
  });

  it('ignores a damaged settings file', () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, 'server.json'), '{not json');
    expect(loadServerAddresses(dir, { LEDGERWORKS_SERVER_TAILSCALE: TAILSCALE })).toEqual({
      lan: '',
      tailscale: TAILSCALE,
    });
  });
});

describe('live LAN -> Tailscale failover', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('switches from office LAN to Tailscale when LAN stops responding and prefers LAN again on recovery', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-failover-'));
    dirs.push(dir);

    let lanUp = true;
    let tailscaleUp = true;
    const manager = createServerConnection({
      userDataDir: dir,
      env: {
        LEDGERWORKS_SERVER_LAN: LAN,
        LEDGERWORKS_SERVER_TAILSCALE: TAILSCALE,
      },
      probe: async (url) => (url === LAN ? lanUp : url === TAILSCALE ? tailscaleUp : false),
    });

    expect(await manager.current()).toEqual({ state: 'connected', url: LAN, network: 'lan' });

    // Simulate leaving the office Wi-Fi / LAN dropping mid-session while Tailscale stays reachable.
    lanUp = false;
    expect(await manager.reconnect()).toEqual({
      state: 'connected',
      url: TAILSCALE,
      network: 'tailscale',
    });
    expect(await manager.current()).toEqual({
      state: 'connected',
      url: TAILSCALE,
      network: 'tailscale',
    });

    // If both drop, reports unreachable with both addresses tried.
    tailscaleUp = false;
    expect(await manager.reconnect()).toEqual({
      state: 'unreachable',
      tried: [LAN, TAILSCALE],
    });

    // Once back in the office, prefers LAN again cleanly.
    lanUp = true;
    tailscaleUp = true;
    expect(await manager.reconnect()).toEqual({ state: 'connected', url: LAN, network: 'lan' });
  });

  it('coalesces concurrent reconnect calls using a single probe sequence', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-coalesce-'));
    dirs.push(dir);

    let probeCalls = 0;
    const manager = createServerConnection({
      userDataDir: dir,
      env: { LEDGERWORKS_SERVER_LAN: LAN, LEDGERWORKS_SERVER_TAILSCALE: TAILSCALE },
      probe: vi.fn(async (url: string) => {
        probeCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return url === TAILSCALE;
      }),
    });

    const results = await Promise.all([
      manager.reconnect(),
      manager.reconnect(),
      manager.reconnect(),
    ]);
    expect(results.every((r) => r.state === 'connected' && r.network === 'tailscale')).toBe(true);
    // One probe for LAN (false) + one probe for Tailscale (true) across all three callers.
    expect(probeCalls).toBe(2);
  });
});
