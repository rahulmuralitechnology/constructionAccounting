import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  BridgeRequest,
  DesktopBridge,
  ServerAddresses,
  ServerConnection,
} from '@ledgerworks/core';

const bridge: DesktopBridge = {
  request: (request: BridgeRequest) => ipcRenderer.invoke('api:request', request),
  server: {
    connection: () => ipcRenderer.invoke('server:connection'),
    reconnect: () => ipcRenderer.invoke('server:reconnect'),
    addresses: () => ipcRenderer.invoke('server:addresses'),
    saveAddresses: (addresses: ServerAddresses) =>
      ipcRenderer.invoke('server:save-addresses', addresses),
    onConnectionChange: (listener: (connection: ServerConnection) => void) => {
      const handler = (_event: IpcRendererEvent, connection: ServerConnection) =>
        listener(connection);
      ipcRenderer.on('server:connection-changed', handler);
      return () => {
        ipcRenderer.removeListener('server:connection-changed', handler);
      };
    },
  },
  app: {
    about: () => ipcRenderer.invoke('app:about'),
    updateStatus: () => ipcRenderer.invoke('app:update-status'),
    checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
    downloadUpdate: () => ipcRenderer.invoke('app:download-update'),
    installUpdateAndRelaunch: () => ipcRenderer.invoke('app:install-update'),
  },
};

contextBridge.exposeInMainWorld('ledgerworks', bridge);
