// Files of a chat for the page: the page cannot connect anywhere (its CSP), so the main process fetches the bytes
// of a picture or a sound (a voice message) behind a one-time ticket of the agent, and sends the bytes of an upload
// to its ticket — only that path, on the agent's own address, bounded, and only pictures and sounds back.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository) — pictures through blob:
import type { ImageBytes } from '../src/shared/bridge.js';

export const MAX_IMAGE = 10 * 1024 * 1024;
const TICKET = /^\/api\/app\/files\/[A-Za-z0-9_-]{16,128}$/;
const IMAGE = /^image\/(png|jpeg|gif|webp|avif)$/;
const AUDIO = /^audio\/(webm|ogg|mpeg|mp4|aac|wav|x-wav|flac)$/;
const TIMEOUT = 30_000;
/** the server's bound of one upload */
export const MAX_UPLOAD = 20_000_000;
const UPLOAD_TIMEOUT = 120_000;

export async function fetchImage(base: string, path: unknown, fetchFn: typeof fetch = fetch): Promise<ImageBytes> {
  if (typeof path !== 'string' || !TICKET.test(path)) {
    return null;
  }
  try {
    const res = await fetchFn(base + path, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    // a picture up to its bound, a sound up to the bound of an upload
    const bound = IMAGE.test(type) ? MAX_IMAGE : AUDIO.test(type) ? MAX_UPLOAD : 0;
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
