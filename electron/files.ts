// Pictures of a chat for the page: the page cannot connect anywhere (its CSP), so the main process fetches the bytes
// behind a one-time ticket of the agent — only that path, on the agent's own address, bounded, and only pictures.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository) — pictures through blob:
import type { ImageBytes } from '../src/shared/bridge.js';

export const MAX_IMAGE = 10 * 1024 * 1024;
const TICKET = /^\/api\/app\/files\/[A-Za-z0-9_-]{16,128}$/;
const IMAGE = /^image\/(png|jpeg|gif|webp|avif)$/;
const TIMEOUT = 30_000;

export async function fetchImage(base: string, path: unknown, fetchFn: typeof fetch = fetch): Promise<ImageBytes> {
  if (typeof path !== 'string' || !TICKET.test(path)) {
    return null;
  }
  try {
    const res = await fetchFn(base + path, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!res.ok || !IMAGE.test(type) || Number(res.headers.get('content-length') ?? '0') > MAX_IMAGE) {
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length <= MAX_IMAGE ? { type, bytes } : null;
  } catch {
    return null;
  }
}
