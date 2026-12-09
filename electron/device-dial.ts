// A link over /connect/ws as a device of type "chat" (the field role): the handshake of mercurius-device.1, then
// JSON-RPC.
// Frames of the agent come as the notification chat.frame, the client's frames go as the request chat.send.
// spec: brief/connections.md#клиент-как-мессенджер-и-устройство (main repository)
// ref: clients/connect/device/handshake.go@00aa3a6 (Dial) — the same steps; no streams here: a chat device has none
import { randomBytes } from 'node:crypto';
import { arch, hostname, userInfo } from 'node:os';
import WebSocket from 'ws';
import type { Dial, LinkEvents } from './connection.js';
import { audience, clientData, fingerprintOf, serverData, sign, validPolicy, verify, type DeviceKey } from './device.js';

export const SUBPROTOCOL = 'mercurius-device.1';
const CLIENT = 'mercurius-desktop/0.1.0';
const MAX_TEXT = 1 << 20;
const HANDSHAKE_TIMEOUT = 30_000;
const MAX_HANDSHAKE_MESSAGE = 16 * 1024;
/**
 * Denials that will not change by trying again. Only "revoked" means the device is gone for good (401: forget the
 * key); the rest — a changed instance key or address, a spent code — stop the client but keep the key (403), so a
 * misconfigured server does not cost the person their registered device.
 */
const FOR_GOOD = new Set(['auth', 'enroll', 'role', 'version', 'pending_limit']);
const REVOKED = 401;
const REFUSED = 403;

export type DeviceIdentity = { key: DeviceKey; serverKey: string; host?: string };

const GOOS: Record<string, string> = { win32: 'windows', darwin: 'darwin', linux: 'linux' };
const GOARCH: Record<string, string> = { x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'arm' };

function info(host: string | undefined): Record<string, string> {
  let user = '';
  try {
    user = userInfo().username;
  } catch {
    // no user name on this system
  }
  return {
    os: GOOS[process.platform] ?? process.platform,
    arch: GOARCH[arch()] ?? arch(),
    host: (host ?? hostname()).slice(0, 255),
    user: user.slice(0, 255),
  };
}

const parse = (text: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * @param enroll the one-time code, asked for once per dial; undefined — the device is known already
 * @param onReady the server let the device in: the code is spent, the device is registered
 */
export function deviceDial(identity: DeviceIdentity, enroll: () => string | undefined, onReady: () => void): Dial {
  return (url: string, _key: string, events: LinkEvents) => {
    let done = false;
    let ready = false;
    let nextId = 0;
    let ping: ReturnType<typeof setInterval> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const socket = new WebSocket(url, [SUBPROTOCOL], { maxPayload: MAX_TEXT + 64, handshakeTimeout: 15_000, followRedirects: false });
    const handshakeTimer = setTimeout(() => finish(), HANDSHAKE_TIMEOUT);

    function finish(refused?: number): void {
      clearTimeout(handshakeTimer);
      clearInterval(ping);
      clearTimeout(deadline);
      if (!done) {
        done = true;
        socket.terminate();
        events.closed(refused);
      }
    }

    const clientNonce = randomBytes(32).toString('base64');
    const me = fingerprintOf(identity.key.publicPem);
    const aud = audience(url);
    let serverNonce = '';

    socket.on('open', () => {
      if (socket.protocol !== SUBPROTOCOL) {
        finish();
        return;
      }
      const code = enroll();
      socket.send(JSON.stringify({
        type: 'hello', protocol: { min: 1, max: 1 }, client: CLIENT, role: 'chat', key: identity.key.publicPem,
        nonce: clientNonce, info: info(identity.host), capabilities: [], ...(code === undefined ? {} : { enroll: code }),
      }));
    });

    const handshake = (text: string): void => {
      const m = text.length <= MAX_HANDSHAKE_MESSAGE ? parse(text) : null;
      if (m === null) {
        finish();
        return;
      }
      if (m.type === 'denied') {
        finish(m.code === 'revoked' ? REVOKED : typeof m.code === 'string' && FOR_GOOD.has(m.code) ? REFUSED : undefined);
        return;
      }
      if (m.type === 'challenge' && serverNonce === '') {
        // the server proves the key the person pinned, for this very connection, before the device signs anything
        let theirs: string;
        try {
          theirs = typeof m.key === 'string' ? fingerprintOf(m.key) : '';
        } catch {
          theirs = '';
        }
        if (theirs !== identity.serverKey) {
          finish(REFUSED);
          return;
        }
        const nonce = typeof m.nonce === 'string' && Buffer.from(m.nonce, 'base64').length === 32 ? m.nonce : '';
        if (m.protocol !== 1 || nonce === '' || !validPolicy(m.policy) || typeof m.signature !== 'string'
          || !verify(String(m.key), serverData(aud, clientNonce, nonce, me), m.signature)) {
          finish(REFUSED);
          return;
        }
        serverNonce = nonce;
        const policy = m.policy;
        socket.send(JSON.stringify({ type: 'auth', signature: sign(identity.key.privatePem, clientData(aud, serverNonce, clientNonce, identity.serverKey)) }));
        ping = setInterval(() => {
          if (deadline === undefined) {
            deadline = setTimeout(() => finish(), policy.pong * 1000);
          }
          socket.ping();
        }, policy.ping * 1000);
        return;
      }
      if (m.type === 'ready' && serverNonce !== '') {
        clearTimeout(handshakeTimer);
        ready = true;
        onReady();
        events.open();
        return;
      }
      finish();
    };

    const rpc = (text: string): void => {
      const m = parse(text);
      if (m === null || m.jsonrpc !== '2.0') {
        finish();
        return;
      }
      if (typeof m.method === 'string') {
        if (m.id === undefined) {
          if (m.method === 'chat.frame' && typeof m.params === 'object' && m.params !== null) {
            events.message(JSON.stringify(m.params));
          }
          return;
        }
        // the closed list of a chat device: nothing the server may run here
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'method not found' } }));
      }
      // answers to chat.send carry nothing the client needs
    };

    socket.on('message', (data, binary) => {
      if (binary) {
        // a chat device opens no streams: binary is a broken protocol
        finish();
        return;
      }
      clearTimeout(deadline);
      deadline = undefined;
      const text = textOf(data);
      if (ready) {
        rpc(text);
      } else {
        handshake(text);
      }
    });
    socket.on('pong', () => {
      clearTimeout(deadline);
      deadline = undefined;
    });
    socket.on('unexpected-response', (_req, res) => {
      res.resume();
      finish();
    });
    socket.on('error', () => finish());
    socket.on('close', () => finish());

    return {
      send: (text) => {
        const params = parse(text);
        if (!ready || params === null) {
          return false;
        }
        const out = JSON.stringify({ jsonrpc: '2.0', id: ++nextId, method: 'chat.send', params });
        // the server counts bytes: a long message in Cyrillic or Chinese is twice or three times its length
        if (Buffer.byteLength(out, 'utf8') > MAX_TEXT) {
          return false;
        }
        socket.send(out);
        return true;
      },
      close: () => {
        done = true;
        clearTimeout(handshakeTimer);
        clearInterval(ping);
        clearTimeout(deadline);
        socket.terminate();
      },
    };
  };
}

/** A text message of ws as a string, whichever of its buffer shapes it came in. */
export function textOf(data: WebSocket.RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return data instanceof ArrayBuffer ? Buffer.from(data).toString('utf8') : data.toString('utf8');
}

/** The device endpoint of the agent at this address. */
export function deviceUrl(entrance: string): string {
  return entrance.replace(/\/api\/ws$/, '/connect/ws');
}
