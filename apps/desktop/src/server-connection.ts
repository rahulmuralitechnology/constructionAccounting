import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {
  normalizeServerAddresses,
  SERVER_NETWORKS,
  type ServerAddresses,
  type ServerConnection,
} from '@ledgerworks/core';

const PROBE_TIMEOUT_MS = 3_000;
const FILE_NAME = 'server.json';

/** Resolves true when a LedgerWorks server answers at `url`. */
export type ServerProbe = (url: string) => Promise<boolean>;

/**
 * Addresses saved in this installation win over the ones provided by the installer
 * (`LEDGERWORKS_SERVER_LAN` / `LEDGERWORKS_SERVER_URL` and `LEDGERWORKS_SERVER_TAILSCALE`).
 */
export function loadServerAddresses(userDataDir: string, env: NodeJS.ProcessEnv): ServerAddresses {
  const file = path.join(userDataDir, FILE_NAME);
  if (existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<ServerAddresses>;
      const result = normalizeServerAddresses({
        lan: String(saved.lan ?? ''),
        tailscale: String(saved.tailscale ?? ''),
      });
      if (result.ok) return result.addresses;
    } catch {
      // A damaged file falls back to the installer defaults.
    }
  }
  return {
    lan: env.LEDGERWORKS_SERVER_LAN ?? env.LEDGERWORKS_SERVER_URL ?? '',
    tailscale: env.LEDGERWORKS_SERVER_TAILSCALE ?? '',
  };
}

export function saveServerAddresses(userDataDir: string, addresses: ServerAddresses) {
  writeFileSync(path.join(userDataDir, FILE_NAME), JSON.stringify(addresses, null, 2), {
    mode: 0o600,
  });
}

/** Tries the office network first, then Tailscale, and returns the first server that answers. */
export async function detectServer(
  addresses: ServerAddresses,
  probe: ServerProbe,
): Promise<ServerConnection> {
  const tried: string[] = [];
  for (const network of SERVER_NETWORKS) {
    const url = addresses[network];
    if (!url) continue;
    tried.push(url);
    if (await probe(url)) return { state: 'connected', url, network };
  }
  return { state: 'unreachable', tried };
}

/** Checks the server's health endpoint; a degraded (503) server still counts as reachable. */
export function httpProbe(ca: Buffer | undefined, timeoutMs = PROBE_TIMEOUT_MS): ServerProbe {
  return (url) =>
    new Promise((resolve) => {
      const target = new URL('api/health', `${url}/`);
      const transport = target.protocol === 'https:' ? https : http;
      const request = transport.get(
        target,
        {
          ca,
          timeout: timeoutMs,
          headers: {
            accept: 'application/json',
            'ngrok-skip-browser-warning': '1',
          },
        },
        (response) => {
          response.resume();
          const json = String(response.headers['content-type'] ?? '').includes('json');
          resolve(json && (response.statusCode === 200 || response.statusCode === 503));
        },
      );
      request.on('timeout', () => request.destroy());
      request.on('error', () => resolve(false));
    });
}

export interface ServerConnectionManager {
  current(): Promise<ServerConnection>;
  reconnect(): Promise<ServerConnection>;
  addresses(): ServerAddresses;
  save(addresses: ServerAddresses): Promise<ServerConnection>;
}

export function createServerConnection(options: {
  userDataDir: string;
  env: NodeJS.ProcessEnv;
  probe: ServerProbe;
}): ServerConnectionManager {
  let addresses = loadServerAddresses(options.userDataDir, options.env);
  let pending: Promise<ServerConnection> | undefined;
  let probeInFlight: Promise<ServerConnection> | undefined;

  function reconnect() {
    if (!probeInFlight) {
      probeInFlight = detectServer(addresses, options.probe).finally(() => {
        probeInFlight = undefined;
      });
      pending = probeInFlight;
    }
    return probeInFlight;
  }

  return {
    async current() {
      const connection = await (pending ?? reconnect());
      // Keep looking while unreachable, so the app recovers once the network is back.
      return connection.state === 'connected' ? connection : reconnect();
    },
    reconnect,
    addresses: () => addresses,
    async save(next) {
      const result = normalizeServerAddresses(next);
      if (!result.ok) throw new Error('Invalid server addresses.');
      addresses = result.addresses;
      saveServerAddresses(options.userDataDir, addresses);
      return reconnect();
    },
  };
}
