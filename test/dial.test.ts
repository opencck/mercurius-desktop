import { createPrivateKey, createPublicKey, createHash, sign as nodeSign, verify as nodeVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { audience, verify, type LinkEvents, type Ready } from '@opencck/mercurius-ui/protocol';
import { desktopDial } from '../electron/dial.js';
import { CLIENT, generateKey, machineInfo, nodeIdentity, publicOf } from '../electron/identity.js';

const v = JSON.parse(readFileSync(join(import.meta.dirname, 'testdata', 'handshake.json'), 'utf8')) as Record<string, string>;
const SERVER_FP = v.server_fingerprint!;
const fp = (pem: string) => 'SHA256:' + createHash('sha256').update(createPublicKey(pem).export({ type: 'spki', format: 'der' })).digest('hex');
const serverData = (aud: string, cn: string, sn: string, cfp: string) => ['mercurius-device-server', aud, cn, sn, cfp].join('\n');
const clientData = (aud: string, sn: string, cn: string, sfp: string) => ['mercurius-device-client', aud, sn, cn, sfp].join('\n');

type Script = (ws: WebSocket, hello: Record<string, unknown>) => void;

let wss: WebSocketServer | null = null;
afterEach(() => { wss?.close(); wss = null; });

/** A fake agent: the challenge signed with the test key; `ready` and the first texts after it in one write. */
async function agent(script: Script, opts: { deny?: string; status?: string; ping?: number; pong?: number; first?: string[]; noPong?: boolean } = {}): Promise<string> {
  wss = new WebSocketServer({ port: 0, autoPong: opts.noPong !== true, handleProtocols: (p) => (p.has('mercurius-device.1') ? 'mercurius-device.1' : false) });
  await new Promise(r => wss!.once('listening', r));
  const port = (wss.address() as AddressInfo).port;
  const aud = audience(`http://127.0.0.1:${port}`);
  wss.on('connection', (ws) => {
    let hello: Record<string, unknown> | null = null;
    const nonce = Buffer.alloc(32, 7).toString('base64');
    const onHandshake = (raw: unknown) => {
      const m = JSON.parse((raw as Buffer).toString('utf8')) as Record<string, unknown>;
      if (hello === null) {
        hello = m;
        if (opts.deny !== undefined) {
          ws.send(JSON.stringify({ type: 'denied', code: opts.deny, message: 'no' }));
          ws.close(4003);
          return;
        }
        const signature = nodeSign('sha256', Buffer.from(serverData(aud, String(m.nonce), nonce, fp(String(m.key)))), createPrivateKey(v.server_private_test_only!)).toString('base64');
        ws.send(JSON.stringify({ type: 'challenge', protocol: 1, key: v.server_public, nonce, signature, policy: { ping: opts.ping ?? 25, pong: opts.pong ?? 10, frame: 32768, window: 262144, streams: 16 } }));
        return;
      }
      if (m.type === 'auth') {
        ws.off('message', onHandshake);
        const ok = nodeVerify('sha256', Buffer.from(clientData(aud, nonce, String(hello.nonce), SERVER_FP)), createPublicKey(String(hello.key)), Buffer.from(String(m.signature), 'base64'));
        if (!ok) {
          ws.send(JSON.stringify({ type: 'denied', code: 'auth', message: 'bad signature' }));
          ws.close(4003);
          return;
        }
        // the ready and what follows it at once: they reach the client in one read, ws hands them over in one go
        ws.send(JSON.stringify({ type: 'ready', device: '5', name: 'pc', status: opts.status ?? 'active' }));
        for (const t of opts.first ?? []) {
          ws.send(t);
        }
        script(ws, hello);
      }
    };
    ws.on('message', onHandshake);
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
  for (let i = 0; i < 150 && !check(); i++) {
    await new Promise(r => setTimeout(r, 20));
  }
};

const dial = (o: { serverKey?: string; enroll?: string; ready?: Ready[] } = {}) => {
  let code = o.enroll;
  return desktopDial({
    privatePem: generateKey().privatePem, serverKey: o.serverKey ?? SERVER_FP, host: 'pc',
    enroll: () => { const c = code; code = undefined; return c; },
    onReady: (r) => o.ready?.push(r),
  });
};

describe('the device of this computer', () => {
  it('signs with node:crypto in DER, as the protocol verifies', async () => {
    const key = generateKey();
    const id = nodeIdentity(key.privatePem, SERVER_FP);
    expect(id.publicPem).toBe(publicOf(key.privatePem));
    expect(await verify(id.publicPem, 'phrase', await id.sign('phrase'))).toBe(true);
  });

  it('tells the system in the words of mercurius-connect', () => {
    const info = machineInfo('pc');
    expect(info.host).toBe('pc');
    expect(['windows', 'linux', 'darwin']).toContain(info.os);
  });
});

describe('desktopDial', () => {
  it('signs in with the code, and keeps a JSON-RPC text that came in one burst with ready', async () => {
    let hello: Record<string, unknown> = {};
    const fromDevice: unknown[] = [];
    const first = JSON.stringify({ jsonrpc: '2.0', method: 'chats.changed', params: {} });
    const url = await agent((ws, h) => {
      hello = h;
      ws.on('message', (raw) => fromDevice.push(JSON.parse((raw as Buffer).toString('utf8'))));
    }, { first: [first] });
    const r = recorder();
    const ready: Ready[] = [];
    const link = dial({ enroll: 'A'.repeat(32), ready })(url, '', r.events);
    await until(() => r.seen.messages.length > 0);

    expect(hello).toMatchObject({ type: 'hello', role: 'chat', enroll: 'A'.repeat(32), client: CLIENT, info: { host: 'pc' } });
    expect(ready.map(x => x.status)).toEqual(['active']);
    expect(r.seen.open).toBe(1);
    expect(r.seen.messages).toEqual([first]);
    expect(r.seen.closed).toEqual([]);

    expect(link.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'chat.submit', params: { text: 'я'.repeat(600_000) } })), 'over 1 MiB in UTF-8').toBe(false);
    expect(link.send(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'app.hello' }))).toBe(true);
    await until(() => fromDevice.length > 0);
    expect(fromDevice[0]).toEqual({ jsonrpc: '2.0', id: 2, method: 'app.hello' });
    link.close();
  });

  it('opens the link of a pending device with its status', async () => {
    const url = await agent((ws) => { setTimeout(() => ws.close(), 100); }, { status: 'pending' });
    const r = recorder();
    const statuses: (string | undefined)[] = [];
    const ready: Ready[] = [];
    dial({ ready })(url, '', { ...r.events, open: (s) => statuses.push(s) });
    await r.closed;
    expect(ready.map(x => x.status)).toEqual(['pending']);
    expect(statuses).toEqual(['pending']);
    expect(r.seen.closed).toEqual([undefined]);
  });

  it('closes a link whose server stops answering the ping of its policy', async () => {
    const url = await agent(() => undefined, { ping: 5, pong: 1, noPong: true });
    const r = recorder();
    const started = Date.now();
    dial()(url, '', r.events);
    await until(() => r.seen.open === 1);
    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        if (r.seen.closed.length > 0 || Date.now() - started > 9000) {
          clearInterval(check);
          resolve();
        }
      }, 50);
    });
    expect(r.seen.closed).toEqual([undefined]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(5000);
  }, 12_000);

  it('refuses a server whose key is not the pinned one, before signing anything', async () => {
    let signedIn = false;
    const url = await agent(() => { signedIn = true; });
    const r = recorder();
    dial({ serverKey: 'SHA256:' + '00'.repeat(32) })(url, '', r.events);
    await r.closed;
    expect(r.seen.closed).toEqual([403]);
    expect(signedIn).toBe(false);
  });

  it('tells a revoked device (401) from one refused for good (403)', async () => {
    const revoked = recorder();
    dial()(await agent(() => undefined, { deny: 'revoked' }), '', revoked.events);
    await revoked.closed;
    expect(revoked.seen.closed).toEqual([401]);
    wss?.close();

    const auth = recorder();
    dial()(await agent(() => undefined, { deny: 'auth' }), '', auth.events);
    await auth.closed;
    expect(auth.seen.closed).toEqual([403]);
  });
});
