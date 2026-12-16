// The permissions the window of the app may get, asked by the app's own page: the microphone, for recording a voice
// message, writing a text to the clipboard, for the "copy" buttons of the page, and the whole screen, for the player of a
// video. No camera, no screen, no reading
// of the clipboard, no notifications through the page, nothing for any other address.
// spec: brief/client-app.md#голос-в-клиентском-приложении (main repository)
// spec: brief/client-app.md#вид-чат (main repository) — копирование

type Details = { requestingUrl?: string; mediaTypes?: string[]; mediaType?: string };

/** Whether a request (or a check) of a permission is the microphone of the page at `pageUrl`. */
export function microphoneOnly(permission: string, details: Details | undefined, pageUrl: string): boolean {
  if (permission !== 'media' || details === undefined) {
    return false;
  }
  if (details.requestingUrl !== undefined && !sameOrigin(details.requestingUrl, pageUrl)) {
    return false;
  }
  // a request names the kinds of media; a check names one
  if (details.mediaTypes !== undefined) {
    return details.mediaTypes.length > 0 && details.mediaTypes.every(t => t === 'audio');
  }
  return details.mediaType === 'audio';
}

/** Whether a request (or a check) of a permission is one the page at `pageUrl` may have. */
export function pageMay(permission: string, details: Details | undefined, pageUrl: string): boolean {
  if (permission === 'clipboard-sanitized-write' || permission === 'fullscreen') {
    return details?.requestingUrl === undefined || sameOrigin(details.requestingUrl, pageUrl);
  }
  return microphoneOnly(permission, details, pageUrl);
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
