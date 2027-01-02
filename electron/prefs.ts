// Settings of this computer that are not the person's language or theme: the tray, starting with the system, the
// shortcut to call the window, notifications, and where the window was. Plain JSON in the folder of the app: nothing
// secret is here.
// spec: brief/client-app.md#носители-и-возможности (main repository) — tray, notifications, autostart, shortcut (В12)
import { readFile, writeFile } from 'node:fs/promises';
import { replaceFile } from './disk.js';

export type Bounds = { x: number; y: number; width: number; height: number; maximized: boolean };
export type Prefs = {
  /** closing the window leaves the app in the tray (the agent keeps reaching the person) */
  closeToTray: boolean;
  /** the app starts with the system, in the tray */
  autostart: boolean;
  /** the shortcut of the system calls the window */
  shortcut: boolean;
  /** a message, a card or the end of a turn while the window is not in front */
  notifications: boolean;
  /** ask the releases once a day whether a newer version is out, and offer it */
  updates: boolean;
  bounds: Bounds | null;
  /** where the last window of the viewer stood */
  viewer: Bounds | null;
};

export const DEFAULT_PREFS: Prefs = Object.freeze({ closeToTray: false, autostart: false, shortcut: true, notifications: true, updates: true, bounds: null, viewer: null });
/** what the page may change (the bounds are the main process's own) */
export const PAGE_PREFS = ['closeToTray', 'autostart', 'shortcut', 'notifications', 'updates'] as const;
export type PagePref = (typeof PAGE_PREFS)[number];

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100_000 ? Math.round(v) : null);

function boundsOf(v: unknown): Bounds | null {
  if (typeof v !== 'object' || v === null) {
    return null;
  }
  const o = v as Record<string, unknown>;
  const [x, y, width, height] = [num(o.x), num(o.y), num(o.width), num(o.height)];
  return x === null || y === null || width === null || height === null || width < 200 || height < 200
    ? null
    : { x, y, width, height, maximized: o.maximized === true };
}

export async function loadPrefs(file: string): Promise<Prefs> {
  try {
    const v: unknown = JSON.parse(await readFile(file, 'utf8'));
    const o = typeof v === 'object' && v !== null ? v as Record<string, unknown> : {};
    const flag = (k: PagePref): boolean => (typeof o[k] === 'boolean' ? o[k] : DEFAULT_PREFS[k]);
    return { closeToTray: flag('closeToTray'), autostart: flag('autostart'), shortcut: flag('shortcut'), notifications: flag('notifications'), updates: flag('updates'), bounds: boundsOf(o.bounds), viewer: boundsOf(o.viewer) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export async function savePrefs(file: string, prefs: Prefs): Promise<void> {
  await writeFile(file + '.tmp', JSON.stringify(prefs), { mode: 0o600 });
  await replaceFile(file + '.tmp', file);
}

/** Whether a value from the page is a setting it may change. */
export const isPagePref = (key: unknown, value: unknown): key is PagePref =>
  typeof key === 'string' && (PAGE_PREFS as readonly string[]).includes(key) && typeof value === 'boolean';

/**
 * Where the window opens: the saved place if a screen still shows enough of it, else the default size in the middle.
 * `areas` — the work areas of the screens now.
 */
export function placeOf(saved: Bounds | null, areas: { x: number; y: number; width: number; height: number }[]): Bounds | null {
  if (saved === null) {
    return null;
  }
  const visible = areas.some(a => {
    const w = Math.min(saved.x + saved.width, a.x + a.width) - Math.max(saved.x, a.x);
    const h = Math.min(saved.y + saved.height, a.y + a.height) - Math.max(saved.y, a.y);
    return w >= 100 && h >= 100;
  });
  return visible ? saved : null;
}
