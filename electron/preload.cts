// The only door between the page and the main process: a few calls with plain arguments (contextIsolation, sandbox).
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Bridge, ConnectionState } from '../src/shared/bridge.js';
import type { ServerFrame } from '../src/shared/frames.js';

const bridge: Bridge = {
  ready: () => ipcRenderer.invoke('page:ready'),
  account: () => ipcRenderer.invoke('account:get'),
  signIn: (server, key) => ipcRenderer.invoke('account:signIn', String(server), String(key)),
  signOut: () => ipcRenderer.invoke('account:signOut'),
  send: (text) => ipcRenderer.invoke('chat:send', String(text)),
  press: (data, messageId) => ipcRenderer.invoke('chat:press', String(data), String(messageId)),
  ask: (what) => ipcRenderer.invoke('lists:ask', what === 'chats' ? 'chats' : 'projects'),
  onState: (fn) => {
    const h = (_e: IpcRendererEvent, state: ConnectionState, detail?: string) => fn(state, detail);
    ipcRenderer.on('state', h);
    return () => { ipcRenderer.removeListener('state', h); };
  },
  onFrame: (fn) => {
    const h = (_e: IpcRendererEvent, frame: ServerFrame) => fn(frame);
    ipcRenderer.on('frame', h);
    return () => { ipcRenderer.removeListener('frame', h); };
  },
};

contextBridge.exposeInMainWorld('mercurius', bridge);
