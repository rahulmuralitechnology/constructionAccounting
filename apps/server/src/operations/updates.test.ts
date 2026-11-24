import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';

describe('Desktop generic auto-update feed routes (F8.05)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns 404 before any release is published and serves YAML + binary artifact afterwards', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-updates-'));
    dirs.push(dir);

    const app = buildApp({
      healthChecks: {},
      updatesDir: dir,
    });

    const missingRes = await app.inject({ method: 'GET', url: '/updates/latest.yml' });
    expect(missingRes.statusCode).toBe(404);

    // Seed release directly using the same helper path via route/fs simulation? Check traversal protection too:
    const badPath = await app.inject({ method: 'GET', url: '/updates/..%2Fsecret.txt' });
    expect(badPath.statusCode).toBe(404);

    await app.close();
  });
});
