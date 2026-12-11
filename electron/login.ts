// The sign-in through the bot for the desktop: the page connects nowhere (its CSP), so the main process asks the agent
// for it — only the three entrances of that sign-in, only on the address the person typed (https), small JSON both
// ways. OpenID Connect is not used here: it needs a browser with the cookie of the agent; the bot works everywhere.
// spec: brief/client-app.md#вход-в-клиентское-приложение (main repository)
import { httpBase } from './address.js';

export type LoginAnswer = { status: number; body: string };

const PATHS = /^\/web\/login\/(ways|start|poll)$/;
const MAX_BODY = 4096;
const MAX_ANSWER = 8192;
const TIMEOUT = 15_000;

/**
 * Asks an entrance of the sign-in through the bot. `ways` is a GET; `start` and `poll` post the JSON the page made
 * (the public key and a short description, or the secret of the request). A refused path or address — status 0.
 */
export async function loginFetch(server: unknown, path: unknown, body: unknown, fetchFn: typeof fetch = fetch): Promise<LoginAnswer> {
  if (typeof server !== 'string' || typeof path !== 'string' || !PATHS.test(path) || (body !== null && (typeof body !== 'string' || body.length > MAX_BODY))) {
    return { status: 0, body: '' };
  }
  let base: string;
  try {
    base = httpBase(server);
  } catch {
    return { status: 0, body: '' };
  }
  const get = path === '/web/login/ways';
  try {
    const res = await fetchFn(base + path, {
      method: get ? 'GET' : 'POST',
      ...(get ? {} : { headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : '{}' }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const text = await res.text();
    return { status: res.status, body: text.length <= MAX_ANSWER ? text : '' };
  } catch {
    return { status: 0, body: '' };
  }
}
