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
  } = {},
): Promise<DesktopApp> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith('LEDGERWORKS_SERVER_')) env[name] = value;
  }
  const electronApp = await playwright._electron.launch({
    executablePath: electronExecutable,
    args: [desktopDir],
    env: {
      ...env,
      LEDGERWORKS_SERVER_LAN: options.servers ? (options.servers.lan ?? '') : DEPLOY_URL,
      LEDGERWORKS_SERVER_TAILSCALE: options.servers?.tailscale ?? '',
      LEDGERWORKS_CA_CERT: exportCaddyRootCertificate(),
      ...(options.profileDir && { LEDGERWORKS_USER_DATA: options.profileDir }),
    },
  });
  const page = await electronApp.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { page, close: () => electronApp.close() };
}
