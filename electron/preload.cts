// The only door between the page and the main process: a few calls with plain arguments (contextIsolation, sandbox).
// The texts of the links are passed as they are; the main process checks everything again.
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { Bridge, DesktopPrefsView, LinkEvent, MachineView } from '../src/shared/bridge.js';

let uploadNext = 0;

/**
 * Sends a file the person chose or dropped, from the disk; null — the file is not on the disk (pasted, recorded). Its path
 * is found here and goes to the main process only: the page cannot name one.
 */
function uploadFile(path: string, file: File, sent: (bytes: number) => void): { done: Promise<boolean>; stop: () => void } | null {
  let disk = '';
  try {
    disk = webUtils.getPathForFile(file);
  } catch {
    // not a file of the system
  }
  if (disk === '') {
    return null;
  }
  const id = ++uploadNext;
  const h = (_e: IpcRendererEvent, event: { upload: number; sent: number }): void => {
    if (event.upload === id) {
      sent(event.sent);
    }
  };
  ipcRenderer.on('upload', h);
  return {
    done: (ipcRenderer.invoke('file:uploadDisk', id, String(path), disk, file.size) as Promise<boolean>).finally(() => ipcRenderer.removeListener('upload', h)),
    stop: () => { ipcRenderer.send('file:uploadStop', id); },
  };
}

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
  image: (path, want) => ipcRenderer.invoke('file:image', String(path), want === 'text' ? 'text' : 'media'),
  upload: (path, bytes) => ipcRenderer.invoke('file:upload', String(path), bytes instanceof Uint8Array ? bytes : new Uint8Array()),
  uploadFile,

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
  unread: (n) => { ipcRenderer.send('system:unread', Number(n)); },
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

  openRelease: () => { ipcRenderer.send('update:open'); },
  installRelease: () => { ipcRenderer.send('update:install'); },
  onPrefs: (fn) => {
    const h = (_e: IpcRendererEvent, view: DesktopPrefsView) => fn(view);
    ipcRenderer.on('prefs', h);
    return () => { ipcRenderer.removeListener('prefs', h); };
  },
  localDictationModels: () => ipcRenderer.invoke('dictation:models'),
  localDictationOpen: (model) => ipcRenderer.invoke('dictation:open', String(model)),
  localDictationSend: (pcm) => ipcRenderer.invoke('dictation:send', String(pcm)),
  localDictationClose: () => ipcRenderer.invoke('dictation:close'),
  localDictationCancel: () => ipcRenderer.send('dictation:cancel'),
  onLocalDictationModels: (fn) => {
    const h = (): void => fn();
    ipcRenderer.on('dictation-models', h);
    return () => ipcRenderer.removeListener('dictation-models', h);
  },
  machine: () => ipcRenderer.invoke('machine:get'),
  onMachine: (fn) => {
    const h = (_e: IpcRendererEvent, view: MachineView) => fn(view);
    ipcRenderer.on('machine', h);
    return () => { ipcRenderer.removeListener('machine', h); };
  },
  machinePlatform: () => ipcRenderer.invoke('machine:platform'),
  machineJoin: (server, serverKey, code) => ipcRenderer.invoke('machine:join', String(server), String(serverKey), String(code)),
  machineEnable: (on) => ipcRenderer.invoke('machine:enable', on === true),
  machinePause: (on) => { ipcRenderer.send('machine:pause', on === true); },
  machineScreenOff: () => { ipcRenderer.send('machine:screenOff'); },
  machineAudioOff: () => { ipcRenderer.send('machine:audioOff'); },
  machineForget: () => ipcRenderer.invoke('machine:forget'),
  machineChange: (change) => ipcRenderer.invoke('machine:change', JSON.parse(JSON.stringify(change)) as unknown),

  edit: (command) => { ipcRenderer.send('edit:command', String(command)); },
  replaceMisspelling: (word) => { ipcRenderer.send('edit:replace', String(word)); },
  copyImage: () => { ipcRenderer.send('edit:copyImage'); },
  onSpelling: (fn) => {
    const h = (_e: IpcRendererEvent, s: unknown) => {
      if (typeof s === 'object' && s !== null && typeof (s as { word?: unknown }).word === 'string' && Array.isArray((s as { suggestions?: unknown }).suggestions)) {
        fn(s as { word: string; suggestions: string[] });
      }
    };
    ipcRenderer.on('spelling', h);
    return () => { ipcRenderer.removeListener('spelling', h); };
  },

  offlineRead: () => ipcRenderer.invoke('offline:read'),
  offlineWrite: (key, value) => ipcRenderer.invoke('offline:write', String(key), value),
  offlineRemove: (key) => ipcRenderer.invoke('offline:remove', String(key)),
  offlineClear: () => ipcRenderer.invoke('offline:clear'),

  windowOpen: (id, at, place) => ipcRenderer.invoke('windows:open', String(id), at === null ? null : { x: Number(at.x), y: Number(at.y) }, JSON.parse(JSON.stringify(place ?? null)) as unknown),
  viewerOpen: (id) => ipcRenderer.invoke('viewers:open', String(id)) as Promise<boolean>,
  windowFocus: (id) => { ipcRenderer.send('windows:focus', String(id)); },
  windowClose: () => { ipcRenderer.send('windows:close'); },
  windowPointer: () => ipcRenderer.invoke('windows:pointer'),
  windowPlace: () => ipcRenderer.invoke('windows:place'),
  windowSetPlace: (place) => { ipcRenderer.send('windows:setPlace', JSON.parse(JSON.stringify(place ?? null)) as unknown); },
  windowCloseOther: (id) => { ipcRenderer.send('windows:closeOther', String(id)); },
  onWindowClosed: (fn) => {
    const h = (_e: IpcRendererEvent, id: unknown): void => {
      if (typeof id === 'string') {
        fn(id);
      }
    };
    ipcRenderer.on('window-closed', h);
    return () => { ipcRenderer.removeListener('window-closed', h); };
  },
  onWindowMoved: (fn) => {
    const h = (): void => fn();
    ipcRenderer.on('window-moved', h);
    return () => { ipcRenderer.removeListener('window-moved', h); };
  },
};

contextBridge.exposeInMainWorld('mercurius', bridge);
