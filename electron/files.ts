// Files of a chat for the page: the page cannot connect anywhere (its CSP), so the main process fetches the bytes
// of a picture, a sound, a video or a text behind a one-time ticket of the agent, and sends the bytes of an upload
// to its ticket — only that path, on the agent's own address, bounded; of any other type only the few bytes asked for as a text.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository) — pictures through blob:
import type { ImageBytes } from '../src/shared/bridge.js';

export const MAX_IMAGE = 10 * 1024 * 1024;
const TICKET = /^\/api\/app\/files\/[A-Za-z0-9_-]{16,128}$/;
const IMAGE = /^image\/(png|jpeg|gif|webp|avif)$/;
const AUDIO = /^audio\/(webm|ogg|mpeg|mp4|aac|wav|x-wav|flac)$/;
const VIDEO = /^video\/(mp4|webm)$/;
/** the bound of what is shown as text, the one of the page (MAX_TEXT) */
export const MAX_TEXT = 512 * 1024;
const TIMEOUT = 300_000;
/** the bound of a video, the one of the page (MAX_VIDEO) */
export const MAX_VIDEO = 200_000_000;
/** the server's bound of one upload */
export const MAX_UPLOAD = 20_000_000;
const UPLOAD_TIMEOUT = 120_000;

export async function fetchImage(base: string, path: unknown, want: unknown = 'media', fetchFn: typeof fetch = fetch): Promise<ImageBytes> {
  if (typeof path !== 'string' || !TICKET.test(path)) {
    return null;
  }
  try {
    const res = await fetchFn(base + path, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    // each kind up to its bound, a sound up to the bound of an upload
    const bound = want === 'text' ? MAX_TEXT : IMAGE.test(type) ? MAX_IMAGE : VIDEO.test(type) ? MAX_VIDEO : AUDIO.test(type) ? MAX_UPLOAD : 0;
    if (!res.ok || bound === 0 || Number(res.headers.get('content-length') ?? '0') > bound) {
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length <= bound ? { type, bytes } : null;
  } catch {
    return null;
  }
}

/** Sends the bytes of an upload to its ticket path on the agent's address; true — the agent took them (204). */
export async function putUpload(base: string, path: unknown, bytes: unknown, fetchFn: typeof fetch = fetch): Promise<boolean> {
  if (typeof path !== 'string' || !TICKET.test(path) || !(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_UPLOAD) {
    return false;
  }
  try {
    const res = await fetchFn(base + path, {
      method: 'PUT', body: new Blob([bytes.slice()]), redirect: 'error', signal: AbortSignal.timeout(UPLOAD_TIMEOUT),
      headers: { 'content-type': 'application/octet-stream' },
    });
    return res.status === 204;
  } catch {
    return false;
  }
}

/** a file of the agent bigger than this is not saved through the app */
export const MAX_SAVE = 2_000_000_000;
const SAVE_TIMEOUT = 3_600_000;

/** A file name the system takes: no folders, no characters Windows refuses, not empty. */
export function safeName(name: unknown): string {
  const base = (typeof name === 'string' ? name : '').split(/[/\\]/).pop() ?? '';
  // control and format characters (a right-to-left mark makes "x\u202Efdp.exe" look like "xexe.pdf") and the
  // characters Windows refuses become "_"; dots and spaces at the ends go
  const clean = [...base].map(c => (/[\p{Cc}\p{Cf}]/u.test(c) || '<>:"|?*'.includes(c) ? '_' : c)).join('')
    .replace(/^[.\s]+/, '').replace(/[.\s]+$/, '').slice(0, 180);
  return clean === '' ? 'file' : clean;
}

/** The parts of a body, an error past `max` bytes. */
async function* bounded(body: ReadableStream<Uint8Array>, max: number): AsyncGenerator<Uint8Array> {
  let got = 0;
  for await (const part of body) {
    got += part.length;
    if (got > max) {
      throw new Error('the file is too big');
    }
    yield part;
  }
}

/**
 * Saves a file of the agent behind its ticket where the person chose in the system dialog. `choose` gets the name to
 * suggest and gives a path (null — cancelled); `write` writes what comes there, part by part,
 * never whole in the memory, and fails when the parts fail. The page never names a path.
 * spec: brief/client-app.md#носители-и-возможности (main repository) — files of the agent through the save dialog
 */
export async function saveFile(
  base: string, path: unknown, name: unknown,
  choose: (suggested: string) => Promise<string | null>,
  write: (target: string, parts: AsyncIterable<Uint8Array>) => Promise<void>,
  fetchFn: typeof fetch = fetch,
): Promise<{ saved: false; cancelled: boolean } | { saved: true; target: string }> {
  if (typeof path !== 'string' || !TICKET.test(path)) {
    return { saved: false, cancelled: false };
  }
  const target = await choose(safeName(name));
  if (target === null) {
    return { saved: false, cancelled: true };
  }
  try {
    const res = await fetchFn(base + path, { redirect: 'error', signal: AbortSignal.timeout(SAVE_TIMEOUT) });
    if (!res.ok || res.body === null || Number(res.headers.get('content-length') ?? '0') > MAX_SAVE) {
      void res.body?.cancel();
      return { saved: false, cancelled: false };
    }
    await write(target, bounded(res.body, MAX_SAVE));
    return { saved: true, target };
  } catch {
    return { saved: false, cancelled: false };
  }
}
