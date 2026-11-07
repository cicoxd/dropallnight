import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('dan', {
  login: (args: { serverUrl: string; email: string; password: string }) => ipcRenderer.invoke('login', args),
  claim: (args: { storeId: string; role: 'buyer' | 'seller'; name: string }) => ipcRenderer.invoke('claim', args),
  getState: () => ipcRenderer.invoke('get-state'),
  onState: (cb: (state: unknown) => void) => {
    const handler = (_e: unknown, s: unknown) => cb(s);
    ipcRenderer.on('state', handler);
    return () => ipcRenderer.removeListener('state', handler);
  },
});
