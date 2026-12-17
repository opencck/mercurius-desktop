// Files of a chat for the page of the desktop client: the page connects nowhere, so the bytes go through the main
// process — pictures, sounds, videos and texts in, uploads out — each by a one-time ticket of the agent.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository)
import { MAX_TEXT, MAX_UPLOAD, mediaBound, type FetchImage, type PutFile } from '@opencck/mercurius-ui/app';
import type { Bridge } from '../shared/bridge.js';

/** The bytes of a ticket path, fetched by the main process. */
export function bridgeFetch(image: Bridge['image']): FetchImage {
  return async (path, want = 'media') => {
    const got = await image(path, want).catch(() => null);
    if (got === null || got.bytes.length > (want === 'text' ? MAX_TEXT : mediaBound(got.type))) {
      return null;
    }
    return new Blob([got.bytes.slice()], { type: got.type });
  };
}

/**
 * Hands an upload to the main process: a file of the disk by itself, of any size, and what is only in the page (pasted,
 * recorded) as bytes.
 */
export function bridgePut(bridge: Pick<Bridge, 'upload' | 'uploadFile'>): PutFile {
  return async (path, file, sent, signal) => {
    if (signal?.aborted === true || file.blob.size !== file.size) {
      return false;
    }
    const going = file.blob instanceof File ? bridge.uploadFile(path, file.blob, n => sent?.(n)) : null;
    if (going !== null) {
      signal?.addEventListener('abort', () => going.stop(), { once: true });
      return going.done.catch(() => false);
    }
    if (file.size > MAX_UPLOAD) {
      return false;
    }
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    return bridge.upload(path, bytes).catch(() => false);
  };
}

/** The address a player reads a file of the agent by parts from: the main process asks the agent. */
export const mediaAddress = (path: string | null): string | null => (path === null ? null : 'agent-media://file' + path);
