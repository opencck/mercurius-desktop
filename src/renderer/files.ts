// Files of a chat for the page of the desktop client: the page connects nowhere, so the bytes go through the main
// process — pictures in, uploads out — each by a one-time ticket of the agent.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository)
import { isAudioType, isImageType, MAX_AUDIO, MAX_IMAGE, MAX_UPLOAD, type FetchImage, type PutFile } from '@opencck/mercurius-ui/app';
import type { Bridge } from '../shared/bridge.js';

/** The bytes of a ticket path, fetched by the main process. */
export function bridgeFetch(image: Bridge['image']): FetchImage {
  return async (path) => {
    const got = await image(path).catch(() => null);
    if (got === null || !((isImageType(got.type) && got.bytes.length <= MAX_IMAGE) || (isAudioType(got.type) && got.bytes.length <= MAX_AUDIO))) {
      return null;
    }
    return new Blob([got.bytes.slice()], { type: got.type });
  };
}

/** Hands the bytes of an upload to the main process, which sends them to the agent. */
export function bridgePut(upload: Bridge['upload']): PutFile {
  return async (path, file) => {
    if (file.size > MAX_UPLOAD || file.blob.size !== file.size) {
      return false;
    }
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    return upload(path, bytes).catch(() => false);
  };
}
