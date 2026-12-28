import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatGenericUpdateManifest } from '@ledgerworks/domain';
import { createDesktopAutoUpdater } from './auto-updater';
import type { ServerConnectionManager } from './server-connection';

describe('Desktop auto-updater generic provider (F8.05)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  function mockConnectionManager(url: string): ServerConnectionManager {
    return {
      async current() {
        return { state: 'connected', url, network: 'lan' };
      },
      async reconnect() {
        return { state: 'connected', url, network: 'lan' };
      },
      addresses() {
        return { lan: url, tailscale: '' };
      },
      async save() {
        return { state: 'connected', url, network: 'lan' };
      },
    };
  }

  it('[FR-012] [evidence:unit_test] detects newer version, verifies SHA-512 installer payload, relaunches, and persists new version', async () => {
    const profileDir = mkdtempSync(path.join(os.tmpdir(), 'lw-updater-'));
    dirs.push(profileDir);

    const binary = Buffer.from('MZ-ledgerworks-setup-1.2.0', 'utf8');
    const sha512 = createHash('sha512').update(binary).digest('base64');
    const manifest = formatGenericUpdateManifest({
      version: '1.2.0',
      path: 'LedgerWorks-Setup-1.2.0.exe',
      sha512,
      size: binary.byteLength,
      releaseDate: '2026-11-21T00:00:00.000Z',
      releaseNotes: 'Auto-update verification release',
      files: [{ url: 'LedgerWorks-Setup-1.2.0.exe', sha512, size: binary.byteLength }],
    });

    const serverUrl = 'https://ledgerworks.office:8443';
    const fetcher = async (url: string): Promise<Buffer> => {
      if (url === `${serverUrl}/updates/latest.yml`) return Buffer.from(manifest, 'utf8');
      if (url === `${serverUrl}/updates/LedgerWorks-Setup-1.2.0.exe`) return binary;
      throw new Error(`Unexpected update fetch URL: ${url}`);
    };

    const relaunch = vi.fn();
    const exit = vi.fn();

    const updater = createDesktopAutoUpdater({
      userDataDir: profileDir,
      packageVersion: '1.0.0',
      packaged: false,
      server: mockConnectionManager(serverUrl),
      fetcher,
      env: {},
      relaunch,
      exit,
    });

    const beforeAbout = await updater.about();
    expect(beforeAbout.version).toBe('1.0.0');
    expect(beforeAbout.updateFeedUrl).toBe(`${serverUrl}/updates`);

    const check = await updater.checkForUpdates();
    expect(check.error).toBeNull();
    expect(check.state).toBe('available');
    expect(check.availableVersion).toBe('1.2.0');

    const dl = await updater.downloadUpdate();
    expect(dl.error).toBeNull();
    expect(dl.state).toBe('downloaded');
    expect(dl.verifiedSha512).toBe(true);

    await updater.installUpdateAndRelaunch();
    expect(relaunch).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);

    // Simulated relaunch with same profileDir now reports the updated version and shows up-to-date.
    const relaunchedUpdater = createDesktopAutoUpdater({
      userDataDir: profileDir,
      packageVersion: '1.0.0',
      packaged: false,
      server: mockConnectionManager(serverUrl),
      fetcher,
      env: {},
      relaunch: vi.fn(),
      exit: vi.fn(),
    });
    const afterAbout = await relaunchedUpdater.about();
    expect(afterAbout.version).toBe('1.2.0');
    expect(afterAbout.updatedFromVersion).toBe('1.0.0');

    const recheck = await relaunchedUpdater.checkForUpdates();
    expect(recheck.state).toBe('up-to-date');
  });

  it('rejects downloaded installer binaries with mismatched SHA-512 checksums', async () => {
    const profileDir = mkdtempSync(path.join(os.tmpdir(), 'lw-updater-bad-'));
    dirs.push(profileDir);

    const binary = Buffer.from('corrupted-payload', 'utf8');
    const badManifest = formatGenericUpdateManifest({
      version: '1.2.0',
      path: 'LedgerWorks-Setup-1.2.0.exe',
      sha512: createHash('sha512').update('expected-payload').digest('base64'),
      releaseDate: '2026-11-21T00:00:00.000Z',
      files: [],
    });

    const serverUrl = 'https://ledgerworks.office:8443';
    const updater = createDesktopAutoUpdater({
      userDataDir: profileDir,
      packageVersion: '1.0.0',
      packaged: false,
      server: mockConnectionManager(serverUrl),
      fetcher: async (url) =>
        url.endsWith('latest.yml') ? Buffer.from(badManifest, 'utf8') : binary,
      env: {},
      relaunch: vi.fn(),
      exit: vi.fn(),
    });

    await updater.checkForUpdates();
    const dl = await updater.downloadUpdate();
    expect(dl.state).toBe('error');
    expect(dl.verifiedSha512).toBe(false);
    expect(dl.error).toContain('SHA-512');
  });

  it('spawns verified NSIS installer on packaged Windows and never fakes binary version', async () => {
    const profileDir = mkdtempSync(path.join(os.tmpdir(), 'lw-updater-win-'));
    dirs.push(profileDir);

    const binary = Buffer.from('MZ-ledgerworks-setup-1.0.10', 'utf8');
    const sha512 = createHash('sha512').update(binary).digest('base64');
    const manifest = formatGenericUpdateManifest({
      version: '1.0.10',
      path: 'LedgerWorks-Setup-1.0.10.exe',
      sha512,
      size: binary.byteLength,
      releaseDate: '2026-12-15T09:00:00.000Z',
      files: [{ url: 'LedgerWorks-Setup-1.0.10.exe', sha512, size: binary.byteLength }],
    });

    const serverUrl = 'https://ledgerworks.office:8443';
    const fetcher = async (url: string): Promise<Buffer> =>
      url.endsWith('latest.yml') ? Buffer.from(manifest, 'utf8') : binary;

    const launchInstaller = vi.fn();
    const relaunch = vi.fn();
    const exit = vi.fn();

    const updater = createDesktopAutoUpdater({
      userDataDir: profileDir,
      packageVersion: '1.0.9',
      packaged: true,
      platform: 'win32',
      server: mockConnectionManager(serverUrl),
      fetcher,
      env: {},
      launchInstaller,
      relaunch,
      exit,
    });

    await updater.checkForUpdates();
    const dl = await updater.downloadUpdate();
    expect(dl.state).toBe('downloaded');
    expect(dl.downloadedPath).toBeTruthy();

    await updater.installUpdateAndRelaunch();
    expect(launchInstaller).toHaveBeenCalledTimes(1);
    expect(launchInstaller).toHaveBeenCalledWith(dl.downloadedPath, [
      '--updated',
      '/S',
      '--force-run',
    ]);
    expect(relaunch).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(0);

    // If old packaged binary (1.0.9) is launched again, it must still report 1.0.9 (not 1.0.10).
    const staleBinary = createDesktopAutoUpdater({
      userDataDir: profileDir,
      packageVersion: '1.0.9',
      packaged: true,
      platform: 'win32',
      server: mockConnectionManager(serverUrl),
      fetcher,
      env: {},
      relaunch: vi.fn(),
      exit: vi.fn(),
    });
    expect((await staleBinary.about()).version).toBe('1.0.9');
    expect((await staleBinary.checkForUpdates()).state).toBe('available');

    // Once the upgraded packaged binary (1.0.10) launches, it reports 1.0.10 updated from 1.0.9.
    const upgradedBinary = createDesktopAutoUpdater({
      userDataDir: profileDir,
      packageVersion: '1.0.10',
      packaged: true,
      platform: 'win32',
      server: mockConnectionManager(serverUrl),
      fetcher,
      env: {},
      relaunch: vi.fn(),
      exit: vi.fn(),
    });
    const upgradedAbout = await upgradedBinary.about();
    expect(upgradedAbout.version).toBe('1.0.10');
    expect(upgradedAbout.updatedFromVersion).toBe('1.0.9');
    expect((await upgradedBinary.checkForUpdates()).state).toBe('up-to-date');
  });
});
