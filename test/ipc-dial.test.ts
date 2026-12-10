import { describe, expect, it } from 'vitest';
import type { LinkEvents } from '@opencck/mercurius-ui/protocol';
import type { LinkEvent } from '../src/shared/bridge.js';
import { ipcDial } from '../src/renderer/ipc-dial.js';

function fakeBridge(number = 7) {
  const sent: [number, string][] = [];
  const closed: number[] = [];
  let listener: ((e: LinkEvent) => void) | null = null;
  let answer: (n: number) => void = () => undefined;
  return {
    sent, closed,
    bridge: {
      openLink: () => new Promise<number>((r) => { answer = r; }),
      send: (id: number, text: string) => { sent.push([id, text]); },
      closeLink: (id: number) => { closed.push(id); },
      onLink: (fn: (e: LinkEvent) => void) => { listener = fn; return () => { listener = null; }; },
    },
    answer: () => answer(number),
    emit: (e: LinkEvent) => listener?.(e),
    get listening() { return listener !== null; },
  };
}

function recorder() {
  const seen = { open: 0, messages: [] as string[], closed: [] as (number | undefined)[] };
  const events: LinkEvents = { open: () => { seen.open++; }, message: (t) => { seen.messages.push(t); }, closed: (r) => { seen.closed.push(r); } };
  return { seen, events };
}

const tick = () => new Promise(r => setTimeout(r, 0));

describe('the link of the page over the bridge', () => {
  it('takes the events of its own link only, also those that came before its number', async () => {
    const f = fakeBridge();
    const r = recorder();
    const ready: string[] = [];
    const link = ipcDial(f.bridge, (s) => ready.push(s))('', '', r.events);
    f.emit({ id: 7, kind: 'ready', status: 'active', policy: { ping: 25, pong: 10 } });
    f.emit({ id: 7, kind: 'open' });
    f.answer();
    await tick();
    f.emit({ id: 3, kind: 'message', text: 'other' });
    f.emit({ id: 7, kind: 'message', text: 'mine' });
    expect(ready).toEqual(['active']);
    expect(r.seen).toEqual({ open: 1, messages: ['mine'], closed: [] });

    expect(link.send('x')).toBe(true);
    expect(link.send('я'.repeat(600_000))).toBe(false);
    expect(f.sent).toEqual([[7, 'x']]);

    f.emit({ id: 7, kind: 'closed', refused: 401 });
    expect(r.seen.closed).toEqual([401]);
    expect(f.listening).toBe(false);
    expect(link.send('y')).toBe(false);
  });

  it('cannot send before the main process gave the number', () => {
    const f = fakeBridge();
    const link = ipcDial(f.bridge, () => undefined)('', '', recorder().events);
    expect(link.send('x')).toBe(false);
  });

  it('is refused when the main process has no account', async () => {
    const f = fakeBridge(0);
    const r = recorder();
    ipcDial(f.bridge, () => undefined)('', '', r.events);
    f.answer();
    await tick();
    expect(r.seen.closed).toEqual([403]);
  });

  it('closes a link the page dropped, even when its number comes later', async () => {
    const f = fakeBridge();
    const r = recorder();
    const link = ipcDial(f.bridge, () => undefined)('', '', r.events);
    link.close();
    f.answer();
    await tick();
    expect(f.closed).toEqual([7]);
    expect(r.seen.closed).toEqual([]);
  });
});
