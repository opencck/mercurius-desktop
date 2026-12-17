// The permissions the window of the app may get, asked by the app's own page: the microphone, for recording a voice
// message, the camera, for a photo or a video (with its sound) the person takes in the input, writing a text to the
// clipboard, for the "copy" buttons of the page, and the whole screen, for the player of a video. No capture of the
// screen, no reading of the clipboard, no notifications through the page, nothing for any other address. The page asks
// for the camera only after the person pressed its button.
// spec: brief/client-app.md#голос-в-клиентском-приложении (main repository)
// spec: brief/client-app.md#фото-и-видео-с-камеры (main repository)
// spec: brief/client-app.md#вид-чат (main repository) — копирование

type Details = { requestingUrl?: string; mediaTypes?: string[]; mediaType?: string };

/** Whether a request (or a check) of a permission is the microphone or the camera of the page at `pageUrl`. */
export function pageMedia(permission: string, details: Details | undefined, pageUrl: string): boolean {
  if (permission !== 'media' || details === undefined) {
    return false;
  }
  if (details.requestingUrl !== undefined && !sameOrigin(details.requestingUrl, pageUrl)) {
    return false;
  }
  // a request names the kinds of media; a check names one
  if (details.mediaTypes !== undefined) {
    return details.mediaTypes.length > 0 && details.mediaTypes.every(t => t === 'audio' || t === 'video');
  }
  return details.mediaType === 'audio' || details.mediaType === 'video';
}

/** Whether a request (or a check) of a permission is one the page at `pageUrl` may have. */
export function pageMay(permission: string, details: Details | undefined, pageUrl: string): boolean {
  if (permission === 'clipboard-sanitized-write' || permission === 'fullscreen') {
    return details?.requestingUrl === undefined || sameOrigin(details.requestingUrl, pageUrl);
  }
  return pageMedia(permission, details, pageUrl);
}

function sameOrigin(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    // file: pages have no origin worth the name (a check gives only "file:///"): the window itself is checked by the
    // caller, and it never leaves its page
    return x.protocol === 'file:' ? y.protocol === 'file:' : x.origin === y.origin;
  } catch {
    return false;
  }
}
