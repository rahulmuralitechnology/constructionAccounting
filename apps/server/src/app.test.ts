import { describe, expect, it } from 'vitest';
import { buildApp } from './app';

describe('GET /health', () => {
  it('returns 200 when every service is healthy', async () => {
    const app = buildApp({
      logger: false,
      healthChecks: { database: async () => {}, storage: async () => {} },
    });
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toMatchObject({
      status: 'ok',
      services: { database: { status: 'healthy' }, storage: { status: 'healthy' } },
    });
    await app.close();
  });

  it('returns 503 and hides error details when a service fails', async () => {
    const app = buildApp({
      logger: false,
      healthChecks: {
        database: async () => {},
        storage: async () => {
          throw new Error('getaddrinfo ENOTFOUND storage');
        },
      },
    });
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'degraded',
      services: {
        database: { status: 'healthy', latencyMs: expect.any(Number) },
        storage: { status: 'unavailable' },
      },
    });
    expect(response.body).not.toContain('ENOTFOUND');
    await app.close();
  });

  it('marks a hanging service as unavailable after the timeout', async () => {
    const app = buildApp({
      logger: false,
      healthCheckTimeoutMs: 50,
      healthChecks: { database: () => new Promise(() => {}) },
    });
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json().services.database).toEqual({ status: 'unavailable' });
    await app.close();
  });
});
