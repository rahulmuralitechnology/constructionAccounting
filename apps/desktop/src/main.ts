import { app, BrowserWindow } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerApiBridge } from './api-bridge';
import { loadDeviceIdentity } from './device-identity';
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
    title: 'LedgerWorks',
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

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const ca = process.env.LEDGERWORKS_CA_CERT
    ? readFileSync(process.env.LEDGERWORKS_CA_CERT)
    : undefined;
  const server = createServerConnection({ userDataDir, env: process.env, probe: httpProbe(ca) });
  void server.current();
  registerApiBridge({ server, ca, isTrustedSender, device: loadDeviceIdentity(userDataDir) });
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
