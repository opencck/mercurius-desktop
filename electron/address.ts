// The address of the agent and the key, as the person types them.
// spec: brief/operations.md#второй-мессенджер-websocket-api (main repository) — endpoint GET /api/ws, WebSocket API key mk_ + 48 hex

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The WebSocket endpoint of the agent at this address. Plain http is accepted only for this computer: anywhere else
 * the key would travel in the clear. Credentials, a query or a fragment in the address are refused.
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
  return `${scheme}//${url.host}${base}/api/ws`;
}

export function validKey(key: string): boolean {
  return /^mk_[0-9a-f]{48}$/.test(key);
}
