// The main process: owns the window, the key and the connection to the agent. The page gets state and frames only.
// spec: brief/connections.md#клиент-для-рабочего-стола (main repository)
import { app, BrowserWindow, ipcMain, safeStorage, session, shell, type IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { entranceUrl, validKey } from './address.js';
import { Connection } from './connection.js';
import { Keystore } from './keystore.js';
import { wsDial } from './ws-dial.js';
import type { AccountView, ConnectionState, SignInResult } from '../src/shared/bridge.js';
import type { ServerFrame } from '../src/shared/frames.js';

const MAX_TEXT = 100_000;
const MAX_DATA = 1_000;

const here = import.meta.dirname;
const page = join(here, '..', '..', 'dist', 'index.html');
const pageUrl = pathToFileURL(page).href;

let window: BrowserWindow | null = null;
let account: { server: string; key: string } | null = null;
let remembered = false;
let state: ConnectionState = 'idle';
// Frames that come before the page listens (right after connecting, or while the window reopens) wait here.
let pageReady = false;
const backlog: ServerFrame[] = [];
const MAX_BACKLOG = 500;

const keystore = new Keystore(join(app.getPath('userData'), 'account.json'), {
  // On Linux without a keyring Electron falls back to "basic_text": a fixed password, as good as plain text.
  available: () => safeStorage.isEncryptionAvailable()
    && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
});

// Writes and deletes of the account file run one after another: a sign-out during a sign-in leaves no key behind.
let disk: Promise<unknown> = Promise.resolve();
function onDisk<T>(fn: () => Promise<T>): Promise<T> {
  const run = disk.then(fn, fn);
  disk = run.catch(() => undefined);
  return run;
}

function forget(): void {
  connection.stop(false);
  account = null;
  remembered = false;
  void onDisk(() => keystore.clear()).catch(() => undefined);
}

const connection = new Connection(wsDial, {
  state: (next, detail) => {
    state = next;
    if (next === 'refused') {
      // a wrong or revoked key is not kept and not dialled again: the person signs in anew
      forget();
    }
    window?.webContents.send('state', next, detail);
  },
  frame: (frame) => {
    if (pageReady && window !== null) {
      window.webContents.send('frame', frame);
    } else if (backlog.length < MAX_BACKLOG) {
      backlog.push(frame);
    }
  },
}, {
  later: (ms, fn) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
});

/** Only our own page may call the main process. */
function fromPage(event: IpcMainInvokeEvent): boolean {
  return event.senderFrame?.url === pageUrl && event.sender === window?.webContents;
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>, refused: R): void {
  ipcMain.handle(channel, (event, ...args) => (fromPage(event) ? fn(...(args as A)) : refused));
}

handle('page:ready', (): void => {
  pageReady = true;
  for (const frame of backlog.splice(0)) {
    window?.webContents.send('frame', frame);
  }
}, undefined);

handle('account:get', (): AccountView => ({ server: account?.server ?? '', signedIn: account !== null, remembered, state }), { server: '', signedIn: false, remembered: false, state: 'idle' });

handle('account:signIn', async (server: unknown, key: unknown): Promise<SignInResult> => {
  if (typeof server !== 'string' || typeof key !== 'string' || server.length > 2000) {
    return { ok: false, error: 'address' };
  }
  const k = key.trim();
  if (!validKey(k)) {
    return { ok: false, error: 'key' };
  }
  let url: string;
  try {
    url = entranceUrl(server);
  } catch (e) {
    const code = e instanceof Error ? e.message : '';
    return { ok: false, error: code === 'insecure' || code === 'empty' ? code : 'address' };
  }
  account = { server: server.trim(), key: k };
  backlog.length = 0;
  connection.start(url, k);
  remembered = await onDisk(() => keystore.save(server.trim(), k)).catch(() => false);
  return { ok: true, remembered };
}, { ok: false, error: 'address' });

handle('account:signOut', async (): Promise<void> => {
  connection.stop();
  account = null;
  remembered = false;
  backlog.length = 0;
  await onDisk(() => keystore.clear()).catch(() => undefined);
}, undefined);

handle('chat:send', (text: unknown): boolean => typeof text === 'string' && text.trim() !== '' && text.length <= MAX_TEXT && connection.send({ type: 'message', text }), false);

handle('chat:press', (data: unknown, messageId: unknown): boolean =>
  typeof data === 'string' && typeof messageId === 'string' && data.length <= MAX_DATA && messageId.length <= MAX_DATA
  && connection.send({ type: 'callback', data, message_id: messageId }), false);

handle('lists:ask', (what: unknown): boolean => (what === 'projects' || what === 'chats') && connection.send({ type: what }), false);

function createWindow(): void {
  window = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    title: 'Mercurius',
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: true,
    },
  });
  window.on('closed', () => {
    window = null;
    pageReady = false;
  });
  window.webContents.on('did-start-loading', () => { pageReady = false; });
  void window.loadURL(pageUrl);
}

// Text from the agent never becomes code or navigation: no new windows, no leaving the page, no permissions
// (plan Б50). A link the person clicks opens in the system browser, and only for http(s).
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (url !== pageUrl) {
      event.preventDefault();
    }
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window !== null) {
      if (window.isMinimized()) {
        window.restore();
      }
      window.focus();
    }
  });
  app.enableSandbox();
  void app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    const saved = await keystore.load();
    if (saved !== null) {
      try {
        const url = entranceUrl(saved.server);
        if (validKey(saved.key)) {
          account = saved;
          remembered = true;
          connection.start(url, saved.key);
        }
      } catch {
        // a damaged address: the person signs in again
      }
    }
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
