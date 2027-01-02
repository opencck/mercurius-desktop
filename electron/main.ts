// The main process: owns the window, the device keys of the agents of this computer and the links to the agent shown
// now; the tray, notifications, starting with the system, the shortcut, saving files of the agent, and the chats kept
// for work without the network. The page runs the protocol client of mercurius-ui over the texts of JSON-RPC that the
// links carry; it never sees a key or names a path on the disk.
// spec: brief/client-app.md#носители-и-возможности (main repository)
// spec: brief/connections.md#клиент-для-рабочего-стола (main repository)
import {
  app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, protocol, safeStorage, screen, session, shell, Tray,
  type IpcMainEvent, type IpcMainInvokeEvent,
} from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodePlace, parseInvite, validServerKey, type WindowPlace } from '@opencck/mercurius-ui/protocol';
import { Accounts, MAX_AGENTS, newAgentId, viewOf, type Agent, type AgentsState } from './accounts.js';
import { entranceUrl, httpBase } from './address.js';
import { desktopDial } from './dial.js';
import { fetchImage, MEDIA_SCHEME, putFromDisk, putUpload, saveFile, streamMedia } from './files.js';
import { generateKey } from './identity.js';
import type { Cipher } from './keystore.js';
import { LinkHub } from './links.js';
import { loginFetch } from './login.js';
import { OfflineFiles } from './offline-store.js';
import { changed, Machine, widens, type StripNotice } from './machine.js';
import { countOf, goingOf, withDot, type Going } from './tray-badge.js';
import { LocalDictation } from './dictation.js';
import updater from 'electron-updater';
import { EVERY, latest, macDownload, newer, sameRelease, updateWay, type Release, type UpdateWay } from './update.js';
import { pageMay } from './permissions.js';
import { EditGate, isEditCommand, spellingOf } from './edit.js';
import { isPagePref, loadPrefs, placeOf, savePrefs, type Prefs } from './prefs.js';
import { boundsAtPoint, boundsOfPlace, MIN_HEIGHT, MIN_WIDTH, over, placeOfBounds, type Rect, VIEWER_SIZE, viewerBounds } from './window-place.js';
import type { AccountView, AgentsView, DesktopPrefsView, MachineChange, MachineView, SaveResult, SignInResult } from '../src/shared/bridge.js';

const MAX_LINE = 2_000;
/** the shortcut of the system that calls the window */
export const SHORTCUT = 'CommandOrControl+Alt+M';
/** started by the system with the person's session: in the tray, the window hidden */
const HIDDEN = '--hidden';
const CHAT = /^(ws|tg|slack):[A-Za-z0-9:_.-]{1,150}$/;
const AGENT_ID = /^[a-z0-9]{8,32}$/;
/** at most one notification of the system this often */
const NOTICE_EVERY = 1500;

const here = import.meta.dirname;
const page = join(here, '..', 'dist', 'index.html');
const pageUrl = pathToFileURL(page).href;
// in an installed app next to the resources (extraResources), in development in the folder of the repository
const icon = [join(process.resourcesPath ?? '', 'icon.png'), join(here, '..', 'resources', 'icon.png')].find(p => existsSync(p)) ?? join(here, '..', 'resources', 'icon.png');
const userData = app.getPath('userData');

/** the first window of the app */
let window: BrowserWindow | null = null;
/**
 * A page of the app: a window of the system with its own links to the agent and its own menu of the right button. The
 * first window is `main`; the others are windows of the member the page opened (a tab dragged out, a menu).
 * spec: brief/client-app.md#окна-приложения (main repository)
 * ref: references/hermes-agent/apps/desktop/electron/main.ts@e96221fa:L11948-L12080 (sessionWindows) — a registry of
 *      the windows of the app by their id, opening one again brings it forward, each with the page of the app
 */
type Page = { win: BrowserWindow; id: string; links: LinkHub; edit: EditGate };
/** the pages by the id of their webContents */
const pages = new Map<number, Page>();
/** windows a page closed itself (its last tab left): their closing is not the closing of the app */
const letGo = new WeakSet<BrowserWindow>();
/** the page whose call the main process serves now: read at the start of a handler */
let caller: Page | null = null;
const WINDOW_ID = /^[a-z0-9-]{1,32}$/;
const MAX_WINDOWS = 16;
/** Tells every page of the app. */
function send(channel: string, ...args: unknown[]): void {
  for (const p of pages.values()) {
    if (!p.win.isDestroyed()) {
      p.win.webContents.send(channel, ...args);
    }
  }
}
/** The window a dialog belongs to: the page in front, else the first window. */
function owner(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  return focused !== null && [...pages.values()].some(p => p.win === focused) ? focused : window;
}
let tray: Tray | null = null;
let quitting = false;
/** the agents saved on this computer */
let agents: AgentsState = { items: [], current: null };
/** the agent shown now; a new one is not in `agents` until the agent let its device in */
let account: Agent | null = null;
/** the one-time code of a new device, spent by its first connection that the agent let in */
let enroll: string | undefined;
let remembered = false;
/** the key made for a sign-in through the bot, until the bot gives its code */
let pendingKey: { server: string; privatePem: string } | null = null;
let offline: OfflineFiles | null = null;
let prefs: Prefs;
/** files saved in this run: the page asks to show one by its number, never by a path */
const saved = new Map<number, string>();
let savedNext = 0;

const cipher: Cipher = {
  // On Linux without a keyring Electron falls back to "basic_text": a fixed password, as good as plain text.
  available: () => safeStorage.isEncryptionAvailable()
    && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
};
const accounts = new Accounts(join(userData, 'agents.json'), join(userData, 'account.json'), cipher);
const prefsFile = join(userData, 'prefs.json');
const offlineRoot = join(userData, 'offline');

// --- the access of the agent to this computer: the bundled machine client, its own folder
// spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента
const connectName = process.platform === 'win32' ? 'mercurius-connect.exe' : 'mercurius-connect';
const connectBinary = [join(process.resourcesPath ?? '', 'bin', connectName), join(here, '..', 'resources', 'bin', process.arch, connectName)].find(p => existsSync(p)) ?? null;
// --- local dictation: the companion mercurius-tinyasr and its model, both from the installer
// spec: brief/client-app.md#локальная-диктовка
const tinyasrName = process.platform === 'win32' ? 'mercurius-tinyasr.exe' : 'mercurius-tinyasr';
const tinyasrBinary = [join(process.resourcesPath ?? '', 'bin', tinyasrName), join(here, '..', 'resources', 'bin', process.arch, tinyasrName)].find(p => existsSync(p)) ?? null;
const tinyasrModels = [join(process.resourcesPath ?? '', 'tinyasr'), join(here, '..', 'resources', 'tinyasr')].find(p => existsSync(p)) ?? join(here, '..', 'resources', 'tinyasr');
const dictation = new LocalDictation({
  binary: tinyasrBinary,
  models: tinyasrModels,
  // a process of the app, listed among its processes, with no window
  spawn: (file, args) => spawn(file, args, { stdio: 'pipe', windowsHide: true }),
  lang: () => app.getLocale(),
  later: (ms, fn) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
  changed: () => send('dictation-models'),
});
let overlay: BrowserWindow | null = null;
const machine = new Machine({
  binary: connectBinary,
  home: join(userData, 'connect'),
  // never the folder the app happened to start in (`/` from Finder, System32 at autostart)
  defaultDir: homedir(),
  // a visible child: its own window on no system, but it is listed among the processes and stops with the app
  spawn: (file, args, env) => spawn(file, args, { stdio: 'pipe', windowsHide: true, env: { ...process.env, ...env } }),
  changed: (view) => {
    send('machine', view);
    updateTray();
  },
  strip: notice => showOverlay(stripText(notice)),
  liveIsNew: () => tellLiveIsNew(),
  later: (ms, fn) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
});

/** the strip hides by itself after this; the dot on the icon of the tray stays while something goes out */
const STRIP_FOR = 5000;

/** What the strip says of a start (or of the end of a view of a person). */
function stripText(n: StripNotice): string {
  const r = ru();
  if (n.by === 'agent') {
    return n.screen ? (r ? 'Агент Mercurius работает с экраном' : 'The Mercurius agent is using the screen')
      : (r ? 'Агент Mercurius записывает микрофон' : 'The Mercurius agent is recording the microphone');
  }
  const what = n.screen && n.sound ? (r ? 'смотрит экран и слушает звук' : 'sees the screen and hears the sound')
    : n.screen ? (r ? 'смотрит экран' : 'sees the screen')
      : n.sound ? (r ? 'слушает звук' : 'hears the sound')
        : (r ? 'больше не смотрит' : 'no longer watches');
  return `${n.name}: ${what}`;
}

/**
 * A strip over the screen when the agent or a person starts to see the screen or hear the sound: it comes for a few
 * seconds and goes by itself (decision of the owner of the agent). It takes no clicks; stopping is in the window and
 * the tray.
 *
 * spec: brief/connections.md#живой-экран-и-звук (main repository)
 */
let overlayTimer: ReturnType<typeof setTimeout> | null = null;
function showOverlay(text: string): void {
  overlay?.close();
  overlay = null;
  if (overlayTimer !== null) {
    clearTimeout(overlayTimer);
  }
  const area = screen.getPrimaryDisplay().workArea;
  overlay = new BrowserWindow({
    x: area.x + Math.round(area.width / 2) - 210, y: area.y + 8, width: 420, height: 36,
    frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  });
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  void overlay.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    `<body style="margin:0;font:600 14px system-ui;color:#fff;background:#c2410c;border-radius:8px;display:flex;align-items:center;justify-content:center;height:36px;white-space:nowrap;overflow:hidden">● ${escaped(text)}</body>`,
  ));
  const strip = overlay;
  strip.once('ready-to-show', () => strip.showInactive());
  strip.on('closed', () => {
    if (overlay === strip) {
      overlay = null;
    }
  });
  overlayTimer = setTimeout(() => {
    overlayTimer = null;
    strip.close();
  }, STRIP_FOR);
}

/** The name of a person comes from the server: text, never markup. */
const escaped = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** An update brought the live screen and sound to a computer already joined: the person hears it once. */
function tellLiveIsNew(): void {
  if (Notification.isSupported()) {
    const n = new Notification({
      title: 'Mercurius',
      body: ru() ? 'Теперь экран и звук этого компьютера можно смотреть и слушать вживую — тем, кому разрешает агент. Выключить: «Этот компьютер».'
        : 'The screen and the sound of this computer can now be seen and heard live by people the agent allows. Turn it off in «This computer».',
    });
    n.on('click', bringBack);
    n.show();
  }
}

const ru = (): boolean => app.getLocale().startsWith('ru');

/** Asks the person in a dialog of the main process; true — they agreed. */
async function confirm(message: string, detail: string): Promise<boolean> {
  const options = {
    type: 'warning' as const, buttons: ru() ? ['Разрешить', 'Отмена'] : ['Allow', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    title: 'Mercurius', message, detail,
  };
  const parent = owner();
  const r = parent === null ? await dialog.showMessageBox(options) : await dialog.showMessageBox(parent, options);
  return r.response === 0;
}

async function pickFolder(): Promise<string | null> {
  const options = { properties: ['openDirectory' as const, 'createDirectory' as const] };
  const parent = owner();
  const r = parent === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(parent, options);
  return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]!;
}
/** one store per agent for the whole run: its writes and its wipe are in one queue, so a wipe is never undone */
const stores = new Map<string, OfflineFiles>();
/** The store of an agent; the id is one the main process made (a folder name of a fixed form, never a path). */
function offlineOf(id: string): OfflineFiles {
  if (!AGENT_ID.test(id)) {
    throw new Error('agent id');
  }
  let store = stores.get(id);
  if (store === undefined) {
    store = new OfflineFiles(join(offlineRoot, id), cipher);
    stores.set(id, store);
  }
  return store;
}

// Writes and deletes of the files of the agents run one after another: a sign-out during a sign-in leaves no key.
let disk: Promise<unknown> = Promise.resolve();
function onDisk<T>(fn: () => Promise<T>): Promise<T> {
  const run = disk.then(fn, fn);
  disk = run.catch(() => undefined);
  return run;
}

/** The links of a page: its events go to that page only. */
function linksOf(contents: Electron.WebContents): LinkHub {
  return new LinkHub((event) => {
    if (event.kind === 'closed' && event.refused !== null) {
      // a revoked key (401) or one never saved is forgotten; a device refused for another reason (a changed server key
      // or address) keeps its saved key and is dialled again at the next start
      if ((event.refused === 401 || !remembered) && account !== null) {
        void forgetAgent(account.id);
      }
    }
    if (!contents.isDestroyed()) {
      contents.send('link', event);
    }
  });
}

/**
 * Shows an agent of the list (or none): the links of the one before close, its kept chats stay on the disk. The other
 * windows were windows of that agent: they close, the first window brings up those of the new one.
 */
function show(agent: Agent | null): void {
  for (const p of [...pages.values()]) {
    p.links.closeAll();
    if (p.id !== 'main') {
      letGo.add(p.win);
      p.win.close();
    }
  }
  account = agent;
  enroll = undefined;
  pendingKey = null;
  remembered = agent !== null;
  offline = agent === null || !cipher.available() ? null : offlineOf(agent.id);
}

/** Forgets an agent on this computer: its key, what was kept of its chats; the next one of the list is shown. */
async function forgetAgent(id: unknown): Promise<void> {
  // only an agent this computer knows: an id from the page is never a path
  if (typeof id !== 'string' || !AGENT_ID.test(id) || (account?.id !== id && !agents.items.some(a => a.id === id))) {
    return;
  }
  if (account?.id === id) {
    show(null);
  }
  const gone = offlineOf(id);
  stores.delete(id);
  await gone.clear().catch(() => undefined);
  agents = { items: agents.items.filter(a => a.id !== id), current: agents.current === id ? null : agents.current };
  agents.current ??= agents.items[0]?.id ?? null;
  await onDisk(async () => {
    if (agents.items.length === 0) {
      await accounts.clear();
    } else {
      await accounts.save(agents);
    }
  }).catch(() => undefined);
  updateTray();
}

/** Starts a new device of an agent with a code: shown at once, saved once the agent lets it in. */
function startDevice(server: string, privatePem: string, serverKey: string, code: string): SignInResult {
  // a device left half-enrolled before is forgotten with its kept chats
  if (account !== null && !remembered) {
    void offlineOf(account.id).clear().catch(() => undefined);
  }
  show(null);
  account = { id: newAgentId(), title: '', server, key: privatePem, serverKey };
  enroll = code;
  remembered = false;
  offline = cipher.available() ? offlineOf(account.id) : null;
  return { ok: true, remembered: false, server };
}

/** Only our own page may call the main process: in one of the windows of the app, at its address. */
function fromPage(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  return (event.senderFrame?.url ?? '').split('?')[0] === pageUrl && pages.has(event.sender.id);
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>, refused: R): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromPage(event)) {
      return refused;
    }
    caller = pages.get(event.sender.id) ?? null;
    try {
      return fn(...(args as A));
    } finally {
      caller = null;
    }
  });
}

function listen(channel: string, fn: (...args: unknown[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (fromPage(event)) {
      caller = pages.get(event.sender.id) ?? null;
      try {
        fn(...args);
      } finally {
        caller = null;
      }
    }
  });
}

function urlError(e: unknown): 'insecure' | 'empty' | 'address' {
  const code = e instanceof Error ? e.message : '';
  return code === 'insecure' || code === 'empty' ? code : 'address';
}

// the answers wait for the writes on their way: a device the agent just let in is saved before it is reported
handle('account:get', async (): Promise<AccountView> => {
  await disk;
  return { server: account?.server ?? '', signedIn: account !== null, remembered };
}, { server: '', signedIn: false, remembered: false });

// spec: brief/client-app.md#вход-в-клиентское-приложение — the `mdc1.` line of the server: the address, the instance
//       key to pin and a one-time code; the device makes its key and registers with the code.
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
  if (!accounts.canSave()) {
    return { ok: false, error: 'unsafe' };
  }
  return startDevice(invite.server, generateKey().privatePem, invite.serverKey, invite.code);
}, { ok: false, error: 'code' });

handle('account:signOut', async (): Promise<void> => {
  if (account !== null) {
    await forgetAgent(account.id);
  }
}, undefined);

handle('agents:get', async (): Promise<AgentsView> => {
  await disk;
  return { items: agents.items.map(viewOf), current: account?.id ?? null };
}, { items: [], current: null });
async function selectAgent(id: unknown): Promise<boolean> {
  const agent = agents.items.find(a => a.id === id);
  if (agent === undefined) {
    return false;
  }
  show(agent);
  agents = { ...agents, current: agent.id };
  await onDisk(() => accounts.save(agents)).catch(() => undefined);
  updateTray();
  return true;
}
handle('agents:select', selectAgent, false);
handle('agents:add', (): void => show(null), undefined);
handle('agents:forget', (id: unknown): Promise<void> => forgetAgent(id), undefined);

// spec: brief/client-app.md#вход-в-клиентское-приложение — the desktop signs in through the bot (link and QR); the key
//       is made here and only its public half goes to the page and the agent
handle('login:newKey', (server: unknown) => {
  if (typeof server !== 'string') {
    return { error: 'address' as const };
  }
  try {
    entranceUrl(server);
  } catch (e) {
    return { error: urlError(e) };
  }
  if (!accounts.canSave()) {
    return { error: 'unsafe' as const };
  }
  const key = generateKey();
  pendingKey = { server, privatePem: key.privatePem };
  return { publicPem: key.publicPem };
}, { error: 'address' as const });
// the ways are asked before a key is made; the start and the poll only for the address of the sign-in in progress
handle('login:fetch', (server: unknown, path: unknown, body: unknown) =>
  (path === '/web/login/ways' || (pendingKey !== null && server === pendingKey.server) ? loginFetch(server, path, body) : { status: 0, body: '' }),
{ status: 0, body: '' });
handle('login:enroll', (server: unknown, code: unknown, serverKey: unknown): SignInResult => {
  const key = pendingKey;
  if (key === null || server !== key.server || typeof code !== 'string' || code === '' || code.length > 256 || typeof serverKey !== 'string' || !validServerKey(serverKey)) {
    return { ok: false, error: 'code' };
  }
  pendingKey = null;
  return startDevice(key.server, key.privatePem, serverKey, code);
}, { ok: false, error: 'code' });

handle('link:open', (): number => {
  const acc = account;
  const links = caller?.links;
  if (acc === null || links === undefined) {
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
        // the agent let the new device in: its code is spent, its key is kept with the other agents
        enroll = undefined;
        // the same agent signed in again replaces its old device on this computer; past the bound the oldest goes
        const replaced = agents.items.filter(a => a.id !== acc.id && a.server === acc.server);
        const kept = [...agents.items.filter(a => a.id !== acc.id && a.server !== acc.server), acc];
        const dropped = [...replaced, ...kept.slice(0, Math.max(0, kept.length - MAX_AGENTS))];
        agents = { items: kept.slice(-MAX_AGENTS), current: acc.id };
        for (const old of dropped) {
          stores.delete(old.id);
          void new OfflineFiles(join(offlineRoot, old.id), cipher).clear().catch(() => undefined);
        }
        void onDisk(() => accounts.save(agents)).then((ok) => {
          if (account === acc) {
            remembered = ok;
          }
          updateTray();
        }, () => undefined);
      }
    },
  });
  id = links.open(dial, entranceUrl(acc.server));
  return id;
}, 0);

listen('link:send', (id, text) => {
  caller?.links.send(id, text);
});

listen('link:close', (id) => caller?.links.close(id));

handle('file:image', (path: unknown, want: unknown) => (account === null ? null : fetchImage(httpBase(account.server), path, want)), null);
handle('file:upload', (path: unknown, bytes: unknown) => (account === null ? false : putUpload(httpBase(account.server), path, bytes)), false);

// spec: brief/client-app.md#большие-файлы-чатов — a file of any size goes from the disk; the path is found by the preload from
//       the file the person chose or dropped, the page itself never names one
const uploads = new Map<number, AbortController>();
handle('file:uploadDisk', async (id: unknown, path: unknown, disk: unknown, size: unknown): Promise<boolean> => {
  const acc = account;
  if (acc === null || typeof id !== 'number' || uploads.has(id)) {
    return false;
  }
  const stop = new AbortController();
  uploads.set(id, stop);
  const to = caller?.win.webContents;
  let told = 0;
  try {
    return await putFromDisk(httpBase(acc.server), path, disk, size, (sent) => {
      const now = Date.now();
      if (now - told > 200) {
        told = now;
        if (to !== undefined && !to.isDestroyed()) {
          to.send('upload', { upload: id, sent });
        }
      }
    }, stop.signal);
  } finally {
    uploads.delete(id);
  }
}, false);
listen('file:uploadStop', (id) => {
  if (typeof id === 'number') {
    uploads.get(id)?.abort();
  }
});

// spec: brief/client-app.md#носители-и-возможности — a file of the agent is saved where the person chose in the dialog
handle('file:save', async (path: unknown, name: unknown): Promise<SaveResult> => {
  const acc = account;
  const parent = caller?.win ?? window;
  if (acc === null || parent === null) {
    return { saved: false, cancelled: false };
  }
  const got = await saveFile(
    httpBase(acc.server), path, name,
    async (suggested) => {
      const r = await dialog.showSaveDialog(parent, { defaultPath: join(app.getPath('downloads'), suggested) });
      return r.canceled || r.filePath === undefined || r.filePath === '' ? null : r.filePath;
    },
    async (target, parts) => {
      // a download that breaks leaves nothing behind and does not spoil the file it was to replace
      const part = target + '.part';
      try {
        await writeFile(part, parts);
        await rename(part, target);
      } catch (e) {
        await rm(part, { force: true });
        throw e;
      }
      // a file from the internet keeps the mark of where it came from: Windows warns before running it
      if (process.platform === 'win32') {
        await writeFile(target + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => undefined);
      }
    },
  );
  if (!got.saved) {
    return got;
  }
  const id = ++savedNext;
  saved.set(id, got.target);
  return { saved: true, id, name: got.target.split(/[\\/]/).pop() ?? '' };
}, { saved: false, cancelled: false });
listen('file:show', (id) => {
  const target = typeof id === 'number' ? saved.get(id) : undefined;
  if (target !== undefined) {
    shell.showItemInFolder(target);
  }
});

handle('dictation:models', () => dictation.models(), []);
handle('dictation:open', (model: unknown) => (typeof model === 'string' ? dictation.open(model) : false), false);
handle('dictation:send', (pcm: unknown) => (typeof pcm === 'string' ? dictation.send(pcm) : null), null);
handle('dictation:close', () => dictation.close(), null);
listen('dictation:cancel', () => dictation.cancel());

handle('machine:get', (): MachineView => machine.view(), null as unknown as MachineView);
handle('machine:platform', () => ({
  // the names of the agent: windows, linux, macos
  os: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : process.platform,
  arch: process.arch === 'x64' ? 'amd64' : process.arch,
}), { os: '', arch: '' });

// spec: brief/connections.md#регистрация-машины — the person sees the address and the key of the agent and what will be
//       allowed before the client joins: the code came from the page, the decision is the person's, in this dialog
handle('machine:join', async (server: unknown, serverKey: unknown, code: unknown): Promise<boolean> => {
  if (typeof server !== 'string' || typeof serverKey !== 'string' || typeof code !== 'string' || !/^SHA256:[0-9a-f]{64}$/.test(serverKey)
    || code === '' || code.length > 256 || account === null || connectBinary === null) {
    return false;
  }
  try {
    // only the agent this window is signed in to
    if (httpBase(server) !== httpBase(account.server) || serverKey !== account.serverKey) {
      return false;
    }
  } catch {
    return false;
  }
  const p = machine.currentPolicy();
  const allowed = [
    `${ru() ? 'рабочая папка' : 'folder of work'}: ${machine.view().dir ?? ''}`,
    `shells: ${p.shells.length === 0 ? (ru() ? 'все' : 'all') : p.shells.join(', ')}`,
    `files: ${p.files.length === 0 ? (ru() ? 'домашняя папка' : 'home folder') : p.files.join(', ')}`,
    `network: ${p.network.length === 0 ? (ru() ? 'нет' : 'none') : p.network.join(', ')}`,
    `screen: ${machine.screenOn() ? 'on' : 'off'}`,
    `microphone: ${machine.audioOn() ? 'on' : 'off'}`,
    `${ru() ? 'скиллы папок (.mercurius/skills)' : 'skills of the folders (.mercurius/skills)'}: ${machine.skillsOn() ? 'on' : 'off'}`,
    `${ru() ? 'MCP папок (.mcp.json — запуск программ)' : 'MCP of the folders (.mcp.json — programs run)'}: ${machine.mcpOn() ? 'on' : 'off'}`,
    `${ru() ? 'людям вживую — экран, микрофон, звук системы' : 'live for people — screen, microphone, sound of the system'}: ${[machine.live().watch, machine.live().listen, machine.live().system].map(on => (on ? 'on' : 'off')).join(', ')}`,
  ].join('\n');
  const ok = await confirm(
    ru() ? 'Дать агенту доступ к этому компьютеру?' : 'Give the agent access to this computer?',
    `${server}\n${serverKey}\n\n${allowed}`,
  );
  if (ok) {
    await machine.join(server, serverKey, code);
  }
  return ok;
}, false);
// switching the access off and pausing need no question; switching it on again and resuming do
handle('machine:enable', async (on: unknown): Promise<void> => {
  if (on !== true) {
    return machine.setEnabled(false);
  }
  if (await confirm(ru() ? 'Снова дать агенту доступ к этому компьютеру?' : 'Give the agent access to this computer again?', machine.view().dir ?? '')) {
    await machine.setEnabled(true);
  }
}, undefined);
listen('machine:pause', (on) => {
  if (on !== false) {
    machine.pause(true);
    return;
  }
  void confirm(ru() ? 'Продолжить работу агента на этом компьютере?' : 'Let the agent go on working on this computer?', machine.view().dir ?? '')
    .then((ok) => {
      if (ok) {
        machine.pause(false);
      }
    });
});
listen('machine:screenOff', () => machine.screenOff());
listen('machine:audioOff', () => machine.audioOff());
handle('machine:forget', () => machine.forget(), undefined);

// spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента — the page has no method that widens the policy by
//       itself: every change that gives more is applied only after the dialog of the main process names it exactly
handle('machine:change', async (raw: unknown): Promise<MachineView | null> => {
  const change = raw as MachineChange;
  if (typeof raw !== 'object' || raw === null || typeof (raw as { op?: unknown }).op !== 'string') {
    return null;
  }
  const picks = change.op === 'addFolder' || change.op === 'workDir' || change.op === 'projectFolder';
  const folder = picks ? await pickFolder() : null;
  if (picks && folder === null) {
    return null;
  }
  const now = { policy: machine.currentPolicy(), screen: machine.screenOn(), audio: machine.audioOn(), skills: machine.skillsOn(), mcp: machine.mcpOn(), dir: machine.view().dir, ...machine.live() };
  let next;
  try {
    next = changed(now, change, folder);
  } catch {
    return null;
  }
  if (next === null) {
    return null;
  }
  const more = widens(now.policy, next.policy, now.screen, next.screen, now.audio, next.audio, now.skills, next.skills, now.mcp, next.mcp, now, next) || next.dir !== now.dir;
  if (more && !(await confirm(ru() ? 'Расширить доступ агента к этому компьютеру?' : 'Give the agent more access to this computer?', next.what))) {
    return null;
  }
  await machine.apply(next.policy, next.screen, next.dir, next.audio, next.skills, next.mcp, { watch: next.watch, listen: next.listen, system: next.system });
  return machine.view();
}, null);

// spec: brief/client-app.md#работа-без-сети — the chats of the agent shown now, encrypted by the system
handle('offline:read', async (): Promise<[string, unknown][]> => (offline === null ? [] : [...(await offline.readAll()).entries()]), []);
handle('offline:write', (key: unknown, value: unknown) => (offline === null || typeof key !== 'string' ? undefined : offline.write(key, value)), undefined);
handle('offline:remove', (key: unknown) => (offline === null || typeof key !== 'string' ? undefined : offline.remove(key)), undefined);
handle('offline:clear', () => offline?.clear(), undefined);

// --- the system: settings, tray, shortcut, autostart, notifications

const autostartAvailable = (): boolean => process.platform === 'win32' || process.platform === 'darwin';

function prefsView(): DesktopPrefsView {
  return {
    closeToTray: prefs.closeToTray, autostart: prefs.autostart, shortcut: prefs.shortcut, notifications: prefs.notifications, updates: prefs.updates,
    available: {
      tray: tray !== null, autostart: autostartAvailable(), shortcut: true, notifications: Notification.isSupported(), encrypted: cipher.available(),
      // a build from the folder of the repository has no release to compare with
      updates: app.isPackaged,
    },
    version: app.getVersion(),
    newer: release?.version ?? null,
    install: updateWayHere() === 'install',
    installing,
  };
}

/** The settings and the state of an update changed: the page shows them again. */
function pushPrefs(): void {
  send('prefs', prefsView());
}

// --- a newer version: asked of the releases once a day, offered in the settings, the tray and a notification; installed
// only when the person says so
// spec: brief/client-app.md#выпуск-клиента-для-рабочего-стола
let release: Release | null = null;
/** the download of the agreed version: its percent, or failed; null — none */
let installing: number | 'failed' | null = null;
let releaseTimer: ReturnType<typeof setInterval> | null = null;

async function checkRelease(): Promise<void> {
  if (!prefs.updates || !app.isPackaged) {
    return;
  }
  const found = await latest();
  const offered = found !== null && newer(app.getVersion(), found.version) ? found : null;
  if (offered?.version !== release?.version) {
    release = offered;
    updateTray();
    if (offered !== null && prefs.notifications && Notification.isSupported()) {
      const notice = new Notification({
        title: 'Mercurius',
        body: (ru() ? 'Вышла версия ' : 'Version ') + offered.version + (ru() ? ' — нажмите, чтобы обновить.' : ' is out: click to update.'),
        icon,
      });
      notice.on('click', () => void installRelease());
      notice.show();
    }
    pushPrefs();
  }
}

function watchReleases(): void {
  if (releaseTimer !== null) {
    clearInterval(releaseTimer);
    releaseTimer = null;
  }
  if (prefs.updates && app.isPackaged) {
    void checkRelease();
    releaseTimer = setInterval(() => void checkRelease(), EVERY);
  } else {
    release = null;
  }
}

/**
 * The page of the release, built from its tag: the person downloads and installs it themselves. On macOS — the image
 * of this processor at once: of the two on the page, an Intel one on Apple Silicon runs under Rosetta and drags.
 */
function openRelease(): void {
  if (release !== null) {
    const image = process.platform === 'darwin' ? macDownload(release.version, process.arch, app.runningUnderARM64Translation) : null;
    void shell.openExternal(image ?? release.url);
  }
}

/** An Intel build started on Apple Silicon runs under Rosetta and drags: the person is told and offered the right one. */
async function warnTranslated(): Promise<void> {
  if (process.platform !== 'darwin' || !app.runningUnderARM64Translation || !app.isPackaged) {
    return;
  }
  const image = macDownload('v' + app.getVersion(), 'arm64', true);
  const r = await dialog.showMessageBox({
    type: 'warning', noLink: true, defaultId: 0, cancelId: 1, title: 'Mercurius',
    buttons: ru() ? ['Скачать для Apple Silicon', 'Позже'] : ['Download for Apple Silicon', 'Later'],
    message: ru() ? 'Установлена версия для Intel' : 'The Intel version is installed',
    detail: ru()
      ? 'На этом Mac с процессором Apple она работает через Rosetta и заметно тормозит. Скачайте образ arm64 и установите его поверх.'
      : 'On this Mac with an Apple processor it runs through Rosetta and is noticeably slow. Download the arm64 image and install it over this one.',
  });
  if (r.response === 0 && image !== null) {
    void shell.openExternal(image);
  }
}
listen('update:open', () => openRelease());
listen('update:install', () => void installRelease());

/** The build of the deb marks itself in resources/package-type; the AppImage is named by its environment. */
function updateWayHere(): UpdateWay {
  if (!app.isPackaged) {
    return 'page';
  }
  let packageType: string | null = null;
  try {
    packageType = readFileSync(join(process.resourcesPath, 'package-type'), 'utf8').trim();
  } catch {
    // not a package of the system
  }
  return updateWay(process.platform, process.env, packageType);
}

/**
 * The offered version, installed when the person agrees: the updater asks the releases of the repository fixed in the
 * build, takes only the version offered, downloads it and checks its SHA-512 from the release, then the app ends the
 * access to this computer and restarts into the new version. Where the updater cannot install, the page opens.
 */
async function installRelease(): Promise<void> {
  const offered = release;
  if (offered === null || typeof installing === 'number') {
    return;
  }
  if (updateWayHere() === 'page') {
    openRelease();
    return;
  }
  bringBack();
  const options = {
    type: 'question' as const,
    buttons: ru() ? ['Обновить и перезапустить', 'Позже'] : ['Update and restart', 'Later'], defaultId: 0, cancelId: 1, noLink: true,
    title: 'Mercurius',
    message: (ru() ? 'Установить версию ' : 'Install version ') + offered.version + '?',
    detail: ru()
      ? 'Приложение скачает её из выпусков GitHub, проверит и перезапустится. Доступ агента к этому компьютеру прервётся на время перезапуска.'
      : 'The app downloads it from the releases on GitHub, checks it and restarts. The access of the agent to this computer stops while it restarts.',
  };
  const parent = owner();
  const answer = parent === null ? await dialog.showMessageBox(options) : await dialog.showMessageBox(parent, options);
  if (answer.response !== 0) {
    return;
  }
  const u = updater.autoUpdater;
  u.autoDownload = false;
  u.autoInstallOnAppQuit = false;
  u.allowPrerelease = false;
  u.allowDowngrade = false;
  const progress = (p: { percent: number }): void => {
    installing = Math.max(0, Math.min(100, Math.round(p.percent)));
    pushPrefs();
  };
  installing = 0;
  pushPrefs();
  u.on('download-progress', progress);
  try {
    const found = await u.checkForUpdates();
    if (found === null || !sameRelease(offered, found.updateInfo.version)) {
      throw new Error('the releases do not offer ' + offered.version);
    }
    await u.downloadUpdate();
    quitting = true;
    await machine.stop(true);
    // silent: the person agreed in the dialog; the installer keeps the folder and starts the app again
    u.quitAndInstall(true, true);
  } catch {
    installing = 'failed';
    quitting = false;
    pushPrefs();
  } finally {
    u.removeListener('download-progress', progress);
  }
}

function applyPrefs(): void {
  if (autostartAvailable()) {
    // Windows passes the argument; on macOS a start at login is told by the system
    app.setLoginItemSettings({ openAtLogin: prefs.autostart, args: [HIDDEN] });
  }
  globalShortcut.unregister(SHORTCUT);
  if (prefs.shortcut) {
    globalShortcut.register(SHORTCUT, () => {
      if ([...pages.values()].some(p => p.win.isVisible() && p.win.isFocused())) {
        hideAll();
      } else {
        bringBack();
      }
    });
  }
}

handle('prefs:get', prefsView, null as unknown as DesktopPrefsView);
handle('prefs:set', async (key: unknown, value: unknown): Promise<DesktopPrefsView> => {
  if (isPagePref(key, value)) {
    prefs = { ...prefs, [key]: value };
    applyPrefs();
    if (key === 'updates') {
      watchReleases();
    }
    await onDisk(() => savePrefs(prefsFile, prefs)).catch(() => undefined);
  }
  return prefsView();
}, null as unknown as DesktopPrefsView);

// spec: brief/client-app.md#носители-и-возможности — a message, a card or the end of a turn while the window is away
/** notifications shown and not clicked yet: a collected one loses its click on Windows */
const notices = new Set<Notification>();
let lastNotice = 0;
// The menu of the right button: the page draws it, the main process does what only it can — the clipboard, the spelling,
// the bytes of a picture — once and only just after its own context-menu event of the window.
// spec: brief/client-app.md#вид-чат (main repository) — меню правой кнопки
listen('edit:command', (command) => {
  const p = caller;
  if (isEditCommand(command) && p !== null && p.edit.take() !== null) {
    p.win.webContents[command]();
  }
});
listen('edit:replace', (word) => {
  const p = caller;
  if (typeof word === 'string' && word !== '' && word.length <= 100 && p !== null && p.edit.take() !== null) {
    p.win.webContents.replaceMisspelling(word);
  }
});
listen('edit:copyImage', () => {
  const p = caller;
  const point = p === null ? null : p.edit.take();
  if (point !== null) {
    p?.win.webContents.copyImageAt(point.x, point.y);
  }
});

// spec: brief/client-app.md#уведомления-и-отметки (main repository) — the number on the icon: macOS and Linux draw it,
// Windows shows a dot over the button of the taskbar
listen('system:unread', (n) => {
  const count = countOf(n);
  if (count === null || caller?.id !== 'main') {
    return;
  }
  app.setBadgeCount(count);
  if (process.platform === 'win32') {
    const side = 32;
    window?.setOverlayIcon(count === 0 ? null
      : nativeImage.createFromBitmap(Buffer.from(withDot(new Uint8Array(side * side * 4), side, side, 'both')), { width: side, height: side, scaleFactor: 2 }), count === 0 ? '' : String(count));
  }
});

listen('system:notify', (n) => {
  const now = Date.now();
  // every window hears the same agent: only the first one tells, and not while a window of the app is in front
  if (caller?.id !== 'main' || !prefs.notifications || !Notification.isSupported() || [...pages.values()].some(p => p.win.isVisible() && p.win.isFocused())
    || now - lastNotice < NOTICE_EVERY || account === null) {
    return;
  }
  lastNotice = now;
  const of = account.id;
  const o = typeof n === 'object' && n !== null ? n as Record<string, unknown> : {};
  const chat = typeof o.chat === 'string' && CHAT.test(o.chat) ? o.chat : null;
  const title = typeof o.title === 'string' ? o.title.slice(0, 100) : '';
  const body = typeof o.body === 'string' ? o.body.slice(0, 200) : '';
  const notice = new Notification({ title: title === '' ? 'Mercurius' : title, body, icon });
  notice.on('click', () => {
    notices.delete(notice);
    bringBack();
    // a chat of the agent the notice came from: after a switch it names nothing here
    if (chat !== null && account?.id === of) {
      window?.webContents.send('open-chat', chat);
    }
  });
  notice.on('close', () => notices.delete(notice));
  notices.add(notice);
  while (notices.size > 20) {
    const [oldest] = notices;
    notices.delete(oldest!);
  }
  notice.show();
  // the button of the taskbar asks for attention until the window is looked at
  if (window !== null && !window.isFocused()) {
    window.flashFrame(true);
    window.once('focus', () => window?.flashFrame(false));
  }
});

/** Shows the windows of the app, the first one in front, made again if it was closed. */
function bringBack(): void {
  if (window === null) {
    createWindow(true);
    return;
  }
  for (const p of pages.values()) {
    if (p.win !== window && !p.win.isVisible()) {
      p.win.showInactive();
    }
  }
  focusWindow(window);
}

/** A window in front and taking the keyboard. */
function focusWindow(win: BrowserWindow): void {
  if (win.isMinimized()) {
    win.restore();
  }
  // ref: references/hermes-agent/apps/desktop/electron/minimize-to-tray.ts@e96221fa:L95-L99 (restoreHidden) — on
  //      Windows a window shown inactive can come back dead to input: show and focus it
  win.show();
  win.focus();
}

/** Hides every window of the app (to the tray). */
function hideAll(): void {
  for (const p of pages.values()) {
    p.win.hide();
  }
}

// --- the windows of the app: opened by a page, placed on their screens, closed by their page
// spec: brief/client-app.md#окна-приложения (main repository)
const point = (v: unknown): { x: number; y: number } | null => {
  const o = typeof v === 'object' && v !== null ? v as Record<string, unknown> : null;
  return o !== null && Number.isFinite(o.x) && Number.isFinite(o.y) && Math.abs(o.x as number) < 100_000 && Math.abs(o.y as number) < 100_000
    ? { x: Math.round(o.x as number), y: Math.round(o.y as number) } : null;
};
const areas = (): Rect[] => screen.getAllDisplays().map(d => d.workArea);
function openWindow(id: unknown, at: unknown, place: unknown): void {
  if (typeof id !== 'string' || !WINDOW_ID.test(id) || id === 'main') {
    return;
  }
  const open = [...pages.values()].find(p => p.id === id);
  if (open !== undefined) {
    focusWindow(open.win);
    return;
  }
  if ([...pages.values()].filter(p => !p.id.startsWith(VIEWER)).length >= MAX_WINDOWS) {
    return;
  }
  const where = point(at);
  const kept: WindowPlace | null = decodePlace(place);
  const bounds = where !== null ? boundsAtPoint(where, { width: 1100, height: 760 }, areas()) : kept !== null ? boundsOfPlace(kept, areas()) : null;
  createPage(id, true, bounds, where === null && kept?.maximized === true);
}
// spec: brief/client-app.md#окно-просмотра (main repository) — a window that shows one thing of a chat: the page of the app
//       asks for it by an id, what to show goes between the pages
const VIEWER = 'viewer:';
const MAX_VIEWERS = 8;
handle('viewers:open', (id: unknown): boolean => {
  const open = [...pages.values()].filter(p => p.id.startsWith(VIEWER));
  if (typeof id !== 'string' || !/^[a-z0-9]{12}$/.test(id) || open.length >= MAX_VIEWERS || open.some(p => p.id === VIEWER + id)) {
    return false;
  }
  const bounds = viewerBounds(prefs.viewer, open.length, areas());
  const win = createPage(VIEWER + id, true, bounds ?? { width: 900, height: 760 }, prefs.viewer?.maximized === true);
  for (const e of ['moved', 'resized', 'maximize', 'unmaximize'] as const) {
    win.on(e as 'moved', () => {
      if (!win.isDestroyed()) {
        prefs = { ...prefs, viewer: { ...win.getNormalBounds(), maximized: win.isMaximized() } };
        void onDisk(() => savePrefs(prefsFile, prefs)).catch(() => undefined);
      }
    });
  }
  return true;
}, false);
handle('windows:open', (id: unknown, at: unknown, place: unknown) => openWindow(id, at, place), undefined);
listen('windows:focus', (id) => {
  const open = [...pages.values()].find(p => p.id === id);
  if (open !== undefined) {
    focusWindow(open.win);
  }
});
// the first window switched the project: the windows of the one before close, their records kept
listen('windows:closeOther', (id) => {
  const other = [...pages.values()].find(p => p.id === id);
  if (caller?.id === 'main' && other !== undefined && other.id !== 'main') {
    letGo.add(other.win);
    other.win.close();
  }
});
listen('windows:close', () => {
  const p = caller;
  if (p !== null && p.id !== 'main') {
    letGo.add(p.win);
    p.win.close();
  }
});
handle('windows:pointer', () => {
  const at = screen.getCursorScreenPoint();
  return { at, over: over(at, [...pages.values()].filter(p => p.win.isVisible() && !p.win.isMinimized()).map(p => p.win.getBounds())) };
}, null);
handle('windows:place', (): WindowPlace | null => {
  const p = caller;
  if (p === null) {
    return null;
  }
  const b = p.win.getNormalBounds();
  return placeOfBounds(b, screen.getDisplayMatching(b).workArea, p.win.isMaximized());
}, null);
listen('windows:setPlace', (raw) => {
  const p = caller;
  const place = decodePlace(raw);
  const b = place === null ? null : boundsOfPlace(place, areas());
  if (p !== null && place !== null && b !== null) {
    if (p.win.isMaximized()) {
      p.win.unmaximize();
    }
    p.win.setBounds(b);
    if (place.maximized) {
      p.win.maximize();
    }
  }
});

function updateTray(): void {
  if (tray === null) {
    return;
  }
  const items: Electron.MenuItemConstructorOptions[] = [
    { label: 'Mercurius', click: bringBack },
    { type: 'separator' },
    ...agents.items.map((a): Electron.MenuItemConstructorOptions => ({
      label: a.title !== '' ? a.title : a.server.replace(/^https:\/\//, ''),
      type: 'radio',
      checked: account?.id === a.id,
      click: () => {
        bringBack();
        // the page ends its session first and then asks for the switch: nothing of one agent lands in another's store
        window?.webContents.send('select-agent', a.id);
      },
    })),
    ...(agents.items.length > 0 ? [{ type: 'separator' as const }] : []),
    ...machineItems(),
    ...(release === null ? [] : [{
      label: updateWayHere() === 'install' ? (ru() ? 'Обновить до ' : 'Update to ') + release.version : (ru() ? 'Вышла версия ' : 'Version out: ') + release.version,
      click: () => void installRelease(),
    }, { type: 'separator' as const }]),
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(items));
  const v = machine.view();
  const people = [...new Set([...v.watching.screen, ...v.watching.sound])];
  const going = goingOf(v.screenActive || v.watching.screen.length > 0, v.audioActive || v.watching.sound.length > 0, v.working);
  if (going !== trayGoing) {
    trayGoing = going;
    tray.setImage(trayImage(going));
  }
  if (people.length > 0) {
    tray.setToolTip('Mercurius — ' + watchLine(v).slice(0, 100));
    return;
  }
  if (going !== null) {
    tray.setToolTip(ru() ? 'Mercurius — агент работает на этом компьютере' : 'Mercurius — the agent works on this computer');
    return;
  }
  tray.setToolTip(v.enabled && v.state === 'online' && !v.paused ? (ru() ? 'Mercurius — агент подключён к этому компьютеру' : 'Mercurius — the agent is connected to this computer') : 'Mercurius');
}

let trayGoing: Going = null;

/** The icon of the tray, with the dot of what goes out. */
function trayImage(going: Going): Electron.NativeImage {
  const image = nativeImage.createFromPath(icon);
  const size = process.platform === 'darwin' ? 18 : 16;
  if (going === null) {
    return image.resize({ width: size });
  }
  // twice the size: the edge of the dot stays round on a dense screen
  const big = image.resize({ width: size * 2, height: size * 2 });
  const { width, height } = big.getSize();
  return nativeImage.createFromBitmap(Buffer.from(withDot(big.toBitmap(), width, height, going)), { width, height, scaleFactor: 2 });
}

/** Who sees the screen and hears the sound of this computer now, in one line. */
function watchLine(v: MachineView): string {
  const r = ru();
  return [
    v.watching.screen.length > 0 ? (r ? 'экран смотрит: ' : 'sees the screen: ') + v.watching.screen.join(', ') : '',
    v.watching.sound.length > 0 ? (r ? 'звук слушает: ' : 'hears the sound: ') + v.watching.sound.join(', ') : '',
  ].filter(s => s !== '').join('; ');
}

/** The access to this computer in the tray: what is going on, pause, switch it off now. */
function machineItems(): Electron.MenuItemConstructorOptions[] {
  const v = machine.view();
  if (!v.enabled || v.state === 'off') {
    return [];
  }
  const r = ru();
  const status = v.paused ? (r ? 'Доступ агента: пауза' : 'Agent access: paused')
    : v.state === 'online' ? (r ? 'Агент подключён к этому компьютеру' : 'The agent is connected to this computer')
      : (r ? 'Доступ агента: ' : 'Agent access: ') + v.state;
  return [
    { label: status, enabled: false },
    ...(v.watching.screen.length + v.watching.sound.length === 0 ? [] : [
      { label: watchLine(v).slice(0, 120).replace(/&/g, '&&'), enabled: false },
      { label: r ? 'Прекратить и больше не показывать' : 'Stop and show no more', click: () => void machine.watchOff() },
    ]),
    { label: v.paused ? (r ? 'Продолжить' : 'Resume') : (r ? 'Пауза' : 'Pause'), click: () => machine.pause(!v.paused) },
    { label: r ? 'Отключить доступ сейчас' : 'Switch the access off now', click: () => void machine.setEnabled(false) },
    { type: 'separator' },
  ];
}

function createTray(): void {
  try {
    tray = new Tray(trayImage(null));
    tray.setToolTip('Mercurius');
    tray.on('click', bringBack);
    updateTray();
  } catch {
    // a system without a tray (some Linux desktops): closing the window then quits
    tray = null;
  }
}

let boundsTimer: ReturnType<typeof setTimeout> | null = null;
function rememberBounds(): void {
  if (boundsTimer !== null) {
    clearTimeout(boundsTimer);
  }
  boundsTimer = setTimeout(() => {
    boundsTimer = null;
    if (window === null || window.isDestroyed()) {
      return;
    }
    const b = window.getNormalBounds();
    prefs = { ...prefs, bounds: { ...b, maximized: window.isMaximized() } };
    void onDisk(() => savePrefs(prefsFile, prefs)).catch(() => undefined);
  }, 500);
}

function createWindow(visible: boolean): void {
  const place = placeOf(prefs.bounds, screen.getAllDisplays().map(d => d.workArea));
  window = createPage('main', visible, place, place?.maximized === true);
  for (const e of ['resize', 'move', 'maximize', 'unmaximize'] as const) {
    window.on(e as 'resize', rememberBounds);
  }
}

/** A window of the app with the page in it: the first one (`main`) or another window of the member. */
function createPage(id: string, visible: boolean, bounds: Rect | { width: number; height: number } | null, maximized: boolean): BrowserWindow {
  const views = id.startsWith(VIEWER);
  const win = new BrowserWindow({
    width: bounds?.width ?? 1100,
    height: bounds?.height ?? 760,
    ...(bounds !== null && 'x' in bounds ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: views ? VIEWER_SIZE.width : MIN_WIDTH,
    minHeight: views ? VIEWER_SIZE.height : MIN_HEIGHT,
    show: false,
    title: 'Mercurius',
    icon,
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
  if (maximized) {
    win.maximize();
  }
  const contents = win.webContents;
  const key = contents.id;
  const page: Page = { win, id, links: linksOf(contents), edit: new EditGate() };
  pages.set(key, page);
  win.once('ready-to-show', () => {
    if (visible) {
      win.show();
    }
  });
  // the page keeps where its window stands (the screen and the shares of it), as the windows of the member
  for (const e of ['moved', 'resized', 'maximize', 'unmaximize'] as const) {
    win.on(e as 'moved', () => {
      if (!contents.isDestroyed()) {
        contents.send('window-moved');
      }
    });
  }
  // closing the first window closes the app: to the tray when the person chose so, else it quits; another window just
  // closes, with its tabs — the first window forgets it; a window the app let go (its last tab left, another project)
  // closes and is kept
  win.on('close', (event) => {
    if (quitting || letGo.has(win)) {
      return;
    }
    if (id !== 'main') {
      if (!views && window !== null && !window.isDestroyed()) {
        window.webContents.send('window-closed', id);
      }
      return;
    }
    event.preventDefault();
    if (prefs.closeToTray && tray !== null) {
      hideAll();
    } else {
      quitting = true;
      app.quit();
    }
  });
  win.on('closed', () => {
    page.links.closeAll();
    pages.delete(key);
    if (win === window) {
      window = null;
    }
  });
  // a reload leaves the links of the old page behind: they go with it
  contents.on('did-start-loading', () => page.links.closeAll());
  contents.on('context-menu', (_e, params) => {
    page.edit.menu(params.x, params.y);
    const spelling = spellingOf(params);
    if (spelling !== null) {
      contents.send('spelling', spelling);
    }
  });
  void win.loadURL(id === 'main' ? pageUrl : views ? pageUrl + '?viewer=' + id.slice(VIEWER.length) : pageUrl + '?window=' + id);
  return win;
}

// Text from the agent never becomes code or navigation: no new windows, no leaving the page, no permissions but the
// microphone of the page (plan Б50). A link the person confirmed opens in the system browser, and only for http(s).
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (url.split('?')[0] !== pageUrl) {
      event.preventDefault();
    }
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', bringBack);
  app.enableSandbox();
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  // leaving the app ends the access (it starts again with the app, if it was on)
  let stopping = false;
  app.on('before-quit', (event) => {
    if (!stopping) {
      stopping = true;
      event.preventDefault();
      dictation.stop();
      void machine.stop(true).finally(() => app.quit());
    }
  });
  // spec: brief/client-app.md#видео-в-чате — the page connects nowhere: its player asks this scheme, the main process the agent
  protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true } }]);
  void app.whenReady().then(async () => {
    protocol.handle(MEDIA_SCHEME, request => streamMedia(account === null ? null : httpBase(account.server), request));
    // spec: brief/client-app.md#голос-в-клиентском-приложении — the microphone for the app's own page (the person
    //       still pressed the record button) and writing a text to the clipboard for its "copy" buttons; every other
    //       permission and every other page — no
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      callback(wc !== null && pages.has(wc.id) && pageMay(permission, details, pageUrl));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) =>
      wc !== null && pages.has(wc.id) && pageMay(permission, { requestingUrl: origin, ...details }, pageUrl));
    // spec: brief/client-app.md#фото-и-видео-с-камеры (main repository) — the camera, never the screen: a request to
    //       capture it is refused whatever the page asks
    session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => callback({}));
    prefs = await loadPrefs(prefsFile);
    agents = await accounts.load();
    // what was kept of agents this computer no longer knows (forgotten in a crash, a key that cannot be read) goes
    void readdir(offlineRoot).then(async (names) => {
      for (const name of names) {
        if (!agents.items.some(a => a.id === name)) {
          await rm(join(offlineRoot, name), { recursive: true, force: true }).catch(() => undefined);
        }
      }
    }, () => undefined);
    const current = agents.items.find(a => a.id === agents.current) ?? null;
    const usable = current !== null && validServerKey(current.serverKey) && current.key.startsWith('-----BEGIN');
    try {
      if (usable) {
        entranceUrl(current.server);
        show(current);
      }
    } catch {
      // a damaged address: the person signs in again
    }
    await machine.load();
    createTray();
    applyPrefs();
    machine.resume();
    watchReleases();
    void warnTranslated();
    // started with the system: in the tray, without the window
    const hidden = process.argv.includes(HIDDEN) || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
    createWindow(!(hidden && tray !== null));
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(true);
      } else {
        bringBack();
      }
    });
  });
  app.on('window-all-closed', () => {
    // with the tray the app keeps running only when the person chose to keep it there
    if (process.platform !== 'darwin' && !(prefs.closeToTray && tray !== null && !quitting)) {
      app.quit();
    }
  });
}
