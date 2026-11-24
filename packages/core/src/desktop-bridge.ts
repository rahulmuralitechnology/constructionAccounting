export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface BridgeRequest {
  method: HttpMethod;
  /** API path such as `/auth/session`; the main process adds the server address. */
  path: string;
  body?: unknown;
}

export interface BridgeResponse {
  status: number;
  body: unknown;
}

/** Networks the desktop app looks for the server on, in the order it tries them. */
export const SERVER_NETWORKS = ['lan', 'tailscale'] as const;
export type ServerNetwork = (typeof SERVER_NETWORKS)[number];

export const SERVER_NETWORK_LABELS: Record<ServerNetwork, string> = {
  lan: 'Office network (LAN)',
  tailscale: 'Tailscale',
};

/** Saved server addresses; an empty string means the network is not used. */
export type ServerAddresses = Record<ServerNetwork, string>;

export type ServerConnection =
  | { state: 'connected'; url: string; network: ServerNetwork }
  | { state: 'unreachable'; tried: string[] };

/** A server root such as `https://ledgerworks.office:8443`: no path, query or credentials. */
const SERVER_ADDRESS = /^https?:\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i;

/** Returns the addresses with trailing slashes removed, or field errors keyed by network. */
export function normalizeServerAddresses(
  input: ServerAddresses,
): { ok: true; addresses: ServerAddresses } | { ok: false; errors: Partial<ServerAddresses> } {
  const addresses = { lan: '', tailscale: '' } as ServerAddresses;
  const errors: Partial<ServerAddresses> = {};

  for (const network of SERVER_NETWORKS) {
    const value = input[network].trim().replace(/\/+$/, '');
    if (!value) continue;
    if (!SERVER_ADDRESS.test(value)) {
      errors[network] = 'Enter an address like https://ledgerworks.office:8443';
    } else {
      addresses[network] = value;
    }
  }

  if (!addresses.lan && !addresses.tailscale && Object.keys(errors).length === 0) {
    errors.lan = 'Enter at least one server address.';
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, addresses };
}

/** Server address management in the desktop app; detection runs in the main process. */
export interface DesktopServerBridge {
  /** The current connection, detecting the server first if needed. */
  connection(): Promise<ServerConnection>;
  /** Forgets the current connection and looks for the server again (LAN first, then Tailscale). */
  reconnect(): Promise<ServerConnection>;
  addresses(): Promise<ServerAddresses>;
  /** Saves the addresses for this installation and reconnects with them. */
  saveAddresses(addresses: ServerAddresses): Promise<ServerConnection>;
  /** Subscribe to live LAN <-> Tailscale connection switches in the main process. */
  onConnectionChange?: (listener: (connection: ServerConnection) => void) => () => void;
}

export type DesktopUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface DesktopAboutInfo {
  productName: string;
  version: string;
  updatedFromVersion: string | null;
  updatedAt: string | null;
  platform: string;
  arch: string;
  packaged: boolean;
  installerChannel: 'nsis';
  updateFeedUrl: string | null;
}

export interface DesktopUpdateStatus {
  state: DesktopUpdateState;
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string | null;
  releaseDate: string | null;
  artifactUrl: string | null;
  sha512: string | null;
  downloadProgress: number;
  downloadedPath: string | null;
  verifiedSha512: boolean;
  feedUrl: string | null;
  error: string | null;
}

export interface DesktopAppBridge {
  about(): Promise<DesktopAboutInfo>;
  updateStatus(): Promise<DesktopUpdateStatus>;
  checkForUpdates(): Promise<DesktopUpdateStatus>;
  downloadUpdate(): Promise<DesktopUpdateStatus>;
  installUpdateAndRelaunch(): Promise<void>;
}

/**
 * Exposed to the desktop renderer as `window.ledgerworks`. The main process performs the
 * request and keeps the session cookie, so the renderer never handles the session token.
 */
export interface DesktopBridge {
  request(request: BridgeRequest): Promise<BridgeResponse>;
  server: DesktopServerBridge;
  app?: DesktopAppBridge;
}
