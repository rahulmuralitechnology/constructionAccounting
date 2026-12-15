import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import type { DesktopAboutInfo, DesktopUpdateStatus } from '@ledgerworks/core';
import { isUpdateAvailable, parseGenericUpdateManifest } from '@ledgerworks/domain';
import type { ServerConnectionManager } from './server-connection';

const INSTALLED_VERSION_FILE = 'installed-version.json';

async function loadNativeAutoUpdater() {
  if (!process.versions.electron) return null;
  try {
    const mod = await import('electron-updater');
    return mod.default?.autoUpdater ?? mod.autoUpdater ?? null;
  } catch {
    return null;
  }
}
const UPDATES_SUBDIR = 'updates';
const REQUEST_TIMEOUT_MS = 15_000;

interface InstalledVersionRecord {
  version: string;
  previousVersion: string | null;
  updatedAt: string | null;
  sha512?: string | null;
  artifactPath?: string | null;
}

export interface AutoUpdaterOptions {
  userDataDir: string;
  packageVersion: string;
  packaged: boolean;
  server: ServerConnectionManager;
  ca?: Buffer;
  fetcher?: (url: string) => Promise<Buffer>;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  platform?: NodeJS.Platform;
  launchInstaller?: (installerPath: string, args: string[]) => void;
  beforeRelaunch?: () => void;
  relaunch: () => void;
  exit: (code: number) => void;
}

function readInstalledRecord(userDataDir: string): InstalledVersionRecord | null {
  const file = path.join(userDataDir, INSTALLED_VERSION_FILE);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<InstalledVersionRecord>;
    if (typeof parsed.version === 'string' && parsed.version.trim()) {
      return {
        version: parsed.version.trim(),
        previousVersion: typeof parsed.previousVersion === 'string' ? parsed.previousVersion : null,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
        sha512: typeof parsed.sha512 === 'string' ? parsed.sha512 : null,
        artifactPath: typeof parsed.artifactPath === 'string' ? parsed.artifactPath : null,
      };
    }
  } catch {
    // Ignore damaged installed-version marker and fall back to base version.
  }
  return null;
}

function writeInstalledRecord(userDataDir: string, record: InstalledVersionRecord) {
  mkdirSync(userDataDir, { recursive: true });
  writeFileSync(path.join(userDataDir, INSTALLED_VERSION_FILE), JSON.stringify(record, null, 2), {
    mode: 0o600,
  });
}

function fetchBytes(urlString: string, ca?: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const transport = url.protocol === 'https:' ? https : http;
    const req = transport.get(
      url,
      { ca, timeout: REQUEST_TIMEOUT_MS, headers: { 'cache-control': 'no-cache' } },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          const redirected = new URL(res.headers.location, url).toString();
          res.resume();
          fetchBytes(redirected, ca).then(resolve, reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          if ((res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300) {
            resolve(body);
          } else {
            reject(new Error(`Update server responded with HTTP ${res.statusCode ?? 0}.`));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Update server request timed out.')));
    req.on('error', reject);
  });
}

export function createDesktopAutoUpdater(options: AutoUpdaterOptions) {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const fetchResource = options.fetcher ?? ((url: string) => fetchBytes(url, options.ca));
  const baseVersion = env.LEDGERWORKS_APP_VERSION?.trim() || options.packageVersion;

  const launchInstaller =
    options.launchInstaller ??
    ((installerPath: string, args: string[]) => {
      const child = spawn(installerPath, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
    });

  const initialRecord = readInstalledRecord(options.userDataDir);
  // Packaged builds must always report the real running binary version so a failed/cancelled
  // installer can never trick the app into claiming it is already up to date.
  const currentVersion = options.packaged
    ? baseVersion
    : (initialRecord?.version ?? baseVersion);
  const recordMatchesCurrent = !options.packaged || initialRecord?.version === currentVersion;
  const updatedFromVersion = recordMatchesCurrent
    ? (initialRecord?.previousVersion ?? null)
    : null;
  const updatedAt = recordMatchesCurrent ? (initialRecord?.updatedAt ?? null) : null;

  let status: DesktopUpdateStatus = {
    state: 'idle',
    currentVersion,
    availableVersion: null,
    releaseNotes: null,
    releaseDate: null,
    artifactUrl: null,
    sha512: null,
    downloadProgress: 0,
    downloadedPath: null,
    verifiedSha512: false,
    feedUrl: null,
    error: null,
  };

  async function resolveFeedUrl(): Promise<string | null> {
    const explicit = env.LEDGERWORKS_UPDATE_URL?.trim().replace(/\/+$/, '');
    if (explicit) return explicit;
    const conn = await options.server.current();
    if (conn.state === 'connected') {
      return `${conn.url.replace(/\/+$/, '')}/updates`;
    }
    const addrs = options.server.addresses();
    const fallback = addrs.lan || addrs.tailscale;
    return fallback ? `${fallback.replace(/\/+$/, '')}/updates` : null;
  }

  async function syncElectronUpdaterFeed(feedUrl: string) {
    const nativeUpdater = await loadNativeAutoUpdater();
    if (!nativeUpdater) return;
    try {
      nativeUpdater.autoDownload = false;
      nativeUpdater.autoInstallOnAppQuit = false;
      nativeUpdater.setFeedURL({
        provider: 'generic',
        url: feedUrl,
        channel: 'latest',
      });
    } catch {
      // Unpackaged electron environments on non-Windows hosts may lack app-update.yml;
      // generic HTTPS manifest checks below still run deterministically.
    }
  }

  return {
    async about(): Promise<DesktopAboutInfo> {
      const feedUrl = await resolveFeedUrl();
      status = { ...status, feedUrl };
      return {
        productName: 'LedgerWorks',
        version: currentVersion,
        updatedFromVersion,
        updatedAt,
        platform: process.platform,
        arch: process.arch,
        packaged: options.packaged,
        installerChannel: 'nsis',
        updateFeedUrl: feedUrl,
      };
    },

    status(): DesktopUpdateStatus {
      return { ...status };
    },

    async checkForUpdates(): Promise<DesktopUpdateStatus> {
      const feedUrl = await resolveFeedUrl();
      if (!feedUrl) {
        status = {
          ...status,
          state: 'error',
          feedUrl: null,
          error: 'Server connection is not configured yet.',
        };
        return { ...status };
      }

      await syncElectronUpdaterFeed(feedUrl);
      status = {
        ...status,
        state: 'checking',
        feedUrl,
        error: null,
      };

      try {
        const manifestUrl = `${feedUrl.replace(/\/+$/, '')}/latest.yml`;
        const yamlBytes = await fetchResource(manifestUrl);
        const manifest = parseGenericUpdateManifest(yamlBytes.toString('utf8'));
        if (isUpdateAvailable(currentVersion, manifest.version)) {
          const artifactUrl = new URL(manifest.path, `${feedUrl.replace(/\/+$/, '')}/`).toString();
          status = {
            ...status,
            state: 'available',
            availableVersion: manifest.version,
            releaseNotes: manifest.releaseNotes ?? null,
            releaseDate: manifest.releaseDate,
            artifactUrl,
            sha512: manifest.sha512,
            downloadProgress: 0,
            downloadedPath: null,
            verifiedSha512: false,
            feedUrl,
            error: null,
          };
        } else {
          status = {
            ...status,
            state: 'up-to-date',
            availableVersion: null,
            releaseNotes: manifest.releaseNotes ?? null,
            releaseDate: manifest.releaseDate,
            artifactUrl: null,
            sha512: null,
            downloadProgress: 0,
            downloadedPath: null,
            verifiedSha512: false,
            feedUrl,
            error: null,
          };
        }
      } catch (err) {
        status = {
          ...status,
          state: 'error',
          feedUrl,
          error: err instanceof Error ? err.message : 'Unable to check for updates.',
        };
      }
      return { ...status };
    },

    async downloadUpdate(): Promise<DesktopUpdateStatus> {
      const { availableVersion, artifactUrl, sha512: expectedSha512 } = status;
      if (!availableVersion || !artifactUrl || !expectedSha512) {
        return {
          ...status,
          state: 'error',
          error: 'Check for updates first before downloading.',
        };
      }
      status = {
        ...status,
        state: 'downloading',
        downloadProgress: 10,
        error: null,
      };
      try {
        const payload = await fetchResource(artifactUrl);
        const computedSha512 = createHash('sha512').update(payload).digest('base64');
        if (computedSha512 !== expectedSha512) {
          throw new Error('Downloaded installer SHA-512 checksum did not match latest.yml.');
        }

        const updatesDir = path.join(options.userDataDir, UPDATES_SUBDIR);
        mkdirSync(updatesDir, { recursive: true });
        const safeName =
          path.basename(new URL(artifactUrl).pathname) ||
          `LedgerWorks-Setup-${availableVersion}.exe`;
        const targetPath = path.join(updatesDir, safeName);
        writeFileSync(targetPath, payload);

        status = {
          ...status,
          state: 'downloaded',
          downloadProgress: 100,
          downloadedPath: targetPath,
          verifiedSha512: true,
          error: null,
        };
      } catch (err) {
        status = {
          ...status,
          state: 'error',
          downloadProgress: 0,
          verifiedSha512: false,
          error: err instanceof Error ? err.message : 'Failed to download installer update.',
        };
      }
      return { ...status };
    },

    async installUpdateAndRelaunch(): Promise<void> {
      if (
        status.state !== 'downloaded' ||
        !status.availableVersion ||
        !status.verifiedSha512 ||
        !status.downloadedPath
      ) {
        throw new Error('Download and verify the update before installing.');
      }
      const nextVersion = status.availableVersion;
      const installerPath = status.downloadedPath;
      status = { ...status, state: 'installing', error: null };

      writeInstalledRecord(options.userDataDir, {
        version: nextVersion,
        previousVersion: currentVersion,
        updatedAt: now().toISOString(),
        sha512: status.sha512,
        artifactPath: installerPath,
      });

      options.beforeRelaunch?.();

      const platform = options.platform ?? process.platform;
      if (options.packaged && platform === 'win32') {
        if (!existsSync(installerPath)) {
          throw new Error(`Downloaded installer not found at ${installerPath}`);
        }
        // Spawn the SHA-512-verified NSIS setup binary in silent upgrade mode and let it relaunch
        // the newly installed LedgerWorks.exe instead of relaunching the old binary.
        launchInstaller(installerPath, ['--updated', '/S', '--force-run']);
        options.exit(0);
        return;
      }

      if (env.LEDGERWORKS_NO_DETACHED_RELAUNCH !== '1') {
        options.relaunch();
      }
      options.exit(0);
    },
  };
}
