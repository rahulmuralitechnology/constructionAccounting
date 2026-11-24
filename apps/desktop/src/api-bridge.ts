import { ipcMain } from 'electron';
import http from 'node:http';
import https from 'node:https';
import {
  CLIENT_HEADER,
  DEVICE_ID_HEADER,
  DEVICE_NAME_HEADER,
  DEVICE_PLATFORM_HEADER,
  DEVICE_TOKEN_HEADER,
  SESSION_COOKIE,
  type BridgeRequest,
  type BridgeResponse,
  type HttpMethod,
  type ServerAddresses,
} from '@ledgerworks/core';
import type { DeviceIdentity } from './device-identity';
import type { ServerConnectionManager } from './server-connection';

const METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const REQUEST_TIMEOUT_MS = 15_000;

export interface ApiBridgeOptions {
  server: ServerConnectionManager;
  /** Certificate authority that signed the server's certificate (e.g. Caddy's local CA). */
  ca?: Buffer;
  isTrustedSender: (frameUrl: string) => boolean;
  device: DeviceIdentity;
}

/**
 * Handles API requests from the renderer. The session cookie lives only in this process,
 * so page scripts can never read the session token.
 */
export function registerApiBridge({ server, ca, isTrustedSender, device }: ApiBridgeOptions) {
  let sessionCookie: string | undefined;

  function rememberSessionCookie(setCookie: string[] | undefined) {
    for (const header of setCookie ?? []) {
      const [pair = '', ...attributes] = header.split(';').map((part) => part.trim());
      const separator = pair.indexOf('=');
      if (pair.slice(0, separator) !== SESSION_COOKIE) continue;

      const value = pair.slice(separator + 1);
      const expiresAttribute = attributes.find((part) => /^expires=/i.test(part));
      const expired =
        attributes.some((part) => /^max-age=0$/i.test(part)) ||
        (expiresAttribute !== undefined &&
          new Date(expiresAttribute.slice('expires='.length)).getTime() <= Date.now());
      sessionCookie = value && !expired ? pair : undefined;
    }
  }

  async function send(request: BridgeRequest): Promise<BridgeResponse> {
    const connection = await server.current();
    if (connection.state !== 'connected') throw new Error('The LedgerWorks server is unreachable.');
    try {
      return await sendTo(connection.url, request);
    } catch (error) {
      // The network may have changed (e.g. leaving the office), so look for the server again next time.
      void server.reconnect();
      throw error;
    }
  }

  function sendTo(serverUrl: string, request: BridgeRequest): Promise<BridgeResponse> {
    const url = new URL(`api${request.path}`, `${serverUrl}/`);
    const payload = request.body === undefined ? undefined : JSON.stringify(request.body);
    const transport = url.protocol === 'https:' ? https : http;

    return new Promise((resolve, reject) => {
      const outgoing = transport.request(
        url,
        {
          method: request.method,
          ca,
          timeout: REQUEST_TIMEOUT_MS,
          headers: {
            accept: 'application/json',
            [CLIENT_HEADER]: 'desktop',
            [DEVICE_ID_HEADER]: device.id,
            [DEVICE_TOKEN_HEADER]: device.token,
            [DEVICE_NAME_HEADER]: encodeURIComponent(device.name),
            [DEVICE_PLATFORM_HEADER]: device.platform,
            ...(payload && {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            }),
            ...(sessionCookie && { cookie: sessionCookie }),
          },
        },
        (incoming) => {
          rememberSessionCookie(incoming.headers['set-cookie']);
          const chunks: Buffer[] = [];
          incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
          incoming.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let body: unknown;
            try {
              body = text ? JSON.parse(text) : null;
            } catch {
              body = null;
            }
            resolve({ status: incoming.statusCode ?? 0, body });
          });
        },
      );
      outgoing.on('timeout', () => outgoing.destroy(new Error('Request timed out')));
      outgoing.on('error', reject);
      if (payload) outgoing.write(payload);
      outgoing.end();
    });
  }

  function handle<T>(channel: string, listener: (argument: unknown) => Promise<T> | T) {
    ipcMain.handle(channel, (event, argument: unknown) => {
      if (!isTrustedSender(event.senderFrame?.url ?? '')) {
        throw new Error('Requests are only accepted from the LedgerWorks window.');
      }
      return listener(argument);
    });
  }

  handle('api:request', (request) => send(parseRequest(request)));
  handle('server:connection', () => server.current());
  handle('server:reconnect', () => server.reconnect());
  handle('server:addresses', () => server.addresses());
  handle('server:save-addresses', (value) => {
    const addresses = value as Partial<ServerAddresses> | null;
    return server.save({
      lan: String(addresses?.lan ?? ''),
      tailscale: String(addresses?.tailscale ?? ''),
    });
  });
}

function parseRequest(value: unknown): BridgeRequest {
  const request = value as Partial<BridgeRequest> | null;
  if (
    !request ||
    typeof request.path !== 'string' ||
    !request.path.startsWith('/') ||
    request.path.startsWith('//') ||
    request.path.includes('..') ||
    !METHODS.has(request.method as HttpMethod)
  ) {
    throw new Error('Invalid API request.');
  }
  return { method: request.method as HttpMethod, path: request.path, body: request.body };
}
