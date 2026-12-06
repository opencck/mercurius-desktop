import { describe, expect, it } from 'vitest';
import { Connection, type Dial, type LinkEvents, type State } from '../electron/connection.js';

type Timer = { at: number; fn: () => void };

function harness() {
  const links: { url: string; key: string; ev: LinkEvents; sent: string[]; closed: boolean }[] = [];
  const states: [State, string?][] = [];
  const frames: unknown[] = [];
  const timers: Timer[] = [];
  const dial: Dial = (url, key, ev) => {
    const link = { url, key, ev, sent: [] as string[], closed: false };
    links.push(link);
    return { send: (t: string) => { link.sent.push(t); return true; }, close: () => { link.closed = true; } };
  };
  const connection = new Connection(dial, {
    state: (s, d) => states.push(d === undefined ? [s] : [s, d]),
    frame: (f) => frames.push(f),
  }, {
    later: (ms, fn) => { const t = { at: ms, fn }; timers.push(t); return () => { timers.splice(timers.indexOf(t), 1); }; },
  });
  return { connection, links, states, frames, timers };
}

describe('Connection', () => {
  it('connects, reports online and hands over frames it understands', () => {
    const h = harness();
    h.connection.start('wss://a/api/ws', 'mk_x');
    expect(h.links[0]?.key).toBe('mk_x');
    h.links[0]!.ev.open();
    h.links[0]!.ev.message('{"type":"typing"}');
    h.links[0]!.ev.message('garbage');
    expect(h.states).toEqual([['connecting'], ['online']]);
    expect(h.frames).toEqual([{ type: 'typing' }]);
  });

  it('dials again after a break, waiting longer each time and starting over once online', () => {
    const h = harness();
    h.connection.start('wss://a/api/ws', 'k');
    h.links[0]!.ev.closed();
    expect(h.timers.map(t => t.at)).toEqual([1000]);
    h.timers.shift()!.fn();
    h.links[1]!.ev.closed();
    expect(h.timers.map(t => t.at)).toEqual([2000]);
    h.timers.shift()!.fn();
    h.links[2]!.ev.open();
    h.links[2]!.ev.closed();
    expect(h.timers.map(t => t.at)).toEqual([1000]);
  });

  it('never waits longer than a minute', () => {
    const h = harness();
    h.connection.start('wss://a/api/ws', 'k');
    for (let i = 0; i < 12; i++) {
      h.links[i]!.ev.closed();
      h.timers.shift()!.fn();
    }
    h.links[12]!.ev.closed();
    expect(h.timers[0]?.at).toBe(60_000);
  });

  it('stops for good when the agent refuses the key', () => {
    const h = harness();
    h.connection.start('wss://a/api/ws', 'k');
    h.links[0]!.ev.closed(401);
    expect(h.states.at(-1)).toEqual(['refused', '401']);
    expect(h.timers).toEqual([]);
  });

  it('sends only while online', () => {
    const h = harness();
    h.connection.start('wss://a/api/ws', 'k');
    expect(h.connection.send({ type: 'projects' })).toBe(false);
    h.links[0]!.ev.open();
    expect(h.connection.send({ type: 'message', text: 'hi' })).toBe(true);
    expect(h.links[0]!.sent).toEqual(['{"type":"message","text":"hi"}']);
  });

  it('stop closes the link and cancels a pending dial; a late event of the old link changes nothing', () => {
    const h = harness();
    h.connection.start('wss://a/api/ws', 'k');
    const old = h.links[0]!;
    old.ev.closed();
    h.connection.stop();
    expect(h.timers).toEqual([]);
    expect(h.states.at(-1)).toEqual(['idle']);
    old.ev.open();
    old.ev.message('{"type":"typing"}');
    expect(h.frames).toEqual([]);
    expect(h.states.at(-1)).toEqual(['idle']);
  });
});

describe('Connection with a dial of its own', () => {
  it('uses the dial given to start instead of the default one', () => {
    const h = harness();
    const used: string[] = [];
    h.connection.start('wss://a/connect/ws', '', (url, _key, ev) => {
      used.push(url);
      ev.open();
      return { send: () => true, close: () => undefined };
    });
    expect(used).toEqual(['wss://a/connect/ws']);
    expect(h.links).toEqual([]);
    expect(h.states.at(-1)).toEqual(['online']);
  });
});
