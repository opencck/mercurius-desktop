// Frames of the WebSocket API of the agent, as the client reads and sends them.
// spec: brief/operations.md#второй-мессенджер-websocket-api (main repository) — frame types and fields
// Everything from the server is untrusted: each field is checked, unknown frames and malformed items are dropped,
// and text is only ever shown as text.

export type Button = { text: string; data: string };
export type Project = { id: number; name: string; goal: string; status: string; access: string };
export type Chat = { id: string; kind: 'private' | 'project'; title: string; project?: number; channel?: string };

export type ServerFrame =
  | { type: 'ack'; id: string }
  | { type: 'message'; id: string; text: string; buttons: Button[][] }
  | { type: 'edit'; id: string; text: string; buttons: Button[][] }
  | { type: 'delete'; id: string }
  | { type: 'answer'; text: string; alert: boolean }
  | { type: 'file'; id: string; name: string; caption: string }
  | { type: 'typing' }
  | { type: 'error'; message: string }
  | { type: 'projects'; items: Project[] }
  | { type: 'chats'; items: Chat[] };

export type ClientFrame =
  | { type: 'message'; text: string }
  | { type: 'callback'; data: string; message_id: string }
  | { type: 'projects' }
  | { type: 'chats' };

const MAX_TEXT = 100_000;
const MAX_SHORT = 1_000;
const MAX_ITEMS = 500;
const MAX_BUTTONS = 100;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);
const optStr = (v: unknown, max: number): string | null => (v === undefined || v === null ? '' : str(v, max));

function buttons(v: unknown): Button[][] | null {
  if (v === undefined || v === null) {
    return [];
  }
  if (!Array.isArray(v)) {
    return null;
  }
  const rows: Button[][] = [];
  let count = 0;
  for (const row of v) {
    if (!Array.isArray(row)) {
      return null;
    }
    const out: Button[] = [];
    for (const b of row) {
      const text = isObj(b) ? str(b.text, MAX_SHORT) : null;
      const data = isObj(b) ? str(b.data, MAX_SHORT) : null;
      if (text === null || data === null || ++count > MAX_BUTTONS) {
        return null;
      }
      out.push({ text, data });
    }
    rows.push(out);
  }
  return rows;
}

function project(v: unknown): Project | null {
  if (!isObj(v) || typeof v.id !== 'number' || !Number.isInteger(v.id)) {
    return null;
  }
  const name = str(v.name, MAX_SHORT);
  const goal = optStr(v.goal, MAX_TEXT);
  const status = str(v.status, 50);
  const access = str(v.access, 20);
  return name === null || goal === null || status === null || access === null ? null : { id: v.id, name, goal, status, access };
}

function chat(v: unknown): Chat | null {
  if (!isObj(v) || (v.kind !== 'private' && v.kind !== 'project')) {
    return null;
  }
  const id = str(v.id, MAX_SHORT);
  const title = str(v.title, MAX_SHORT);
  if (id === null || title === null) {
    return null;
  }
  const out: Chat = { id, kind: v.kind, title };
  if (typeof v.project === 'number' && Number.isInteger(v.project)) {
    out.project = v.project;
  }
  const channel = str(v.channel, 50);
  if (channel !== null) {
    out.channel = channel;
  }
  return out;
}

function items<T>(v: unknown, one: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) {
    return null;
  }
  return v.slice(0, MAX_ITEMS).map(one).filter((x): x is T => x !== null);
}

/** One frame from the agent, or null when it is not a frame this client knows. */
export function parseServerFrame(raw: string): ServerFrame | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v)) {
    return null;
  }
  const id = str(v.id, MAX_SHORT);
  switch (v.type) {
    case 'ack':
      return id === null ? null : { type: 'ack', id };
    case 'message':
    case 'edit': {
      const text = str(v.text, MAX_TEXT);
      const b = buttons(v.buttons);
      return id === null || text === null || b === null ? null : { type: v.type, id, text, buttons: b };
    }
    case 'delete':
      return id === null ? null : { type: 'delete', id };
    case 'answer': {
      const text = optStr(v.text, MAX_TEXT);
      return text === null ? null : { type: 'answer', text, alert: v.alert === true };
    }
    case 'file': {
      const name = str(v.name, MAX_SHORT);
      const caption = optStr(v.caption, MAX_TEXT);
      return id === null || name === null || caption === null ? null : { type: 'file', id, name, caption };
    }
    case 'typing':
      return { type: 'typing' };
    case 'error': {
      const message = str(v.message, MAX_TEXT);
      return message === null ? null : { type: 'error', message };
    }
    case 'projects': {
      const list = items(v.items, project);
      return list === null ? null : { type: 'projects', items: list };
    }
    case 'chats': {
      const list = items(v.items, chat);
      return list === null ? null : { type: 'chats', items: list };
    }
    default:
      return null;
  }
}
