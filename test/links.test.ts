import { describe, expect, it } from 'vitest';
import type { Dial, LinkEvents } from '@opencck/mercurius-ui/protocol';
import { LinkHub, MAX_LINKS, type LinkEvent } from '../electron/links.js';

function fakeDial() {
  const links: { url: string; events: LinkEvents; sent: string[]; closed: boolean }[] = [];
  const dial: Dial = (url, _key, events) => {
    const l = { url, events, sent: [] as string[], closed: false };
    links.push(l);
    return { send: (t) => { l.sent.push(t); return true; }, close: () => { l.closed = true; } };
  };
  return { dial, links };
}

describe('the links of the page', () => {
  it('passes texts both ways with the number of the link', () => {
    const got: LinkEvent[] = [];
    const hub = new LinkHub(e => got.push(e));
    const f = fakeDial();
    const id = hub.open(f.dial, 'wss://a/connect/ws');
    f.links[0]!.events.open();
    f.links[0]!.events.message('{"jsonrpc":"2.0"}');
    hub.ready(id, 'active', { ping: 25, pong: 10 });
    expect(hub.send(id, '{"jsonrpc":"2.0","id":1,"method":"app.hello"}')).toBe(true);
    expect(f.links[0]!.sent).toEqual(['{"jsonrpc":"2.0","id":1,"method":"app.hello"}']);
    expect(got).toEqual([
      { id, kind: 'open' },
      { id, kind: 'message', text: '{"jsonrpc":"2.0"}' },
      { id, kind: 'ready', status: 'active', policy: { ping: 25, pong: 10 } },
    ]);
  });

  it('breaks a link the page sends more than a frame on, or something not a text', () => {
    const got: LinkEvent[] = [];
    const hub = new LinkHub(e => got.push(e));
    const f = fakeDial();
    const a = hub.open(f.dial, 'u');
    // 1 MiB counted in UTF-8 bytes: 600 000 Cyrillic letters are 1.2 MB
    expect(hub.send(a, 'я'.repeat(600_000))).toBe(false);
    expect(f.links[0]!.closed).toBe(true);
    expect(f.links[0]!.sent).toEqual([]);
    expect(got).toEqual([{ id: a, kind: 'closed', refused: null }]);
    expect(hub.send(a, 'x')).toBe(false);

    const b = hub.open(f.dial, 'u');
    expect(hub.send(b, { text: 'x' })).toBe(false);
    expect(f.links[1]!.closed).toBe(true);
    expect(hub.send('1', 'x')).toBe(false);
    expect(hub.send(999, 'x')).toBe(false);
    expect(hub.size).toBe(0);
  });

  it('accepts a text of exactly one frame', () => {
    const hub = new LinkHub(() => undefined);
    const f = fakeDial();
    const id = hub.open(f.dial, 'u');
    expect(hub.send(id, 'a'.repeat(1 << 20))).toBe(true);
  });

  it('tells the page a link closed by the agent, with the refusal, once', () => {
    const got: LinkEvent[] = [];
    const hub = new LinkHub(e => got.push(e));
    const f = fakeDial();
    const id = hub.open(f.dial, 'u');
    f.links[0]!.events.closed(401);
    f.links[0]!.events.closed();
    f.links[0]!.events.message('late');
    expect(got).toEqual([{ id, kind: 'closed', refused: 401 }]);
    expect(hub.size).toBe(0);
  });

  it('keeps a few links at most and closes them all when the page goes', () => {
    const hub = new LinkHub(() => undefined);
    const f = fakeDial();
    for (let i = 0; i < MAX_LINKS + 2; i++) {
      hub.open(f.dial, 'u');
    }
    expect(hub.size).toBe(MAX_LINKS);
    expect(f.links.filter(l => l.closed)).toHaveLength(2);
    hub.closeAll();
    expect(hub.size).toBe(0);
    expect(f.links.every(l => l.closed)).toBe(true);
  });
});
