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
  type DesktopAppBridge,
  type HttpMethod,
  type LoginResponse,
  type ServerAddresses,
  type ServerConnection,
  type SessionInfo,
} from '@ledgerworks/core';
import type {
  DeviceCheckResponse,
  DeviceInfo,
  DocumentContent,
  NotificationsResponse,
  StoredDocument,
  SyncAttachmentEntity,
} from '@ledgerworks/domain';
import type { DeviceIdentity } from './device-identity';
import { LocalOfflineApi } from './offline/local-api';
import type { OfflineStore } from './offline/store';
import { SyncManager } from './offline/sync';
import type { ServerConnectionManager } from './server-connection';

const METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const REQUEST_TIMEOUT_MS = 15_000;
const LONG_REQUEST_TIMEOUT_MS = 120_000;

export interface ApiBridgeOptions {
  server: ServerConnectionManager;
  /** Certificate authority that signed the server's certificate (e.g. Caddy's local CA). */
  ca?: Buffer;
  isTrustedSender: (frameUrl: string) => boolean;
  device: DeviceIdentity;
  rotateDevice?: () => DeviceIdentity;
  offlineStore: OfflineStore;
  now?: () => Date;
  updater?: DesktopAppBridge;
  onConnectionChanged?: (connection: ServerConnection) => void;
}

/**
 * Handles API requests from the renderer. The session cookie and Argon2id password hash live
 * only in this process, so page scripts can never read credentials or session tokens.
 */
export function registerApiBridge({
  server,
  ca,
  isTrustedSender,
  device,
  rotateDevice,
  offlineStore,
  now,
  updater,
  onConnectionChanged,
}: ApiBridgeOptions) {
  let currentDevice = device;
  let sessionCookie: string | undefined;
  let wipeInFlight: Promise<void> | null = null;
  let lastKnownConnected = false;
  let lastEmittedConnection: ServerConnection | null = null;

  function emitConnectionChange(connection: ServerConnection) {
    const changed =
      !lastEmittedConnection ||
      lastEmittedConnection.state !== connection.state ||
      (connection.state === 'connected' &&
        lastEmittedConnection.state === 'connected' &&
        (lastEmittedConnection.url !== connection.url ||
          lastEmittedConnection.network !== connection.network));
    if (changed) {
      lastEmittedConnection = connection;
      onConnectionChanged?.(connection);
    }
  }

  const syncManager = new SyncManager({
    store: offlineStore,
    fetchFromServer: async (request) => {
      const connection = await server.current();
      if (connection.state !== 'connected') {
        throw new Error('The LedgerWorks server is unreachable.');
      }
      try {
        await ensureOnlineSession(connection.url).catch(() => false);
        return await sendTo(connection.url, request);
      } catch (error) {
        const next = await server.reconnect();
        emitConnectionChange(next);
        if (next.state === 'connected' && next.url !== connection.url) {
          await ensureOnlineSession(next.url).catch(() => false);
          return sendTo(next.url, request);
        }
        throw error;
      }
    },
    isServerOffline: async () => (await server.current()).state !== 'connected',
    now,
    getDeviceId: () => currentDevice.id,
    onDeviceDeregistered: async () => {
      const targetDeviceId = currentDevice.id;
      const connection = await server.current();
      await performRemoteWipe(
        connection.state === 'connected' ? connection.url : null,
        targetDeviceId,
      );
    },
  });

  const localApi = new LocalOfflineApi(offlineStore, syncManager, now);

  function deregisteredClientResponse(): BridgeResponse {
    return {
      status: 401,
      body: {
        code: 'DEVICE_DEREGISTERED',
        message:
          'This device was de-registered by an administrator and its local database has been wiped.',
      },
    };
  }

  function isDeregisteredResponse(response: BridgeResponse): boolean {
    if (response.status !== 403 && response.status !== 401) return false;
    const err = response.body as { code?: string } | null;
    return err?.code === 'DEVICE_DEREGISTERED';
  }

  async function performRemoteWipe(
    serverUrl: string | null,
    targetDeviceId: string,
  ): Promise<void> {
    if (wipeInFlight) {
      await wipeInFlight;
    }
    if (currentDevice.id !== targetDeviceId) {
      return;
    }
    const run = (async () => {
      const oldDevice = currentDevice;
      const wipedAt = (now ?? (() => new Date()))().toISOString();
      sessionCookie = undefined;
      syncManager.resetForWipe();
      localApi.resetForWipe();
      offlineStore.wipeAndReset({ wipedAt, previousDeviceId: oldDevice.id });
      if (rotateDevice) {
        currentDevice = rotateDevice();
      }
      if (serverUrl) {
        await sendTo(
          serverUrl,
          { method: 'POST', path: '/devices/ack-wipe' },
          oldDevice,
          false,
        ).catch(() => {});
      }
    })().finally(() => {
      wipeInFlight = null;
    });
    wipeInFlight = run;
    await run;
  }

  async function checkDeviceStatusAndWipeIfNeeded(serverUrl: string): Promise<boolean> {
    const targetDeviceId = currentDevice.id;
    try {
      const response = await sendTo(
        serverUrl,
        { method: 'POST', path: '/devices/check' },
        currentDevice,
        false,
      );
      if (response.status === 200 && response.body) {
        const check = response.body as DeviceCheckResponse;
        if (check.wipeRequired || check.status === 'deregistered') {
          await performRemoteWipe(serverUrl, targetDeviceId);
          return true;
        }
      }
    } catch {
      // Network hiccups should not block startup or reconnect probes.
    }
    return false;
  }

  async function checkStartupWipe(): Promise<void> {
    const connection = await server.current();
    lastKnownConnected = connection.state === 'connected';
    if (connection.state === 'connected') {
      await checkDeviceStatusAndWipeIfNeeded(connection.url);
    }
  }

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

  async function ensureOnlineSession(serverUrl: string): Promise<boolean> {
    if (sessionCookie) return true;
    const offlineUser = localApi.getActiveUser();
    if (!offlineUser || !offlineStore.isOfflineReady()) return false;

    const targetDeviceId = currentDevice.id;
    const response = await sendTo(serverUrl, {
      method: 'POST',
      path: '/sync/session',
      body: { userId: offlineUser.id },
    });
    if (isDeregisteredResponse(response)) {
      await performRemoteWipe(serverUrl, targetDeviceId);
      return false;
    }
    if (response.status === 200 && response.body) {
      const session = response.body as SessionInfo;
      localApi.setOnlineUser(session.user);
      syncManager.setActiveUserId(session.user.id);
      return Boolean(sessionCookie);
    }
    if (response.status === 403) {
      const err = response.body as { message?: string } | null;
      if (err?.message?.includes('no longer allowed to work offline')) {
        const storedDevice = offlineStore.getDevice();
        if (storedDevice) {
          offlineStore.clearForRevokedDevice({ ...storedDevice, status: 'revoked' });
        }
        localApi.clearSession();
        syncManager.setActiveUserId(undefined);
      }
    }
    return false;
  }

  async function syncPendingAlertPreferences(serverUrl: string): Promise<void> {
    const activeUser = localApi.getActiveUser();
    if (!activeUser || !sessionCookie) return;
    const state = offlineStore.getUserAlertPreferencesState(activeUser.id);
    if (!state.pendingSync) return;
    const res = await sendTo(serverUrl, {
      method: 'PUT',
      path: '/notifications/preferences',
      body: {
        preferences: state.preferences.map((pref) => ({
          alertType: pref.alertType,
          inAppEnabled: pref.inAppEnabled,
          emailEnabled: pref.emailEnabled,
          lowPettyCashPercent: pref.lowPettyCashPercent,
        })),
      },
    });
    if (res.status === 200 && res.body) {
      const body = res.body as Partial<NotificationsResponse>;
      if (Array.isArray(body.preferences)) {
        offlineStore.saveUserAlertPreferences(activeUser.id, body.preferences, {
          pendingSync: false,
        });
      }
    }
  }

  async function syncOnReconnect(connection: ServerConnection): Promise<ServerConnection> {
    lastKnownConnected = connection.state === 'connected';
    emitConnectionChange(connection);
    if (connection.state !== 'connected') return connection;
    const wiped = await checkDeviceStatusAndWipeIfNeeded(connection.url);
    if (wiped) return connection;
    await ensureOnlineSession(connection.url).catch(() => false);
    if (sessionCookie) {
      await syncPendingAlertPreferences(connection.url).catch(() => {});
    }
    if (sessionCookie && offlineStore.getDevice()?.status === 'approved') {
      await syncManager.syncNow().catch(() => {});
    }
    return connection;
  }

  async function observeOnlineResponse(request: BridgeRequest, response: BridgeResponse) {
    if (request.method === 'POST' && request.path === '/auth/login' && response.status === 200) {
      const login = response.body as LoginResponse | null;
      if (login && !login.mfaRequired) {
        offlineStore.clearWipedNotice();
        localApi.setOnlineUser(login.session.user);
        syncManager.setActiveUserId(login.session.user.id);
        void syncManager.syncNow().catch(() => {});
      }
      return;
    }

    if (
      request.method === 'POST' &&
      request.path === '/auth/mfa/verify' &&
      response.status === 200
    ) {
      const session = response.body as SessionInfo | null;
      if (session?.user?.id) {
        offlineStore.clearWipedNotice();
        localApi.setOnlineUser(session.user);
        syncManager.setActiveUserId(session.user.id);
        void syncManager.syncNow().catch(() => {});
      }
      return;
    }

    if (request.method === 'GET' && request.path === '/auth/session' && response.status === 200) {
      const session = response.body as SessionInfo | null;
      if (session?.user?.id) {
        localApi.setOnlineUser(session.user);
        syncManager.setActiveUserId(session.user.id);
      }
      return;
    }

    if (
      request.method === 'POST' &&
      (request.path === '/auth/logout' || request.path === '/auth/logout-all')
    ) {
      sessionCookie = undefined;
      localApi.clearSession();
      syncManager.setActiveUserId(undefined);
      return;
    }

    if (
      request.method === 'POST' &&
      request.path === '/devices/register' &&
      (response.status === 200 || response.status === 201) &&
      response.body
    ) {
      const deviceInfo = response.body as DeviceInfo;
      offlineStore.clearWipedNotice();
      if (deviceInfo.status === 'revoked') {
        offlineStore.clearForRevokedDevice(deviceInfo);
        localApi.clearSession();
        syncManager.setActiveUserId(undefined);
      } else {
        offlineStore.saveDevice(deviceInfo);
        if (deviceInfo.status === 'approved') {
          await syncManager.syncNow();
        }
      }
      return;
    }

    const pathname = request.path.split('?')[0] ?? request.path;
    if (
      response.status === 200 &&
      response.body &&
      ((request.method === 'GET' && pathname === '/notifications') ||
        (request.method === 'PUT' && pathname === '/notifications/preferences'))
    ) {
      const activeUser = localApi.getActiveUser();
      const body = response.body as Partial<NotificationsResponse>;
      if (activeUser && Array.isArray(body.preferences)) {
        if (
          request.method === 'PUT' ||
          !offlineStore.getUserAlertPreferencesState(activeUser.id).pendingSync
        ) {
          offlineStore.saveUserAlertPreferences(activeUser.id, body.preferences, {
            pendingSync: false,
          });
        }
      }
    }
  }

  async function send(request: BridgeRequest): Promise<BridgeResponse> {
    if (request.method === 'GET' && request.path === '/sync/status') {
      return { status: 200, body: await syncManager.status() };
    }

    const connection = await server.current();
    const deviceIdBeforeRequest = currentDevice.id;

    if (isSyncIssuesPath(request.path)) {
      if (connection.state === 'connected') {
        await ensureOnlineSession(connection.url).catch(() => false);
        if (currentDevice.id !== deviceIdBeforeRequest) {
          return deregisteredClientResponse();
        }
        if (!localApi.getActiveUser() && sessionCookie) {
          const sessRes = await sendTo(connection.url, {
            method: 'GET',
            path: '/auth/session',
          }).catch(() => null);
          if (sessRes && isDeregisteredResponse(sessRes)) {
            await performRemoteWipe(connection.url, deviceIdBeforeRequest);
            return deregisteredClientResponse();
          }
          if (sessRes && sessRes.status === 200) {
            await observeOnlineResponse({ method: 'GET', path: '/auth/session' }, sessRes);
          }
        }
      }

      const activeBefore = localApi.getActiveUser();
      const actionMatch = request.path.match(
        /^\/sync\/issues\/([^/?]+)\/(redate|overwrite|discard)$/,
      );
      const targetIssue =
        request.method === 'POST' && actionMatch && activeBefore
          ? offlineStore.getSyncIssue(activeBefore.id, decodeURIComponent(actionMatch[1]!))
          : null;

      const localRes = await localApi.handle(request);
      if (
        localRes.status < 300 &&
        request.method === 'POST' &&
        targetIssue &&
        connection.state === 'connected'
      ) {
        await ensureOnlineSession(connection.url).catch(() => false);
        if (currentDevice.id !== deviceIdBeforeRequest) {
          return deregisteredClientResponse();
        }
        const activeUserId = syncManager.getActiveUserId();
        if (
          sessionCookie &&
          activeUserId &&
          (offlineStore.countOutboxCommands(activeUserId) > 0 ||
            offlineStore.countQueuedAttachments(activeUserId) > 0)
        ) {
          await syncManager.syncNow();
          if (currentDevice.id !== deviceIdBeforeRequest) {
            return deregisteredClientResponse();
          }
          const reRejected = offlineStore
            .listSyncIssues(activeUserId)
            .find(
              (item) =>
                item.companyId === targetIssue.companyId && item.entityId === targetIssue.entityId,
            );
          if (reRejected) {
            return {
              status: 422,
              body: {
                code: reRejected.errorCode,
                message: reRejected.reason,
                ...(reRejected.fieldErrors ? { fieldErrors: reRejected.fieldErrors } : {}),
              },
            };
          }
        }
      }
      return localRes;
    }

    if (request.method === 'POST' && request.path === '/sync/now') {
      if (connection.state !== 'connected') {
        return localApi.handle(request);
      }
      const wiped = await checkDeviceStatusAndWipeIfNeeded(connection.url);
      if (wiped) {
        return deregisteredClientResponse();
      }
      await ensureOnlineSession(connection.url).catch(() => false);
      if (currentDevice.id !== deviceIdBeforeRequest) {
        return deregisteredClientResponse();
      }
      const nextStatus = await syncManager.syncNow();
      if (currentDevice.id !== deviceIdBeforeRequest) {
        return deregisteredClientResponse();
      }
      return { status: 200, body: nextStatus };
    }

    if (connection.state !== 'connected') {
      if (offlineStore.isOfflineReady()) {
        return localApi.handle(request);
      }
      throw new Error('The LedgerWorks server is unreachable.');
    }

    async function performOnlineRequest(serverUrl: string): Promise<BridgeResponse> {
      const isAuthAction =
        request.path === '/auth/login' ||
        request.path === '/auth/logout' ||
        request.path === '/auth/logout-all';
      if (!isAuthAction) {
        await ensureOnlineSession(serverUrl).catch(() => false);
        if (currentDevice.id !== deviceIdBeforeRequest) {
          return deregisteredClientResponse();
        }
        const activeUserId = syncManager.getActiveUserId();
        if (sessionCookie && activeUserId && offlineStore.countOutboxCommands(activeUserId) > 0) {
          await syncManager.syncNow().catch(() => {});
          if (currentDevice.id !== deviceIdBeforeRequest) {
            return deregisteredClientResponse();
          }
        }
        const reqPathname = request.path.split('?')[0] ?? request.path;
        if (
          reqPathname === '/notifications' ||
          reqPathname === '/notifications/send-email-digest'
        ) {
          await syncPendingAlertPreferences(serverUrl).catch(() => {});
        }
      }

      const attachmentRoute = offlineStore.isOfflineReady()
        ? parseAttachmentRoute(request.method, request.path)
        : null;
      if (attachmentRoute) {
        if (!localApi.getActiveUser() && sessionCookie) {
          const sessRes = await sendTo(serverUrl, {
            method: 'GET',
            path: '/auth/session',
          }).catch(() => null);
          if (sessRes && isDeregisteredResponse(sessRes)) {
            await performRemoteWipe(serverUrl, deviceIdBeforeRequest);
            return deregisteredClientResponse();
          }
          if (sessRes && sessRes.status === 200) {
            await observeOnlineResponse({ method: 'GET', path: '/auth/session' }, sessRes);
          }
        }

        const activeUser = localApi.getActiveUser();
        if (activeUser && attachmentRoute.kind === 'upload') {
          const cached = offlineStore.loadCompanyData(activeUser.id, attachmentRoute.companyId);
          const parentCached =
            cached &&
            (attachmentRoute.entityType === 'bill'
              ? cached.bills.some((item) => item.id === attachmentRoute.entityId)
              : attachmentRoute.entityType === 'invoice'
                ? cached.invoices.some((item) => item.id === attachmentRoute.entityId)
                : cached.parties.some((item) => item.id === attachmentRoute.entityId));
          if (!parentCached && sessionCookie) {
            await syncManager.syncNow().catch(() => {});
            if (currentDevice.id !== deviceIdBeforeRequest) {
              return deregisteredClientResponse();
            }
          }
          const localRes = await localApi.handle(request);
          if (localRes.status === 201) {
            syncManager.triggerBackgroundSync();
          }
          return localRes;
        }

        if (
          activeUser &&
          attachmentRoute.kind === 'content' &&
          offlineStore.hasQueuedAttachment(attachmentRoute.companyId, attachmentRoute.attachmentId)
        ) {
          return localApi.handle(request);
        }

        const response = await sendTo(serverUrl, request);
        if (isDeregisteredResponse(response)) {
          await performRemoteWipe(serverUrl, deviceIdBeforeRequest);
          return deregisteredClientResponse();
        }
        await observeOnlineResponse(request, response);
        if (
          attachmentRoute.kind === 'list' &&
          response.status === 200 &&
          Array.isArray(response.body)
        ) {
          return {
            status: 200,
            body: offlineStore.listEntityAttachments(
              attachmentRoute.companyId,
              attachmentRoute.entityType,
              attachmentRoute.entityId,
              response.body as StoredDocument[],
            ),
          };
        }
        if (
          attachmentRoute.kind === 'content' &&
          response.status === 200 &&
          response.body &&
          typeof response.body === 'object'
        ) {
          offlineStore.saveAttachmentBlob(
            attachmentRoute.companyId,
            attachmentRoute.attachmentId,
            response.body as DocumentContent,
          );
        }
        return response;
      }

      const response = await sendTo(serverUrl, request);
      if (isDeregisteredResponse(response)) {
        await performRemoteWipe(serverUrl, deviceIdBeforeRequest);
        return deregisteredClientResponse();
      }
      await observeOnlineResponse(request, response);
      return response;
    }

    try {
      return await performOnlineRequest(connection.url);
    } catch (error) {
      // The network may have changed (e.g. office LAN dropped), so re-probe LAN -> Tailscale immediately.
      const next = await server.reconnect();
      emitConnectionChange(next);
      if (next.state === 'connected' && next.url !== connection.url) {
        const wiped = await checkDeviceStatusAndWipeIfNeeded(next.url);
        if (wiped) {
          return deregisteredClientResponse();
        }
        return performOnlineRequest(next.url);
      }
      if (next.state !== 'connected' && offlineStore.isOfflineReady()) {
        return localApi.handle(request);
      }
      throw error;
    }
  }

  function sendTo(
    serverUrl: string,
    request: BridgeRequest,
    targetDevice: DeviceIdentity = currentDevice,
    includeCookie = true,
  ): Promise<BridgeResponse> {
    const url = new URL(`api${request.path}`, `${serverUrl}/`);
    const payload = request.body === undefined ? undefined : JSON.stringify(request.body);
    const transport = url.protocol === 'https:' ? https : http;

    const isLongRequest =
      request.path.startsWith('/sync/') ||
      request.path.startsWith('/owner/dashboard') ||
      request.path.startsWith('/notifications');

    return new Promise((resolve, reject) => {
      const outgoing = transport.request(
        url,
        {
          method: request.method,
          ca,
          timeout: isLongRequest ? LONG_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
          headers: {
            accept: 'application/json',
            'ngrok-skip-browser-warning': '1',
            [CLIENT_HEADER]: 'desktop',
            [DEVICE_ID_HEADER]: targetDevice.id,
            [DEVICE_TOKEN_HEADER]: targetDevice.token,
            [DEVICE_NAME_HEADER]: encodeURIComponent(targetDevice.name),
            [DEVICE_PLATFORM_HEADER]: targetDevice.platform,
            ...(payload && {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            }),
            ...(includeCookie && sessionCookie && { cookie: sessionCookie }),
          },
        },
        (incoming) => {
          if (includeCookie) {
            rememberSessionCookie(incoming.headers['set-cookie']);
          }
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
  handle('server:connection', async () => {
    const connection = await server.current();
    const wasConnected = lastKnownConnected;
    lastKnownConnected = connection.state === 'connected';
    emitConnectionChange(connection);
    if (connection.state === 'connected' && !wasConnected) {
      await checkDeviceStatusAndWipeIfNeeded(connection.url);
    }
    return connection;
  });
  handle('server:reconnect', async () => syncOnReconnect(await server.reconnect()));
  handle('server:addresses', () => server.addresses());
  handle('server:save-addresses', async (value) => {
    const addresses = value as Partial<ServerAddresses> | null;
    const connection = await server.save({
      lan: String(addresses?.lan ?? ''),
      tailscale: String(addresses?.tailscale ?? ''),
    });
    return syncOnReconnect(connection);
  });

  if (updater) {
    handle('app:about', () => updater.about());
    handle('app:update-status', () => updater.updateStatus());
    handle('app:check-updates', () => updater.checkForUpdates());
    handle('app:download-update', () => updater.downloadUpdate());
    handle('app:install-update', () => updater.installUpdateAndRelaunch());
  }

  return { checkStartupWipe };
}

type AttachmentRouteMatch =
  | {
      kind: 'upload' | 'list';
      companyId: string;
      entityType: SyncAttachmentEntity;
      entityId: string;
    }
  | {
      kind: 'content';
      companyId: string;
      entityType: SyncAttachmentEntity;
      entityId: string;
      attachmentId: string;
    };

function parseAttachmentRoute(method: HttpMethod, path: string): AttachmentRouteMatch | null {
  const pathname = path.split('?')[0] ?? path;
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] !== 'c' || parts.length < 5) return null;
  const companyId = parts[1]!;
  const collection = parts[2];
  const entityId = parts[3]!;
  const subResource = parts[4];

  let entityType: SyncAttachmentEntity | null = null;
  if (collection === 'bills' && subResource === 'attachments') {
    entityType = 'bill';
  } else if (collection === 'invoices' && subResource === 'attachments') {
    entityType = 'invoice';
  } else if (collection === 'parties' && subResource === 'documents') {
    entityType = 'party';
  }
  if (!entityType) return null;

  if (parts.length === 5 && (method === 'POST' || method === 'GET')) {
    return {
      kind: method === 'POST' ? 'upload' : 'list',
      companyId,
      entityType,
      entityId,
    };
  }
  if (parts.length === 7 && parts[6] === 'content' && method === 'GET') {
    return {
      kind: 'content',
      companyId,
      entityType,
      entityId,
      attachmentId: parts[5]!,
    };
  }
  return null;
}

function isSyncIssuesPath(path: string): boolean {
  const pathname = path.split('?')[0] ?? path;
  if (pathname === '/sync/issues') return true;
  return /^\/sync\/issues\/[^/]+\/(redate|overwrite|discard)$/.test(pathname);
}

function isInternalSyncPath(path: string): boolean {
  const pathname = path.split('?')[0] ?? path;
  if (pathname === '/sync') return true;
  if (!pathname.startsWith('/sync/')) return false;
  if (path === '/sync/status' || path === '/sync/now') return false;
  return !isSyncIssuesPath(path);
}

export function parseRequest(value: unknown): BridgeRequest {
  const request = value as Partial<BridgeRequest> | null;
  if (
    !request ||
    typeof request.path !== 'string' ||
    !request.path.startsWith('/') ||
    request.path.startsWith('//') ||
    request.path.includes('..') ||
    isInternalSyncPath(request.path) ||
    !METHODS.has(request.method as HttpMethod)
  ) {
    throw new Error('Invalid API request.');
  }
  return { method: request.method as HttpMethod, path: request.path, body: request.body };
}
