import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { changed, eventOf, Machine, policyFile, policyOf, widens, type Spawner, type StripNotice } from '../electron/machine.js';
import { COLOURS, goingOf, withDot } from '../electron/tray-badge.js';
import type { MachineView } from '../src/shared/bridge.js';

const empty = policyOf({});

describe('the policy of the built-in machine client', () => {
  it('reads only known fields and writes back only what is set', () => {
    const p = policyOf({ shells: ['bash', 'zsh'], files: ['C:/work'], network: ['db.example:5432', 'bad entry'], projects: { '12': 'C:/game', x: 'D:/' }, extra: 1 });
    expect(p).toEqual({ shells: ['bash'], cwd: [], files: ['C:/work'], network: ['db.example:5432'], projects: { 12: 'C:/game' } });
    expect(JSON.parse(policyFile(p))).toEqual({ shells: ['bash'], files: ['C:/work'], network: ['db.example:5432'], projects: { 12: 'C:/game' } });
    expect(policyFile(empty)).toBe('{}');
  });

  it('knows a change that gives the agent more', () => {
    const narrow = { ...empty, shells: ['bash'], files: ['C:/a'] };
    expect(widens(narrow, { ...narrow, network: ['x:1'] }, false, false)).toBe(true);
    expect(widens(narrow, { ...narrow, files: [] }, false, false)).toBe(true);
    expect(widens(narrow, { ...narrow, shells: [] }, false, false)).toBe(true);
    expect(widens(narrow, { ...narrow, projects: { 1: 'C:/p' } }, false, false)).toBe(true);
    expect(widens(narrow, narrow, false, true)).toBe(true);
    expect(widens(narrow, { ...narrow, files: [] , shells: ['bash'] }, false, false)).toBe(true);
    expect(widens({ ...narrow, network: ['x:1'] }, narrow, true, false)).toBe(false);
    // the microphone hears the people near the computer: turning it on asks too, turning it off does not
    expect(widens(narrow, narrow, false, false, false, true)).toBe(true);
    expect(widens(narrow, narrow, false, false, true, false)).toBe(false);
    // spec: brief/skills-mcp.md#согласие-и-проверка (main repository) — skills turned on again are a wider access
    expect(widens(narrow, narrow, false, false, false, false, false, true)).toBe(true);
    expect(widens(narrow, narrow, false, false, false, false, true, false)).toBe(false);
    expect(widens(narrow, narrow, false, false, false, false, true, true, false, true)).toBe(true);
  });

  it('turns the asks of the window into exact changes', () => {
    const now = { policy: empty, screen: false, audio: false, skills: true, mcp: true, dir: null, watch: true, listen: true, system: true };
    expect(changed(now, { op: 'addFolder' }, 'C:/work')?.policy.files).toEqual(['C:/work']);
    expect(changed(now, { op: 'audio', on: true }, null)).toMatchObject({ audio: true, what: 'microphone: on' });
    expect(changed(now, { op: 'skills', on: false }, null)).toMatchObject({ skills: false, what: 'skills of the folders: off' });
    expect(changed(now, { op: 'mcp', on: false }, null)).toMatchObject({ mcp: false, what: 'MCP of the folders: off' });
    expect(changed(now, { op: 'addFolder' }, null)).toBeNull();
    expect(changed(now, { op: 'addNetwork', entry: 'evil host:22' }, null)).toBeNull();
    expect(changed(now, { op: 'addNetwork', entry: '10.0.0.0/8:*' }, null)?.policy.network).toEqual(['10.0.0.0/8:*']);
    expect(changed(now, { op: 'shells', shells: ['cmd', 'rm -rf'] }, null)?.policy.shells).toEqual(['cmd']);
    expect(changed(now, { op: 'projectFolder', project: '7', name: 'Game' }, 'C:/game')).toMatchObject({ policy: { projects: { 7: 'C:/game' } }, what: 'project #7 (Game): C:/game' });
    expect(changed(now, { op: 'projectFolder', project: '../x', name: 'x' }, 'C:/game')).toBeNull();
    expect(changed(now, { op: 'workDir' }, 'D:/w')?.dir).toBe('D:/w');
    expect(changed({ ...now, policy: { ...empty, projects: { 7: 'C:/g' } } }, { op: 'unbindProject', project: '7' }, null)?.policy.projects).toEqual({});
  });

  it('reads the events of the client and nothing else', () => {
    expect(eventOf('{"event":"state","at":"2026-12-11T10:00:00Z","state":"online","nested":{"a":1}}'))
      .toEqual({ event: 'state', at: '2026-12-11T10:00:00Z', fields: { event: 'state', at: '2026-12-11T10:00:00Z', state: 'online' } });
    expect(eventOf('Connected to the agent.')).toBeNull();
    expect(eventOf('{"event":"<script>"}')).toBeNull();
    expect(eventOf('[1,2]')).toBeNull();
  });
});

/** a child process that the test drives */
function fakeChild() {
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: () => child.emit('exit', null) });
  const written: string[] = [];
  child.stdin.on('data', (d: Buffer) => {
    const line = d.toString().trim();
    written.push(line);
    if (line === 'quit') {
      child.emit('exit', 0);
    }
  });
  return { child, written, say: (e: Record<string, unknown>) => child.stdout.write(JSON.stringify({ at: '2026-12-11T10:00:00Z', ...e }) + '\n') };
}

describe('the built-in machine client', () => {
  async function machine() {
    const home = await mkdtemp(join(tmpdir(), 'mercurius-connect-'));
    const children: ReturnType<typeof fakeChild>[] = [];
    const runs: string[][] = [];
    const envs: Record<string, string>[] = [];
    const views: MachineView[] = [];
    const timers: (() => void)[] = [];
    const strips: StripNotice[] = [];
    const spawner: Spawner = (_file, args, env) => {
      runs.push(args);
      envs.push(env);
      const c = fakeChild();
      children.push(c);
      return c.child as never;
    };
    const m = new Machine({ binary: 'connect', home, defaultDir: 'C:/Users/me', spawn: spawner, changed: v => views.push(v), strip: n => strips.push(n), liveIsNew: () => undefined, later: (_ms, fn) => { timers.push(fn); return () => undefined; } });
    await m.load();
    return { m, home, children, runs, envs, views, timers, strips };
  }
  /** waits until the events written to the fake child were read */
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) {
      await new Promise(r => setTimeout(r, 5));
    }
  };

  it('joins with the code in its own folder and follows the state of the client', async () => {
    const x = await machine();
    await x.m.join('https://a.example', 'SHA256:' + 'a'.repeat(64), 'c0de');
    // the code goes in the environment: the command line of a process is readable by other users
    expect(x.runs[0]).toEqual(['--home', x.home, '--events', 'join', '--dir', 'C:/Users/me', '--screen', '--audio', '--watch', '--listen', '--audio-system', '--yes', '--server', 'https://a.example', '--server-key', 'SHA256:' + 'a'.repeat(64)]);
    expect(x.envs[0]).toEqual({ MERCURIUS_CONNECT_CODE: 'c0de' });
    x.children[0]!.say({ event: 'ready', device: 'm1', name: 'PC', status: 'active', fingerprint: 'SHA256:b' });
    x.children[0]!.say({ event: 'exec', phase: 'start', shell: 'cmd', command: 'dir' });
    await until(() => x.m.view().journal.length === 2);
    const v = x.m.view();
    expect([v.state, v.enabled, v.device?.name, v.device?.id]).toEqual(['online', true, 'PC', 1]);
    expect(v.journal.map(e => e.event)).toEqual(['ready', 'exec']);
    expect(JSON.parse(await readFile(join(x.home, 'desktop.json'), 'utf8'))).toMatchObject({ enabled: true });
  });

  it('starts again after a crash, not after the agent refused it, and stops softly', async () => {
    const x = await machine();
    await writeFile(join(x.home, 'device.key'), 'key');
    await x.m.setEnabled(true);
    expect(x.runs[0]).toEqual(['--home', x.home, '--events', 'run', '--dir', 'C:/Users/me', '--screen', '--audio', '--watch', '--listen', '--audio-system']);
    x.children[0]!.child.emit('exit', 1);
    expect(x.m.view().state).toBe('offline');
    x.timers.shift()!();
    expect(x.runs).toHaveLength(2);
    x.children[1]!.say({ event: 'state', state: 'refused', detail: 'revoked' });
    await until(() => x.m.view().state === 'refused');
    x.children[1]!.child.emit('exit', 1);
    expect(x.m.view()).toMatchObject({ state: 'refused', enabled: false });
    expect(x.timers).toHaveLength(0);

    await x.m.setEnabled(true);
    x.children[2]!.say({ event: 'paused', paused: true });
    await until(() => x.m.view().paused);
    expect(x.m.view().paused).toBe(true);
    await x.m.setEnabled(false);
    expect(x.children[2]!.written).toContain('quit');
    expect(x.m.view().state).toBe('off');
  });

  it('writes the policy the person chose, reloads it, and restarts for the screen', async () => {
    const x = await machine();
    await writeFile(join(x.home, 'device.key'), 'key');
    await x.m.setEnabled(true);
    await x.m.apply({ ...empty, files: ['C:/work'] }, true, null, true);
    expect(JSON.parse(await readFile(join(x.home, 'policy.json'), 'utf8'))).toEqual({ files: ['C:/work'] });
    expect(x.children[0]!.written).toEqual(['reload']);
    await x.m.apply({ ...empty, files: ['C:/work'] }, false, null, false);
    expect(x.children[0]!.written).toContain('quit');
    expect(x.runs.at(-1)).toEqual(['--home', x.home, '--events', 'run', '--dir', 'C:/Users/me', '--watch', '--listen', '--audio-system']);
    await x.m.apply({ ...empty, files: ['C:/work'] }, true, null, true);
    expect(x.runs.at(-1)).toEqual(['--home', x.home, '--events', 'run', '--dir', 'C:/Users/me', '--screen', '--audio', '--watch', '--listen', '--audio-system']);
    expect(x.m.view().audio).toBe(true);
    // the skills are a flag of the client too: turned off, the client starts again without them
    await x.m.apply({ ...empty, files: ['C:/work'] }, true, null, true, false);
    expect(x.runs.at(-1)).toEqual(['--home', x.home, '--events', 'run', '--dir', 'C:/Users/me', '--screen', '--audio', '--watch', '--listen', '--audio-system', '--no-skills']);
    expect(x.m.view().skills).toBe(false);
    await x.m.apply({ ...empty, files: ['C:/work'] }, true, null, true, true, false);
    expect(x.runs.at(-1)).toEqual(['--home', x.home, '--events', 'run', '--dir', 'C:/Users/me', '--screen', '--audio', '--watch', '--listen', '--audio-system', '--no-mcp']);
  });

  // decision of the owner of the project: a new computer shares the screen and the microphone unless the person
  // switches them off; a choice already made stays
  it('shares the screen and the microphone by default and keeps a choice made before', async () => {
    const fresh = await machine();
    expect(fresh.m.view()).toMatchObject({ screen: true, audio: true, skills: true, mcp: true });
    const before = await mkdtemp(join(tmpdir(), 'mercurius-connect-'));
    await writeFile(join(before, 'desktop.json'), JSON.stringify({ enabled: false, screen: false, dir: null }));
    const kept = new Machine({ binary: 'connect', home: before, defaultDir: 'C:/Users/me', spawn: () => { throw new Error('no start'); }, changed: () => undefined, strip: () => undefined, liveIsNew: () => undefined, later: () => () => undefined });
    await kept.load();
    expect(kept.view()).toMatchObject({ screen: false, audio: true });
  });

  // the client tells when the agent starts with the screen and each action, never that it is done: the strip goes
  // off after a quiet while, not at the next restart
  it('takes the strip of the screen away when the agent no longer acts', async () => {
    const x = await machine();
    await writeFile(join(x.home, 'device.key'), 'key');
    await x.m.setEnabled(true);
    x.children[0]!.say({ event: 'screen', phase: 'start', action: 'shot' });
    await until(() => x.m.view().screenActive);
    expect(x.m.view().screenActive).toBe(true);
    x.children[0]!.say({ event: 'screen', phase: 'act', action: 'click' });
    await until(() => x.m.view().journal.length === 2);
    // only the last action's quiet while counts
    x.timers.shift()!();
    expect(x.m.view().screenActive).toBe(true);
    x.timers.shift()!();
    expect(x.m.view().screenActive).toBe(false);
  });

  // spec: brief/connections.md#живой-экран-и-звук (main repository) — the mark in the tray
  it('knows when the agent runs commands and a moment after the last one', async () => {
    const x = await machine();
    await writeFile(join(x.home, 'device.key'), 'key');
    await x.m.setEnabled(true);
    x.children[0]!.say({ event: 'exec', phase: 'start', id: 1, command: 'a' });
    x.children[0]!.say({ event: 'exec', phase: 'start', id: 2, command: 'b' });
    x.children[0]!.say({ event: 'exec', phase: 'end', id: 1, command: 'a' });
    await until(() => x.m.view().journal.length === 3);
    expect([x.m.view().working, x.timers.length], 'the second goes on').toEqual([true, 0]);
    x.children[0]!.say({ event: 'exec', phase: 'end', id: 2, command: 'b' });
    await until(() => x.timers.length === 1);
    x.timers.shift()!();
    expect(x.m.view().working).toBe(false);
  });

  it('knows when the agent records the microphone', async () => {
    const x = await machine();
    await writeFile(join(x.home, 'device.key'), 'key');
    await x.m.apply(empty, false, null, true);
    await x.m.setEnabled(true);
    x.children[0]!.say({ event: 'audio', phase: 'start', seconds: 5 });
    await until(() => x.m.view().audioActive);
    x.children[0]!.say({ event: 'audio', phase: 'done', seconds: 5 });
    await until(() => !x.m.view().audioActive);
    x.m.audioOff();
    expect(x.children[0]!.written).toContain('audio-off');
  });

  // spec: brief/connections.md#живой-экран-и-звук (main repository) — the strip tells a start and an end, the view tells
  // who watches until it is over
  it('tells who sees the screen and hears the sound live', async () => {
    const x = await machine();
    await writeFile(join(x.home, 'device.key'), 'key');
    await x.m.setEnabled(true);
    const say = x.children[0]!.say;
    say({ event: 'watch', phase: 'start', id: 1, kind: 'screen', source: '2', viewer: 'Vera' });
    say({ event: 'watch', phase: 'start', id: 2, kind: 'audio', source: 'both', viewer: 'Vera' });
    await until(() => x.m.view().watching.sound.length === 1);
    expect(x.m.view().watching).toEqual({ screen: ['Vera'], sound: ['Vera'] });
    say({ event: 'watch', phase: 'end', id: 1, kind: 'screen', source: '2', viewer: 'Vera' });
    say({ event: 'screen', phase: 'start', action: 'shot' });
    say({ event: 'screen', phase: 'act', action: 'click' });
    await until(() => x.m.view().journal.length === 5);
    expect(x.strips).toEqual([
      { by: 'person', name: 'Vera', screen: true, sound: false },
      { by: 'person', name: 'Vera', screen: true, sound: true },
      { by: 'person', name: 'Vera', screen: false, sound: true },
      { by: 'agent', screen: true, sound: false },
    ]);
    await x.m.watchOff();
    expect(x.children[0]!.written).toContain('watch-off');
    expect(x.m.view()).toMatchObject({ watch: false, listen: false, system: false });
    say({ event: 'watch', phase: 'off' });
    await until(() => x.m.view().watching.sound.length === 0);
    expect(x.m.view().watching.sound).toEqual([]);
  });

  it('tells a computer joined before that people may look at it live now, once', async () => {
    const home = await mkdtemp(join(tmpdir(), 'mercurius-connect-'));
    await writeFile(join(home, 'device.key'), 'key');
    await writeFile(join(home, 'desktop.json'), JSON.stringify({ enabled: true, screen: true }));
    let told = 0;
    const start = async () => {
      const m = new Machine({ binary: 'connect', home, defaultDir: 'C:/Users/me', spawn: () => { throw new Error('no start'); }, changed: () => undefined, strip: () => undefined, liveIsNew: () => { told += 1; }, later: () => () => undefined });
      await m.load();
    };
    await start();
    await start();
    expect(told).toBe(1);
  });

  it('puts a dot of its colour in the corner of the tray icon', () => {
    const plain = new Uint8Array(16 * 16 * 4).fill(9);
    const got = withDot(plain, 16, 16, 'both');
    expect([...got.slice((12 * 16 + 12) * 4, (12 * 16 + 12) * 4 + 4)]).toEqual([COLOURS.both[2], COLOURS.both[1], COLOURS.both[0], 255]);
    expect([...got.slice(0, 4)]).toEqual([9, 9, 9, 9]);
    expect([goingOf(true, true), goingOf(true, false), goingOf(false, true), goingOf(false, false)]).toEqual(['both', 'screen', 'sound', null]);
  });
});
