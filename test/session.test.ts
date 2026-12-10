import { describe, expect, it } from 'vitest';
import type { Dial, LinkEvents } from '@opencck/mercurius-ui/protocol';
import { liveStream, pendingOf } from '@opencck/mercurius-ui/state';
import { createSession, personalChat } from '../src/renderer/session.js';

type Call = { id: number; method: string; params?: Record<string, unknown> };
type Handler = (params: Record<string, unknown>) => unknown;

const HELLO = {
  protocol: 1, epoch: 'e1', member: { id: 5, name: 'Ann' }, messengers: ['telegram'],
  limits: { text: 10, files: 10, page: 100, chats: 50 }, rights: { agentOwner: true },
};

/** An agent on the other end of a dial: answers calls by method, refuses the rest with -32601. */
function fakeAgent(handlers: Record<string, Handler>, status?: string) {
  const calls: Call[] = [];
  let events: LinkEvents | null = null;
  let up = true;
  const dial: Dial = (_url, _key, ev) => {
    events = ev;
    queueMicrotask(() => ev.open(status));
    return {
      send(text) {
        if (!up) {
          return false;
        }
        const call = JSON.parse(text) as Call;
        calls.push(call);
        const handler = handlers[call.method];
        queueMicrotask(() => {
          if (handler === undefined) {
            ev.message(JSON.stringify({ jsonrpc: '2.0', id: call.id, error: { code: -32601, message: 'method not found' } }));
            return;
          }
          try {
            ev.message(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: handler(call.params ?? {}) }));
          } catch (e) {
            ev.message(JSON.stringify({ jsonrpc: '2.0', id: call.id, error: { code: -32003, message: (e as Error).message } }));
          }
        });
        return true;
      },
      close() {
        events = null;
      },
    };
  };
  return {
    dial,
    calls,
    notify(method: string, params: unknown) {
      events?.message(JSON.stringify({ jsonrpc: '2.0', method, params }));
    },
    breakLink() {
      const ev = events;
      events = null;
      ev?.closed();
    },
    setUp(v: boolean) {
      up = v;
    },
  };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 0));
  }
};
const instant = { later: (_ms: number, fn: () => void) => { const t = setTimeout(fn, 0); return () => clearTimeout(t); } };

describe('the session of a carrier', () => {
  it('greets, lists the chats, loads a chat and applies its live events', async () => {
    const chat = personalChat(5);
    const agent = fakeAgent({
      'app.hello': () => HELLO,
      'chats.list': () => ({ items: [{ id: 'app:1', kind: 'private', project: null, title: 'Plans', archived: false, lastMessageAt: null, canWrite: true, messenger: null }] }),
      'chat.history': (p) => ({ items: p.chat === chat ? [{ id: 'm1', author: 'bot', text: 'Hello', at: '2026-12-10T10:00:00Z' }] : [], next: null }),
    });
    const session = createSession({ dial: agent.dial, server: 'https://a.example' });
    session.start('wss://a.example/connect/ws');
    await session.open(chat);
    await settle();

    expect(agent.calls.map(c => c.method)).toEqual(expect.arrayContaining(['app.hello', 'chats.list', 'chat.history']));
    expect(session.agent.value.connection).toBe('online');
    expect(session.agent.value.member).toEqual({ id: 5, name: 'Ann' });
    expect(Object.keys(session.agent.value.chats)).toEqual(['app:1']);
    expect(session.agent.value.conversations[chat]!.messages.map(m => m.text)).toEqual(['Hello']);

    agent.notify('chat.event', { chat, seq: 1, type: 'stream.start', payload: { stream: 's1', text: 'Wor' } });
    agent.notify('chat.event', { chat, seq: 2, type: 'stream.delta', payload: { stream: 's1', text: 'king' } });
    expect(liveStream(session.agent.value.conversations[chat]!)?.text).toBe('Working');
    agent.notify('chat.event', { chat, seq: 3, type: 'stream.stop', payload: { stream: 's1', text: 'Done', message: 'm2' } });
    expect(session.agent.value.conversations[chat]!.messages.map(m => [m.id, m.text, m.author])).toEqual([['m1', 'Hello', 'bot'], ['m2', 'Done', 'bot']]);
    session.stop();
  });

  it('sends with a clientId, and a retry after a refusal reuses it', async () => {
    const chat = personalChat(5);
    let refuse = true;
    const agent = fakeAgent({
      'app.hello': () => HELLO,
      'chats.list': () => ({ items: [] }),
      'chat.history': () => ({ items: [], next: null }),
      'chat.submit': () => {
        if (refuse) {
          throw new Error('archived');
        }
        return { ack: 'm9', duplicate: false };
      },
    });
    const session = createSession({ dial: agent.dial, server: 'https://a.example', newId: () => 'c-1' });
    session.start('wss://a.example/connect/ws');
    await session.open(chat);
    await settle();

    expect(session.send(chat, '   ')).toBe(false);
    expect(session.send(chat, 'x'.repeat(11))).toBe(false);
    expect(session.send(chat, 'hi')).toBe(true);
    await settle();
    expect(pendingOf(session.agent.value, chat)).toMatchObject([{ clientId: 'c-1', status: 'failed', error: 'archived' }]);

    refuse = false;
    session.retry('c-1');
    await settle();
    const submits = agent.calls.filter(c => c.method === 'chat.submit');
    expect(submits.map(c => c.params?.clientId)).toEqual(['c-1', 'c-1']);
    expect(pendingOf(session.agent.value, chat)).toMatchObject([{ status: 'sent', ack: 'm9' }]);
    // the message shows: the send is done
    agent.notify('chat.event', { chat, seq: 1, type: 'message', payload: { id: 'm9', from: 'ws', member: 5, name: 'Ann', text: 'hi' } });
    expect(pendingOf(session.agent.value, chat)).toEqual([]);
    session.stop();
  });

  it('loads the shown chat again after a reconnect it cannot replay', async () => {
    const chat = personalChat(5);
    let pages = 0;
    const agent = fakeAgent({
      'app.hello': () => HELLO,
      'chats.list': () => ({ items: [] }),
      'chat.history': () => {
        pages++;
        return { items: [], next: null };
      },
    });
    const session = createSession({ dial: agent.dial, server: 'https://a.example', clock: instant });
    session.start('wss://a.example/connect/ws');
    await session.open(chat);
    await settle();
    expect(pages).toBe(1);

    agent.breakLink();
    await settle();
    await settle();
    expect(session.agent.value.connection).toBe('online');
    expect(pages).toBe(2);
    session.stop();
  });

  it('refreshes the list when the agent says the chats changed, and tells a refused call', async () => {
    let lists = 0;
    const agent = fakeAgent({
      'app.hello': () => HELLO,
      'chats.list': () => {
        lists++;
        return { items: [] };
      },
      'chat.stop': () => {
        throw new Error('not yours');
      },
    });
    const session = createSession({ dial: agent.dial, server: 'https://a.example' });
    session.start('wss://a.example/connect/ws');
    await settle();
    agent.notify('chats.changed', {});
    await settle();
    expect(lists).toBe(2);

    await session.stopRun('app:1');
    expect(session.error.value).toBe('not yours');
    session.stop();
  });

  it('says nothing to the agent while the device waits for the owner', async () => {
    const states: string[] = [];
    const agent = fakeAgent({ 'app.hello': () => HELLO }, 'pending');
    const session = createSession({ dial: agent.dial, server: 'https://a.example', onState: (s) => states.push(s) });
    session.start('wss://a.example/connect/ws');
    await session.open(personalChat(5));
    expect(session.send(personalChat(5), 'hi')).toBe(true);
    await settle();
    expect(states).toEqual(['connecting', 'pending']);
    expect(session.agent.value.connection).toBe('pending');
    expect(agent.calls).toEqual([]);
    session.stop();
  });

  it('opens a chat while offline and loads it after the hello', async () => {
    const chat = personalChat(5);
    const agent = fakeAgent({
      'app.hello': () => HELLO,
      'chats.list': () => ({ items: [] }),
      'chat.history': () => ({ items: [{ id: 'm1', author: 'person', member: 5, name: 'Ann', text: 'q', at: null }], next: 4 }),
    });
    const session = createSession({ dial: agent.dial, server: 'https://a.example' });
    await session.open(chat);
    expect(agent.calls).toEqual([]);
    session.start('wss://a.example/connect/ws');
    await settle();
    expect(session.agent.value.conversations[chat]?.older).toBe(4);
    session.stop();
  });
});
