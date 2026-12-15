import type { Page, PlaywrightWorkerArgs } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DEPLOY_URL, exportCaddyRootCertificate } from './deployment';

const desktopDir = path.resolve('apps/desktop');
const electronExecutable = createRequire(path.join(desktopDir, 'package.json'))(
  'electron',
) as unknown as string;

/** A fresh profile folder, so the app behaves like a new installation with its own device ID. */
export function newProfileDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'ledgerworks-desktop-'));
}

export interface DesktopApp {
  page: Page;
  close: () => Promise<void>;
}

/** Launches the built desktop app against the test deployment. */
export async function launchDesktop(
  playwright: PlaywrightWorkerArgs['playwright'],
  options: {
    profileDir?: string;
    /** Installer defaults for the server addresses; the deployment is the LAN server otherwise. */
    servers?: { lan?: string; tailscale?: string };
    /** Simulated current time for the desktop app's clock (ISO string or Date). */
    now?: string | Date;
    /** Simulated clock offset in milliseconds added to the desktop app's clock. */
    clockOffsetMs?: number;
    /** Override initial package version before auto-update commits `installed-version.json`. */
    appVersion?: string;
    /** Explicit generic update feed URL (`LEDGERWORKS_UPDATE_URL`). */
    updateUrl?: string;
    /** Skip launching an external detached GUI window on relaunch during Playwright control. */
    noDetachedRelaunch?: boolean;
  } = {},
): Promise<DesktopApp> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (
      value !== undefined &&
      !name.startsWith('LEDGERWORKS_SERVER_') &&
      name !== 'LEDGERWORKS_NOW' &&
      name !== 'LEDGERWORKS_CLOCK_OFFSET_MS' &&
      name !== 'LEDGERWORKS_APP_VERSION' &&
      name !== 'LEDGERWORKS_UPDATE_URL' &&
      name !== 'LEDGERWORKS_NO_DETACHED_RELAUNCH' &&
      name !== 'ELECTRON_RUN_AS_NODE'
    ) {
      env[name] = value;
    }
  }
  const nowIso =
    options.now === undefined
      ? undefined
      : typeof options.now === 'string'
        ? options.now
        : options.now.toISOString();
  const caCert = exportCaddyRootCertificate();
  const electronApp = await playwright._electron.launch({
    executablePath: electronExecutable,
    args: [desktopDir],
    acceptDownloads: true,
    env: {
      ...env,
      LEDGERWORKS_SERVER_LAN: options.servers ? (options.servers.lan ?? '') : DEPLOY_URL,
      LEDGERWORKS_SERVER_TAILSCALE: options.servers?.tailscale ?? '',
      ...(caCert ? { LEDGERWORKS_CA_CERT: caCert } : {}),
      LEDGERWORKS_USER_DATA: options.profileDir ?? newProfileDir(),
      ...(nowIso !== undefined && { LEDGERWORKS_NOW: nowIso }),
      ...(options.clockOffsetMs !== undefined && {
        LEDGERWORKS_CLOCK_OFFSET_MS: String(options.clockOffsetMs),
      }),
      ...(options.appVersion && { LEDGERWORKS_APP_VERSION: options.appVersion }),
      ...(options.updateUrl && { LEDGERWORKS_UPDATE_URL: options.updateUrl }),
      ...(options.noDetachedRelaunch && { LEDGERWORKS_NO_DETACHED_RELAUNCH: '1' }),
    },
  });
  const page = await electronApp.firstWindow();
  if (nowIso !== undefined) {
    await page.clock.setSystemTime(new Date(nowIso));
  } else if (options.clockOffsetMs !== undefined) {
    await page.clock.setSystemTime(new Date(Date.now() + options.clockOffsetMs));
  }
  await page.waitForLoadState('domcontentloaded');
  return { page, close: () => electronApp.close() };
}
