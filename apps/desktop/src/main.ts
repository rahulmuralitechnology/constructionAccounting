import { app, BrowserWindow, safeStorage } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerApiBridge } from './api-bridge';
import { createDesktopAutoUpdater } from './auto-updater';
import { loadDeviceIdentity, rotateDeviceIdentity } from './device-identity';
import { OfflineStore } from './offline/store';
import { createServerConnection, httpProbe } from './server-connection';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rendererUrl = process.env.LEDGERWORKS_RENDERER_URL;
const rendererIndex = path.join(currentDir, '../renderer/index.html');

function isTrustedSender(frameUrl: string) {
  return rendererUrl
    ? frameUrl.startsWith(rendererUrl)
    : frameUrl.startsWith(pathToFileURL(rendererIndex).href);
}

function createMainWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'SAAMS Accountings',
    backgroundColor: '#F4F6FA',
    icon: path.join(currentDir, '../assets/saams-icon.png'),
    webPreferences: {
      preload: path.join(currentDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (rendererUrl) {
    void window.loadURL(rendererUrl);
  } else {
    void window.loadFile(rendererIndex);
  }
}

// Lets tests (and side-by-side installs) start with a separate profile and device identity.
if (process.env.LEDGERWORKS_USER_DATA) app.setPath('userData', process.env.LEDGERWORKS_USER_DATA);

function createAppClock(env: NodeJS.ProcessEnv): () => Date {
  if (env.LEDGERWORKS_NOW) {
    const numeric = Number(env.LEDGERWORKS_NOW);
    const baseMs = Number.isFinite(numeric) ? numeric : Date.parse(env.LEDGERWORKS_NOW);
    if (Number.isFinite(baseMs)) {
      const bootRealMs = Date.now();
      return () => new Date(baseMs + (Date.now() - bootRealMs));
    }
  }
  if (env.LEDGERWORKS_CLOCK_OFFSET_MS) {
    const offsetMs = Number(env.LEDGERWORKS_CLOCK_OFFSET_MS);
    if (Number.isFinite(offsetMs)) {
      return () => new Date(Date.now() + offsetMs);
    }
  }
  return () => new Date();
}

let offlineStore: OfflineStore | undefined;

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  const ca = process.env.LEDGERWORKS_CA_CERT
    ? readFileSync(process.env.LEDGERWORKS_CA_CERT)
    : undefined;
  const now = createAppClock(process.env);
  const server = createServerConnection({ userDataDir, env: process.env, probe: httpProbe(ca) });
  offlineStore = new OfflineStore(userDataDir, safeStorage);
  const updater = createDesktopAutoUpdater({
    userDataDir,
    packageVersion: app.getVersion(),
    packaged: app.isPackaged,
    server,
    ca,
    env: process.env,
    now,
    beforeRelaunch: () => {
      offlineStore?.close();
    },
    relaunch: () => app.relaunch(),
    exit: (code) => app.exit(code),
  });
  const bridge = registerApiBridge({
    server,
    ca,
    isTrustedSender,
    device: loadDeviceIdentity(userDataDir),
    rotateDevice: () => rotateDeviceIdentity(userDataDir),
    offlineStore,
    now,
    onConnectionChanged: (connection) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('server:connection-changed', connection);
      }
    },
    updater: {
      about: () => updater.about(),
      updateStatus: async () => updater.status(),
      checkForUpdates: () => updater.checkForUpdates(),
      downloadUpdate: () => updater.downloadUpdate(),
      installUpdateAndRelaunch: () => updater.installUpdateAndRelaunch(),
    },
  });
  await bridge.checkStartupWipe();
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', () => {
  offlineStore?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
