import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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
  it('prefers the office network when it answers', async () => {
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
