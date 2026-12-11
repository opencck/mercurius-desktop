// The only door between the page and the main process: a few calls with plain arguments (contextIsolation, sandbox).
// The texts of the links are passed as they are; the main process checks them again.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Bridge, LinkEvent } from '../src/shared/bridge.js';

const bridge: Bridge = {
  account: () => ipcRenderer.invoke('account:get'),
  signIn: (line) => ipcRenderer.invoke('account:signIn', String(line)),
  signOut: () => ipcRenderer.invoke('account:signOut'),
  openLink: () => ipcRenderer.invoke('link:open'),
  send: (id, text) => { ipcRenderer.send('link:send', Number(id), String(text)); },
  closeLink: (id) => { ipcRenderer.send('link:close', Number(id)); },
  onLink: (fn) => {
    const h = (_e: IpcRendererEvent, event: LinkEvent) => fn(event);
    ipcRenderer.on('link', h);
    return () => { ipcRenderer.removeListener('link', h); };
  },
  image: (path) => ipcRenderer.invoke('file:image', String(path)),
  upload: (path, bytes) => ipcRenderer.invoke('file:upload', String(path), bytes instanceof Uint8Array ? bytes : new Uint8Array()),
};

contextBridge.exposeInMainWorld('mercurius', bridge);
