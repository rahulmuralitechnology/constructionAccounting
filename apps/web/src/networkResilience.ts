export const TRANSIENT_GET_RETRY_STATUSES = new Set([502, 503, 504]);
export const DEFAULT_GET_RETRY_DELAYS_MS = [300, 900] as const;

export const CHUNK_RELOAD_STORAGE_KEY = 'ledgerworks.chunkReloadAt';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export const SESSION_KEEPALIVE_ACTIVITY_WINDOW_MS = 5 * 60_000;
export const SESSION_KEEPALIVE_MIN_INTERVAL_MS = 5 * 60_000;
export const SESSION_KEEPALIVE_POLL_MS = 60_000;

/**
 * Only idempotent GET requests (excluding `/health`, which legitimately returns 503 with a body)
 * may be retried automatically on transient network/proxy blips.
 */
export function isRetryableGetRequest(method: string, path: string): boolean {
  return method.toUpperCase() === 'GET' && path !== '/health';
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    const abortError = new Error('The operation was aborted.');
    abortError.name = 'AbortError';
    return Promise.reject(abortError);
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const abortError = new Error('The operation was aborted.');
      abortError.name = 'AbortError';
      reject(abortError);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export async function fetchWithGetRetry(
  input: {
    method: string;
    path: string;
    url: string;
    init: RequestInit;
  },
  deps?: {
    fetchFn?: typeof fetch;
    sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
    retryDelaysMs?: readonly number[];
  },
): Promise<Response> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const sleepFn = deps?.sleepFn ?? abortableSleep;
  const retryDelaysMs = deps?.retryDelaysMs ?? DEFAULT_GET_RETRY_DELAYS_MS;
  const signal = input.init.signal ?? undefined;

  if (!isRetryableGetRequest(input.method, input.path)) {
    return fetchFn(input.url, input.init);
  }

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      const response = await fetchFn(input.url, input.init);
      const hasRetryLeft = attempt < retryDelaysMs.length;
      if (
        !hasRetryLeft ||
        signal?.aborted ||
        !TRANSIENT_GET_RETRY_STATUSES.has(response.status)
      ) {
        return response;
      }
    } catch (error) {
      const hasRetryLeft = attempt < retryDelaysMs.length;
      if (!hasRetryLeft || signal?.aborted || isAbortError(error)) {
        throw error;
      }
    }
    await sleepFn(retryDelaysMs[attempt]!, signal);
  }

  return fetchFn(input.url, input.init);
}

export function resolveAuthRedirectPath(code?: string): string {
  if (code === 'DEVICE_DEREGISTERED') return '/register-device';
  if (code === 'SESSION_EXPIRED') return '/?reason=expired';
  return '/';
}

const STALE_CHUNK_PATTERNS = [
  'chunkloaderror',
  'failed to fetch dynamically imported module',
  'importing a module script failed',
  'unable to preload css',
  'error loading dynamically imported module',
];

export function isStaleChunkError(error: unknown): boolean {
  if (typeof error === 'string') {
    const lower = error.toLowerCase();
    return STALE_CHUNK_PATTERNS.some((pattern) => lower.includes(pattern));
  }
  if (typeof error !== 'object' || error === null) return false;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  const combined = `${name} ${message}`.toLowerCase();
  return STALE_CHUNK_PATTERNS.some((pattern) => combined.includes(pattern));
}

export function shouldAttemptChunkReload(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined,
  now = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (raw !== null) {
      const previous = Number(raw);
      if (Number.isFinite(previous) && now - previous < CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/**
 * Only send keep-alive pings while the tab is visible, online, and the user has actively
 * interacted recently. Genuinely idle users receive zero pings so the server's 30-minute
 * idle timeout remains intact.
 */
export function shouldSendSessionKeepAlive(params: {
  now: number;
  lastActivityAt: number;
  lastPingAt: number;
  visible: boolean;
  offline: boolean;
}): boolean {
  if (params.offline || !params.visible) return false;
  if (params.now - params.lastActivityAt >= SESSION_KEEPALIVE_ACTIVITY_WINDOW_MS) return false;
  if (params.now - params.lastPingAt < SESSION_KEEPALIVE_MIN_INTERVAL_MS) return false;
  return true;
}
