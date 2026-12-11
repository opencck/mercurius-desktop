// The main process: owns the window, the device key and the links to the agent. The page runs the protocol client of
// mercurius-ui over the texts of JSON-RPC that the links carry; it never sees the key.
// spec: brief/client-app.md#носители-и-возможности (main repository)
// spec: brief/connections.md#клиент-для-рабочего-стола (main repository)
import { app, BrowserWindow, ipcMain, safeStorage, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseInvite, validServerKey } from '@opencck/mercurius-ui/protocol';
import { entranceUrl, httpBase } from './address.js';
import { desktopDial } from './dial.js';
import { fetchImage, putUpload } from './files.js';
import { generateKey } from './identity.js';
import { Keystore, type Account } from './keystore.js';
import { LinkHub } from './links.js';
import { microphoneOnly } from './permissions.js';
import type { AccountView, SignInResult } from '../src/shared/bridge.js';

const MAX_LINE = 2_000;

const here = import.meta.dirname;
const page = join(here, '..', 'dist', 'index.html');
const pageUrl = pathToFileURL(page).href;

let window: BrowserWindow | null = null;
let account: Account | null = null;
/** the one-time code of a new device, spent by its first connection that the agent let in */
let enroll: string | undefined;
let remembered = false;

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

const links = new LinkHub((event) => {
  if (event.kind === 'closed' && event.refused !== null) {
    // a revoked key (401) or one never saved is forgotten; a device refused for another reason (a changed server key
    // or address) keeps its saved key and is dialled again at the next start
    if (event.refused === 401 || !remembered) {
      forget();
    }
  }
  window?.webContents.send('link', event);
});

function forget(): void {
  links.closeAll();
  account = null;
  enroll = undefined;
  remembered = false;
  void onDisk(() => keystore.clear()).catch(() => undefined);
}

/** Only our own page may call the main process. */
function fromPage(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  return event.senderFrame?.url === pageUrl && event.sender === window?.webContents;
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>, refused: R): void {
  ipcMain.handle(channel, (event, ...args) => (fromPage(event) ? fn(...(args as A)) : refused));
}

function listen(channel: string, fn: (...args: unknown[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (fromPage(event)) {
      fn(...args);
    }
  });
}

function urlError(e: unknown): 'insecure' | 'empty' | 'address' {
  const code = e instanceof Error ? e.message : '';
  return code === 'insecure' || code === 'empty' ? code : 'address';
}

handle('account:get', (): AccountView => ({ server: account?.server ?? '', signedIn: account !== null, remembered }), { server: '', signedIn: false, remembered: false });

// spec: brief/client-app.md#вход-в-клиентское-приложение — the `mdc1.` line of the server: the address, the instance
//       key to pin and a one-time code; the device makes its key and registers with the code. Keys of the WebSocket
//       API (`mk_`) no longer sign in: every way ends with a device on /connect/ws.
handle('account:signIn', (line: unknown): SignInResult => {
  if (typeof line !== 'string' || line.length > MAX_LINE) {
    return { ok: false, error: 'code' };
  }
  const invite = parseInvite(line);
  if (invite === null) {
    return { ok: false, error: 'code' };
  }
  try {
    entranceUrl(invite.server);
  } catch (e) {
    return { ok: false, error: urlError(e) };
  }
  // the code is spent on the first connection: without a place to keep the device key it would be lost with it
  if (!keystore.canSave()) {
    return { ok: false, error: 'unsafe' };
  }
  links.closeAll();
  account = { server: invite.server, key: generateKey().privatePem, serverKey: invite.serverKey };
  enroll = invite.code;
  remembered = false;
  return { ok: true, remembered: false, server: invite.server };
}, { ok: false, error: 'code' });

handle('account:signOut', async (): Promise<void> => {
  links.closeAll();
  account = null;
  enroll = undefined;
  remembered = false;
  await onDisk(() => keystore.clear()).catch(() => undefined);
}, undefined);

handle('link:open', (): number => {
  const acc = account;
  if (acc === null) {
    return 0;
  }
  let id = 0;
  const dial = desktopDial({
    privatePem: acc.key,
    serverKey: acc.serverKey,
    enroll: () => enroll,
    onReady: (ready) => {
      links.ready(id, ready.policy);
      if (enroll !== undefined && account === acc) {
        // the agent let the new device in: its code is spent, its key is kept
        enroll = undefined;
        void onDisk(() => keystore.save(acc.server, acc.key, acc.serverKey)).then((saved) => {
          if (account === acc) {
            remembered = saved;
          }
        }, () => undefined);
      }
    },
  });
  id = links.open(dial, entranceUrl(acc.server));
  return id;
}, 0);

listen('link:send', (id, text) => {
  links.send(id, text);
});

listen('link:close', (id) => links.close(id));

handle('file:image', (path: unknown) => (account === null ? null : fetchImage(httpBase(account.server), path)), null);
handle('file:upload', (path: unknown, bytes: unknown) => (account === null ? false : putUpload(httpBase(account.server), path, bytes)), false);

function createWindow(): void {
  window = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    title: 'Mercurius',
    backgroundColor: '#070D18',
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
    links.closeAll();
    window = null;
  });
  // a reload leaves the links of the old page behind: they go with it
  window.webContents.on('did-start-loading', () => links.closeAll());
  void window.loadURL(pageUrl);
}

// Text from the agent never becomes code or navigation: no new windows, no leaving the page, no permissions
// (plan Б50). A link the person confirmed opens in the system browser, and only for http(s).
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
    // spec: brief/client-app.md#голос-в-клиентском-приложении — the microphone, and only it, for the app's own page
    //       (the person still pressed the record button); every other permission and every other page — no
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      callback(wc === window?.webContents && microphoneOnly(permission, details, pageUrl));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) =>
      wc === window?.webContents && microphoneOnly(permission, { requestingUrl: origin, ...details }, pageUrl));
    const saved = await keystore.load();
    if (saved !== null) {
      try {
        entranceUrl(saved.server);
        if (validServerKey(saved.serverKey) && saved.key.startsWith('-----BEGIN')) {
          account = saved;
          remembered = true;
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
