import { describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_STORAGE_KEY,
  DEFAULT_GET_RETRY_DELAYS_MS,
  SESSION_KEEPALIVE_ACTIVITY_WINDOW_MS,
  SESSION_KEEPALIVE_MIN_INTERVAL_MS,
  fetchWithGetRetry,
  isRetryableGetRequest,
  isStaleChunkError,
  resolveAuthRedirectPath,
  shouldAttemptChunkReload,
  shouldSendSessionKeepAlive,
} from './networkResilience';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('isRetryableGetRequest', () => {
  it('allows idempotent GET requests except /health', () => {
    expect(isRetryableGetRequest('GET', '/companies')).toBe(true);
    expect(isRetryableGetRequest('get', '/auth/session')).toBe(true);
    expect(isRetryableGetRequest('GET', '/health')).toBe(false);
    expect(isRetryableGetRequest('POST', '/vouchers')).toBe(false);
    expect(isRetryableGetRequest('PUT', '/bills/1')).toBe(false);
    expect(isRetryableGetRequest('PATCH', '/parties/1')).toBe(false);
    expect(isRetryableGetRequest('DELETE', '/ledgers/1')).toBe(false);
  });
});

describe('fetchWithGetRetry', () => {
  it('retries GET on 502/503/504 with configured backoff delays and recovers', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const sleepFn = vi.fn(async () => {});

    const res = await fetchWithGetRetry(
      {
        method: 'GET',
        path: '/companies',
        url: '/api/companies',
        init: { method: 'GET' },
      },
      { fetchFn, sleepFn },
    );

    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleepFn).toHaveBeenNthCalledWith(1, DEFAULT_GET_RETRY_DELAYS_MS[0], undefined);
    expect(sleepFn).toHaveBeenNthCalledWith(2, DEFAULT_GET_RETRY_DELAYS_MS[1], undefined);
  });

  it('retries GET on transient network TypeError and recovers', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const sleepFn = vi.fn(async () => {});

    const res = await fetchWithGetRetry(
      {
        method: 'GET',
        path: '/c/1/bills',
        url: '/api/c/1/bills',
        init: { method: 'GET' },
      },
      { fetchFn, sleepFn },
    );

    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleepFn).toHaveBeenCalledTimes(1);
  });

  it('returns final transient HTTP status after exhausting retries', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 504 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const sleepFn = vi.fn(async () => {});

    const res = await fetchWithGetRetry(
      {
        method: 'GET',
        path: '/companies',
        url: '/api/companies',
        init: { method: 'GET' },
      },
      { fetchFn, sleepFn },
    );

    expect(res.status).toBe(503);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleepFn).toHaveBeenCalledTimes(2);
  });

  it('rethrows final network error after exhausting retries', async () => {
    const err = new TypeError('Failed to fetch');
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(err);
    const sleepFn = vi.fn(async () => {});

    await expect(
      fetchWithGetRetry(
        {
          method: 'GET',
          path: '/companies',
          url: '/api/companies',
          init: { method: 'GET' },
        },
        { fetchFn, sleepFn },
      ),
    ).rejects.toBe(err);

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleepFn).toHaveBeenCalledTimes(2);
  });

  it('never retries non-GET mutations on 503 or network error', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const fetchStatus = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
      const sleepFn = vi.fn(async () => {});
      const res = await fetchWithGetRetry(
        { method, path: '/vouchers', url: '/api/vouchers', init: { method } },
        { fetchFn: fetchStatus, sleepFn },
      );
      expect(res.status).toBe(503);
      expect(fetchStatus).toHaveBeenCalledTimes(1);
      expect(sleepFn).not.toHaveBeenCalled();

      const err = new TypeError('Network down');
      const fetchErr = vi.fn<typeof fetch>().mockRejectedValue(err);
      await expect(
        fetchWithGetRetry(
          { method, path: '/vouchers', url: '/api/vouchers', init: { method } },
          { fetchFn: fetchErr, sleepFn },
        ),
      ).rejects.toBe(err);
      expect(fetchErr).toHaveBeenCalledTimes(1);
      expect(sleepFn).not.toHaveBeenCalled();
    }
  });

  it('never retries GET /health on 503', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ ok: false }), { status: 503 }));
    const sleepFn = vi.fn(async () => {});

    const res = await fetchWithGetRetry(
      { method: 'GET', path: '/health', url: '/api/health', init: { method: 'GET' } },
      { fetchFn, sleepFn },
    );

    expect(res.status).toBe(503);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(sleepFn).not.toHaveBeenCalled();
  });

  it('does not retry when AbortSignal is aborted or AbortError is thrown', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
    const sleepFn = vi.fn(async () => {});

    const res = await fetchWithGetRetry(
      {
        method: 'GET',
        path: '/companies',
        url: '/api/companies',
        init: { method: 'GET', signal: controller.signal },
      },
      { fetchFn, sleepFn },
    );
    expect(res.status).toBe(503);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(sleepFn).not.toHaveBeenCalled();

    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    const fetchAbort = vi.fn<typeof fetch>().mockRejectedValue(abortErr);
    await expect(
      fetchWithGetRetry(
        { method: 'GET', path: '/companies', url: '/api/companies', init: { method: 'GET' } },
        { fetchFn: fetchAbort, sleepFn },
      ),
    ).rejects.toBe(abortErr);
    expect(fetchAbort).toHaveBeenCalledTimes(1);
    expect(sleepFn).not.toHaveBeenCalled();
  });
});

describe('resolveAuthRedirectPath', () => {
  it('maps auth error codes to the right route', () => {
    expect(resolveAuthRedirectPath('DEVICE_DEREGISTERED')).toBe('/register-device');
    expect(resolveAuthRedirectPath('SESSION_EXPIRED')).toBe('/?reason=expired');
    expect(resolveAuthRedirectPath('UNAUTHORIZED')).toBe('/');
    expect(resolveAuthRedirectPath(undefined)).toBe('/');
  });
});

describe('isStaleChunkError', () => {
  it('detects dynamic import and preload chunk failures', () => {
    const chunkErr = new Error('Loading chunk 42 failed.');
    chunkErr.name = 'ChunkLoadError';
    expect(isStaleChunkError(chunkErr)).toBe(true);
    expect(
      isStaleChunkError(
        new TypeError('Failed to fetch dynamically imported module: https://app/assets/foo.js'),
      ),
    ).toBe(true);
    expect(isStaleChunkError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isStaleChunkError('Unable to preload CSS for /assets/app.css')).toBe(true);
    expect(isStaleChunkError(new Error('error loading dynamically imported module'))).toBe(true);
  });

  it('ignores normal application errors', () => {
    expect(isStaleChunkError(new Error('Network request failed'))).toBe(false);
    expect(isStaleChunkError(null)).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
    expect(isStaleChunkError({ code: 'INTERNAL' })).toBe(false);
  });
});

describe('shouldAttemptChunkReload', () => {
  it('allows first reload, throttles within cooldown, and allows after cooldown', () => {
    const storage = createMemoryStorage();
    expect(shouldAttemptChunkReload(storage, 1_000)).toBe(true);
    expect(storage.getItem(CHUNK_RELOAD_STORAGE_KEY)).toBe('1000');
    expect(shouldAttemptChunkReload(storage, 1_000 + CHUNK_RELOAD_COOLDOWN_MS - 1)).toBe(false);
    expect(shouldAttemptChunkReload(storage, 1_000 + CHUNK_RELOAD_COOLDOWN_MS)).toBe(true);
  });

  it('handles null or throwing storage safely', () => {
    expect(shouldAttemptChunkReload(null, 1_000)).toBe(false);
    expect(
      shouldAttemptChunkReload(
        {
          getItem: () => {
            throw new Error('blocked');
          },
          setItem: () => {
            throw new Error('blocked');
          },
        },
        1_000,
      ),
    ).toBe(false);
  });
});

describe('shouldSendSessionKeepAlive', () => {
  const baseNow = 10 * 60_000;

  it('sends a ping only when online, visible, active recently, and interval elapsed', () => {
    expect(
      shouldSendSessionKeepAlive({
        now: baseNow,
        lastActivityAt: baseNow - 60_000,
        lastPingAt: baseNow - SESSION_KEEPALIVE_MIN_INTERVAL_MS,
        visible: true,
        offline: false,
      }),
    ).toBe(true);
  });

  it('suppresses pings when idle so the server idle timeout remains intact', () => {
    expect(
      shouldSendSessionKeepAlive({
        now: baseNow,
        lastActivityAt: baseNow - SESSION_KEEPALIVE_ACTIVITY_WINDOW_MS,
        lastPingAt: baseNow - SESSION_KEEPALIVE_MIN_INTERVAL_MS - 1_000,
        visible: true,
        offline: false,
      }),
    ).toBe(false);
  });

  it('suppresses pings when hidden, offline, or pinged recently', () => {
    expect(
      shouldSendSessionKeepAlive({
        now: baseNow,
        lastActivityAt: baseNow - 1_000,
        lastPingAt: baseNow - SESSION_KEEPALIVE_MIN_INTERVAL_MS,
        visible: false,
        offline: false,
      }),
    ).toBe(false);
    expect(
      shouldSendSessionKeepAlive({
        now: baseNow,
        lastActivityAt: baseNow - 1_000,
        lastPingAt: baseNow - SESSION_KEEPALIVE_MIN_INTERVAL_MS,
        visible: true,
        offline: true,
      }),
    ).toBe(false);
    expect(
      shouldSendSessionKeepAlive({
        now: baseNow,
        lastActivityAt: baseNow - 1_000,
        lastPingAt: baseNow - SESSION_KEEPALIVE_MIN_INTERVAL_MS + 1,
        visible: true,
        offline: false,
      }),
    ).toBe(false);
  });
});
