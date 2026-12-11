// The only door between the page and the main process: a few calls with plain arguments (contextIsolation, sandbox).
// The texts of the links are passed as they are; the main process checks everything again.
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

  agents: () => ipcRenderer.invoke('agents:get'),
  selectAgent: (id) => ipcRenderer.invoke('agents:select', String(id)),
  addAgent: () => ipcRenderer.invoke('agents:add'),
  forgetAgent: (id) => ipcRenderer.invoke('agents:forget', String(id)),
  onSelectAgent: (fn) => {
    const h = (_e: IpcRendererEvent, id: unknown) => {
      if (typeof id === 'string') {
        fn(id);
      }
    };
    ipcRenderer.on('select-agent', h);
    return () => { ipcRenderer.removeListener('select-agent', h); };
  },

  newKey: (server) => ipcRenderer.invoke('login:newKey', String(server)),
  loginFetch: (server, path, body) => ipcRenderer.invoke('login:fetch', String(server), String(path), body === null ? null : String(body)),
  enrollBot: (server, code, serverKey) => ipcRenderer.invoke('login:enroll', String(server), String(code), String(serverKey)),

  prefs: () => ipcRenderer.invoke('prefs:get'),
  setPref: (key, value) => ipcRenderer.invoke('prefs:set', String(key), value === true),
  notify: (n) => { ipcRenderer.send('system:notify', { title: String(n.title), body: String(n.body), chat: String(n.chat) }); },
  onOpenChat: (fn) => {
    const h = (_e: IpcRendererEvent, chat: unknown) => {
      if (typeof chat === 'string') {
        fn(chat);
      }
    };
    ipcRenderer.on('open-chat', h);
    return () => { ipcRenderer.removeListener('open-chat', h); };
  },
  saveFile: (path, name) => ipcRenderer.invoke('file:save', String(path), String(name)),
  showSaved: (id) => { ipcRenderer.send('file:show', Number(id)); },

  offlineRead: () => ipcRenderer.invoke('offline:read'),
  offlineWrite: (key, value) => ipcRenderer.invoke('offline:write', String(key), value),
  offlineRemove: (key) => ipcRenderer.invoke('offline:remove', String(key)),
  offlineClear: () => ipcRenderer.invoke('offline:clear'),
};

contextBridge.exposeInMainWorld('mercurius', bridge);
