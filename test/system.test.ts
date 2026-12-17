import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';
import { Accounts, MAX_AGENTS, type Agent } from '../electron/accounts.js';
import { saveFile, safeName } from '../electron/files.js';
import type { Cipher } from '../electron/keystore.js';
import { loginFetch } from '../electron/login.js';
import { OfflineFiles } from '../electron/offline-store.js';
import { DEFAULT_PREFS, isPagePref, loadPrefs, placeOf, savePrefs } from '../electron/prefs.js';
import { watchNotices } from '../src/renderer/notices.js';
import { agentAdded, emptyState, eventReceived, helloReceived, newAgent, own, type AgentState, type ClientState } from '@opencck/mercurius-ui/state';

/** a cipher that marks what it encrypted, so a test sees nothing is written in the clear */
const cipher = (available = true): Cipher => ({
  available: () => available,
  encrypt: (t) => Buffer.from('enc:' + Buffer.from(t).toString('base64')),
  decrypt: (d) => {
    const s = d.toString();
    if (!s.startsWith('enc:')) {
      throw new Error('not ours');
    }
    return Buffer.from(s.slice(4), 'base64').toString();
  },
});
const dir = () => mkdtemp(join(tmpdir(), 'mercurius-desktop-'));
const agent = (id: string, server = 'https://a.example'): Agent => ({ id, title: '', server, key: '-----BEGIN PRIVATE KEY-----x', serverKey: 'SHA256:' + 'A'.repeat(43) });

describe('the agents of this computer', () => {
  it('keeps several agents with their keys encrypted and which one is shown', async () => {
    const d = await dir();
    const store = new Accounts(join(d, 'agents.json'), join(d, 'account.json'), cipher());
    expect(await store.load()).toEqual({ items: [], current: null });
    expect(await store.save({ items: [agent('aaaaaaaa1'), agent('bbbbbbbb2', 'https://b.example')], current: 'bbbbbbbb2' })).toBe(true);
    const raw = await readFile(join(d, 'agents.json'), 'utf8');
    expect(raw).not.toContain('BEGIN PRIVATE KEY');
    const back = await store.load();
    expect(back.current).toBe('bbbbbbbb2');
    expect(back.items.map(a => [a.id, a.server, a.key])).toEqual([['aaaaaaaa1', 'https://a.example', '-----BEGIN PRIVATE KEY-----x'], ['bbbbbbbb2', 'https://b.example', '-----BEGIN PRIVATE KEY-----x']]);
  });

  it('moves the one account of an earlier version and writes nothing without system encryption', async () => {
    const d = await dir();
    const legacy = { server: 'https://old.example', key: cipher().encrypt('-----BEGIN old').toString('base64'), serverKey: 'SHA256:' + 'B'.repeat(43) };
    await writeFile(join(d, 'account.json'), JSON.stringify(legacy));
    const store = new Accounts(join(d, 'agents.json'), join(d, 'account.json'), cipher());
    const moved = await store.load();
    expect(moved.items.map(a => [a.server, a.key])).toEqual([['https://old.example', '-----BEGIN old']]);
    expect(moved.current).toBe(moved.items[0]!.id);
    expect((await readdir(d)).sort()).toEqual(['agents.json']);
    const plain = new Accounts(join(d, 'x.json'), join(d, 'y.json'), cipher(false));
    expect(await plain.save({ items: [agent('cccccccc3')], current: null })).toBe(false);
    expect(plain.canSave()).toBe(false);
  });

  it('drops what it cannot read and keeps at most the bound', async () => {
    const d = await dir();
    const items = Array.from({ length: MAX_AGENTS + 3 }, (_, i) => ({ id: 'agent' + String(i).padStart(4, '0'), title: '', server: 's', key: cipher().encrypt('k').toString('base64'), serverKey: 'x' }));
    await writeFile(join(d, 'agents.json'), JSON.stringify({ current: 'nobody', items: [{ id: '../evil', server: 's', key: 'k', serverKey: 'x' }, { id: 'zzzzzzzz9', server: 's', key: 'bm90IG91cnM=', serverKey: 'x' }, ...items] }));
    const loaded = await new Accounts(join(d, 'agents.json'), join(d, 'a.json'), cipher()).load();
    expect(loaded.items.length).toBeLessThanOrEqual(MAX_AGENTS);
    expect(loaded.items.some(a => a.id === '../evil' || a.id === 'zzzzzzzz9')).toBe(false);
    expect(loaded.current).toBe(loaded.items[0]!.id);
  });
});

describe('the chats kept for work without the network', () => {
  it('keeps values encrypted by key and writes nothing after it was wiped', async () => {
    const d = join(await dir(), 'offline', 'aaaaaaaa1');
    const store = new OfflineFiles(d, cipher());
    await store.write('chats', [{ id: 'ws:p1', title: 'secret plans' }]);
    await store.write('chat:ws:p1', [{ id: 'm1', text: 'hello' }]);
    await store.write('../bad key', 1);
    for (const f of await readdir(d)) {
      expect(await readFile(join(d, f), 'utf8')).not.toContain('secret plans');
    }
    expect(new Map(await store.readAll()).get('chats')).toEqual([{ id: 'ws:p1', title: 'secret plans' }]);
    await store.remove('chats');
    expect([...(await store.readAll()).keys()]).toEqual(['chat:ws:p1']);
    const late = store.write('queue', []);
    await store.clear();
    await late;
    await store.write('chats', []);
    expect((await new OfflineFiles(d, cipher()).readAll()).size).toBe(0);
  });

  it('keeps nothing without system encryption', async () => {
    const d = join(await dir(), 'o');
    const store = new OfflineFiles(d, cipher(false));
    await store.write('chats', []);
    expect((await store.readAll()).size).toBe(0);
  });
});

describe('the settings of this computer', () => {
  it('reads defaults, takes only known settings from the page and keeps the window where a screen shows it', async () => {
    const d = await dir();
    const file = join(d, 'prefs.json');
    expect(await loadPrefs(file)).toEqual(DEFAULT_PREFS);
    await savePrefs(file, { ...DEFAULT_PREFS, closeToTray: true, bounds: { x: 10, y: 10, width: 900, height: 700, maximized: false } });
    expect((await loadPrefs(file)).closeToTray).toBe(true);
    expect(isPagePref('autostart', true)).toBe(true);
    expect(isPagePref('bounds', true)).toBe(false);
    expect(isPagePref('autostart', 'yes')).toBe(false);
    const screenArea = { x: 0, y: 0, width: 1920, height: 1080 };
    const at = { x: 10, y: 10, width: 900, height: 700, maximized: false };
    expect(placeOf(at, [screenArea])).toEqual(at);
    expect(placeOf({ ...at, x: 5000 }, [screenArea])).toBeNull();
  });
});

describe('the sign-in through the bot in the main process', () => {
  it('asks only the three entrances on the typed address, small answers', async () => {
    const asked: string[] = [];
    const fetchFn = ((url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? 'GET'} ${url}`);
      return Promise.resolve(new Response(url.endsWith('ways') ? '{"bot":true}' : 'x'.repeat(9000), { status: 200 }));
    }) as unknown as typeof fetch;
    expect(await loginFetch('https://a.example', '/web/login/ways', null, fetchFn)).toEqual({ status: 200, body: '{"bot":true}' });
    expect((await loginFetch('https://a.example', '/web/login/start', '{}', fetchFn)).body).toBe('');
    expect(await loginFetch('https://a.example', '/api/app/files/x', null, fetchFn)).toEqual({ status: 0, body: '' });
    expect(await loginFetch('http://evil.example', '/web/login/ways', null, fetchFn)).toEqual({ status: 0, body: '' });
    expect(await loginFetch('https://a.example', '/web/login/poll', 'x'.repeat(5000), fetchFn)).toEqual({ status: 0, body: '' });
    expect(asked).toEqual(['GET https://a.example/web/login/ways', 'POST https://a.example/web/login/start']);
  });
});

describe('saving a file of the agent', () => {
  it('saves only a ticket path where the person chose, with a clean name', async () => {
    const T = '/api/app/files/' + 'a'.repeat(32);
    const fetchFn = (() => Promise.resolve(new Response(new Uint8Array([1, 2, 3])))) as unknown as typeof fetch;
    const written: [string, number][] = [];
    const write = async (target: string, parts: AsyncIterable<Uint8Array>) => {
      let size = 0;
      for await (const part of parts) {
        size += part.length;
      }
      written.push([target, size]);
    };
    const suggested: string[] = [];
    const choose = (s: string) => {
      suggested.push(s);
      return Promise.resolve('C:/Downloads/' + s);
    };
    expect(await saveFile('https://a', T, '../../evil<>.txt', choose, write, fetchFn)).toEqual({ saved: true, target: 'C:/Downloads/evil__.txt' });
    expect(written).toEqual([['C:/Downloads/evil__.txt', 3]]);
    expect(await saveFile('https://a', '/etc/passwd', 'x', choose, write, fetchFn)).toEqual({ saved: false, cancelled: false });
    expect(await saveFile('https://a', T, 'x', () => Promise.resolve(null), write, fetchFn)).toEqual({ saved: false, cancelled: true });
    expect(safeName('')).toBe('file');
    expect(safeName('a\u0001b.txt')).toBe('a_b.txt');
    expect(safeName('...hidden')).toBe('hidden');
    // a right-to-left mark would make an .exe look like a .pdf; trailing dots and spaces go
    expect(safeName('report‮fdp.exe')).toBe('report_fdp.exe');
    expect(safeName('run.exe. . ')).toBe('run.exe');
  });
});

describe('notifications of the system', () => {
  it('tells a live message of someone else, a card, and the end of a turn without a message', async () => {
    let s: ClientState = helloReceived(agentAdded(emptyState(), newAgent('main', 'https://a')), 'main', {
      protocol: 1, epoch: 'e', member: { id: 5, name: 'Ann' }, messengers: [], limits: { text: 10, files: 1, page: 10, chats: 10 }, rights: { agentOwner: true }, features: [], manage: [],
    });
    const state = ref<AgentState | null>(own(s.agents, 'main')!);
    const told: { title: string; body: string; chat: string }[] = [];
    const stop = watchNotices(state, n => told.push(n), () => ({ card: 'CARD', finished: 'DONE', file: 'FILE', agent: 'Mercurius' }));
    const apply = async (e: Parameters<typeof eventReceived>[2]) => {
      s = eventReceived(s, 'main', e, 'Mercurius');
      state.value = own(s.agents, 'main')!;
      await nextTick();
    };
    await apply({ type: 'message', chat: 'ws:p5', seq: 1, message: { id: 'm1', author: 'person', member: 5, name: 'Ann', text: 'mine', replyTo: null, buttons: [], files: [], at: null, editedAt: null } });
    await apply({ type: 'status', chat: 'ws:p5', seq: 2, status: 'working' });
    await apply({ type: 'message', chat: 'ws:p5', seq: 3, message: { id: 'm2', author: 'bot', member: null, name: '', text: 'Done it', replyTo: null, buttons: [], files: [], at: null, editedAt: null } });
    await apply({ type: 'status', chat: 'ws:p5', seq: 4, status: 'idle' });
    await apply({ type: 'message', chat: 'ws:p5', seq: 5, message: { id: 'm3', author: 'bot', member: null, name: '', text: 'Allow?', replyTo: null, buttons: [[{ text: 'Yes', data: 'y' }]], files: [], at: null, editedAt: null } });
    await apply({ type: 'status', chat: 'ws:p5', seq: 6, status: 'working' });
    await apply({ type: 'status', chat: 'ws:p5', seq: 7, status: 'idle' });
    expect(told.map(n => n.body)).toEqual(['Done it', 'CARD', 'DONE']);
    expect(told.every(n => n.chat === 'ws:p5' && n.title === 'Mercurius')).toBe(true);
    stop();
  });
});
