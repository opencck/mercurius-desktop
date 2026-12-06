import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import type { LinkEvents } from '../electron/connection.js';
import { audience, clientData, fingerprintOf, generateKey, serverData, sign, verify } from '../electron/device.js';
import { deviceDial, type DeviceIdentity } from '../electron/device-dial.js';

const v = JSON.parse(readFileSync(join(import.meta.dirname, 'testdata', 'handshake.json'), 'utf8')) as Record<string, string>;
const SERVER_PRIVATE = v.server_private_test_only!;
const SERVER_PUBLIC = v.server_public!;
const SERVER_FP = v.server_fingerprint!;

type Script = (ws: WebSocket, hello: Record<string, unknown>, aud: string) => void;

let wss: WebSocketServer | null = null;
afterEach(() => { wss?.close(); wss = null; });

/** A fake agent: the challenge signed with the test key, then `script` decides what happens. */
async function agent(script: Script, opts: { deny?: string; protocol?: string } = {}): Promise<string> {
  wss = new WebSocketServer({ port: 0, handleProtocols: (p) => (p.has(opts.protocol ?? 'mercurius-device.1') ? (opts.protocol ?? 'mercurius-device.1') : false) });
  await new Promise(r => wss!.once('listening', r));
  const port = (wss.address() as AddressInfo).port;
  const aud = audience(`http://127.0.0.1:${port}`);
  wss.on('connection', (ws) => {
    let hello: Record<string, unknown> | null = null;
    const nonce = Buffer.alloc(32, 7).toString('base64');
    ws.on('message', (raw) => {
      const m = JSON.parse((raw as Buffer).toString('utf8')) as Record<string, unknown>;
      if (hello === null) {
        hello = m;
        if (opts.deny !== undefined) {
          ws.send(JSON.stringify({ type: 'denied', code: opts.deny, message: 'no' }));
          ws.close(4003);
          return;
        }
        const fp = fingerprintOf(String(m.key));
        ws.send(JSON.stringify({ type: 'challenge', protocol: 1, key: SERVER_PUBLIC, nonce, signature: sign(SERVER_PRIVATE, serverData(aud, String(m.nonce), nonce, fp)), policy: { ping: 25, pong: 10, frame: 32768, window: 262144, streams: 16 } }));
        return;
      }
      if (m.type === 'auth') {
        const ok = verify(String(hello.key), clientData(aud, nonce, String(hello.nonce), SERVER_FP), String(m.signature));
        if (!ok) {
          ws.send(JSON.stringify({ type: 'denied', code: 'auth', message: 'bad signature' }));
          ws.close(4003);
          return;
        }
        ws.send(JSON.stringify({ type: 'ready', device: '5', name: 'pc', status: 'active' }));
        script(ws, hello, aud);
      }
    });
  });
  return `ws://127.0.0.1:${port}/connect/ws`;
}

function recorder() {
  const seen: { open: number; messages: string[]; closed: (number | undefined)[] } = { open: 0, messages: [], closed: [] };
  let resolveClosed: () => void = () => undefined;
  const closed = new Promise<void>(r => { resolveClosed = r; });
  const events: LinkEvents = {
    open: () => { seen.open++; },
    message: (t) => { seen.messages.push(t); },
    closed: (refused) => { seen.closed.push(refused); resolveClosed(); },
  };
  return { seen, events, closed };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) {
    await new Promise(r => setTimeout(r, 20));
  }
};

const identity = (over: Partial<DeviceIdentity> = {}): DeviceIdentity => ({ key: generateKey(), serverKey: SERVER_FP, host: 'pc', ...over });

describe('deviceDial', () => {
  it('signs in with the code once, then carries frames both ways as chat.frame and chat.send', async () => {
    let hello: Record<string, unknown> = {};
    const fromDevice: unknown[] = [];
    const url = await agent((ws, h) => {
      hello = h;
      ws.on('message', (raw) => {
        const m = JSON.parse((raw as Buffer).toString('utf8')) as Record<string, unknown>;
        fromDevice.push(m);
        if (m.method === 'chat.send') {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: true }));
        }
      });
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'chat.frame', params: { type: 'message', id: 'm1', text: 'hi', buttons: [] } }));
    });
    const r = recorder();
    let readyCalls = 0;
    const link = deviceDial(identity(), () => 'A'.repeat(32), () => { readyCalls++; })(url, '', r.events);
    await until(() => r.seen.messages.length > 0);

    expect(hello).toMatchObject({ type: 'hello', role: 'chat', enroll: 'A'.repeat(32) });
    expect(String(hello.client)).toMatch(/^mercurius-desktop\//);
    expect(r.seen.open).toBe(1);
    expect(readyCalls).toBe(1);
    expect(JSON.parse(r.seen.messages[0]!)).toEqual({ type: 'message', id: 'm1', text: 'hi', buttons: [] });

    expect(link.send(JSON.stringify({ type: 'message', text: 'я'.repeat(600_000) })), 'over 1 MiB in UTF-8').toBe(false);
    expect(link.send(JSON.stringify({ type: 'message', text: 'hello' }))).toBe(true);
    await until(() => fromDevice.length > 0);
    expect(fromDevice[0]).toMatchObject({ jsonrpc: '2.0', method: 'chat.send', params: { type: 'message', text: 'hello' } });
    link.close();
  });

  it('answers an unknown request of the server with -32601', async () => {
    const answers: unknown[] = [];
    const url = await agent((ws) => {
      ws.on('message', (raw) => answers.push(JSON.parse((raw as Buffer).toString('utf8'))));
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'exec', params: { command: 'id' } }));
    });
    const r = recorder();
    const link = deviceDial(identity(), () => undefined, () => undefined)(url, '', r.events);
    await until(() => answers.length > 0);
    expect(answers[0]).toMatchObject({ jsonrpc: '2.0', id: 9, error: { code: -32601 } });
    link.close();
  });

  it('refuses a server whose key is not the pinned one, before signing anything', async () => {
    let authSent = false;
    const url = await agent(() => { authSent = true; });
    const r = recorder();
    deviceDial(identity({ serverKey: 'SHA256:' + '00'.repeat(32) }), () => undefined, () => undefined)(url, '', r.events);
    await r.closed;
    expect(r.seen.closed).toEqual([403]);
    expect(authSent).toBe(false);
    expect(r.seen.open).toBe(0);
  });

  it('tells a revoked device (401) from one refused for another reason (403), and "already connected" from both', async () => {
    const revoked = recorder();
    deviceDial(identity(), () => undefined, () => undefined)(await agent(() => undefined, { deny: 'revoked' }), '', revoked.events);
    await revoked.closed;
    expect(revoked.seen.closed).toEqual([401]);
    wss?.close();

    const auth = recorder();
    deviceDial(identity(), () => undefined, () => undefined)(await agent(() => undefined, { deny: 'auth' }), '', auth.events);
    await auth.closed;
    expect(auth.seen.closed).toEqual([403]);
    wss?.close();

    const linked = recorder();
    deviceDial(identity(), () => undefined, () => undefined)(await agent(() => undefined, { deny: 'linked' }), '', linked.events);
    await linked.closed;
    expect(linked.seen.closed).toEqual([undefined]);
  });
});
