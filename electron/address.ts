// The address of the agent, as the sign-in line names it.
// spec: brief/client-app.md#вход-в-клиентское-приложение (main repository) — every way ends with a device on /connect/ws

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The device endpoint of the agent at this address. Plain http is accepted only for this computer: anywhere else the
 * link would travel in the clear. Credentials, a query or a fragment in the address are refused.
 */
export function entranceUrl(input: string): string {
  const text = input.trim();
  if (text === '') {
    throw new Error('empty');
  }
  const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text);
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    throw new Error('address');
  }
  let scheme: string;
  if (url.protocol === 'https:') {
    scheme = 'wss:';
  } else if (url.protocol === 'http:') {
    if (!LOCAL.has(url.hostname)) {
      throw new Error('insecure');
    }
    scheme = 'ws:';
  } else {
    throw new Error('address');
  }
  const base = url.pathname.replace(/\/+$/, '');
  return `${scheme}//${url.host}${base}/connect/ws`;
}

/** The http(s) origin and base path of the agent, where its file tickets are fetched. */
export function httpBase(input: string): string {
  return entranceUrl(input).replace(/^ws/, 'http').replace(/\/connect\/ws$/, '');
}
