import { contextBridge, ipcRenderer } from 'electron';
import type { BridgeRequest, DesktopBridge, ServerAddresses } from '@ledgerworks/core';

const bridge: DesktopBridge = {
  request: (request: BridgeRequest) => ipcRenderer.invoke('api:request', request),
  server: {
    connection: () => ipcRenderer.invoke('server:connection'),
    reconnect: () => ipcRenderer.invoke('server:reconnect'),
    addresses: () => ipcRenderer.invoke('server:addresses'),
    saveAddresses: (addresses: ServerAddresses) =>
      ipcRenderer.invoke('server:save-addresses', addresses),
  },
};

contextBridge.exposeInMainWorld('ledgerworks', bridge);
