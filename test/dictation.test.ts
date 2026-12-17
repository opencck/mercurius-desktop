import { EventEmitter } from 'node:events';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { LocalDictation, MODEL } from '../electron/dictation.js';

/** A companion that answers as the real one: ready, then a partial per piece of sound and a final at the end. */
function companion() {
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: () => child.emit('exit', null) });
  const got: Record<string, unknown>[] = [];
  let heard = 0;
  const say = (m: Record<string, unknown>): void => void child.stdout.write(JSON.stringify(m) + '\n');
  child.stdin.on('data', (d: Buffer) => {
    for (const line of d.toString().split('\n').filter(Boolean)) {
      const m = JSON.parse(line) as Record<string, unknown>;
      got.push(m);
      if (m.type === 'audio') {
        say({ type: 'partial', text: 'слово'.repeat(1) + ' ' + String(++heard) });
      } else if (m.type === 'end') {
        say({ type: 'final', text: 'Всё сказанное.' });
      }
    }
  });
  return { child, got, say };
}

async function setup(answer = true) {
  const models = await mkdtemp(join(tmpdir(), 'mercurius-tinyasr-'));
  for (const f of MODEL.files) {
    await writeFile(join(models, f), 'x');
  }
  const children: ReturnType<typeof companion>[] = [];
  const args: string[][] = [];
  let changed = 0;
  const d = new LocalDictation({
    binary: 'tinyasr',
    models,
    lang: () => 'en-US',
    spawn: (_file, a) => {
      args.push(a);
      const c = companion();
      children.push(c);
      if (answer) {
        setTimeout(() => c.say({ type: 'ready', model: 'tinyasr-en-ru-uk', langs: ['en', 'ru', 'uk'] }), 1);
      }
      return c.child as never;
    },
    later: () => () => undefined,
    changed: () => void changed++,
  });
  return { d, models, children, args, changed: () => changed };
}

const tick = () => new Promise(r => setTimeout(r, 10));

describe('the local dictation of the desktop client', () => {
  it('names its model only when the companion and its files are there', async () => {
    const x = await setup();
    expect(x.d.models().map(m => m.id)).toEqual([MODEL.id]);
    const none = new LocalDictation({ binary: null, models: x.models, lang: () => 'ru', spawn: () => { throw new Error('no'); }, later: () => () => undefined, changed: () => undefined });
    expect(none.models()).toEqual([]);
    const empty = new LocalDictation({ binary: 'tinyasr', models: join(x.models, 'none'), lang: () => 'ru', spawn: () => { throw new Error('no'); }, later: () => () => undefined, changed: () => undefined });
    expect(empty.models()).toEqual([]);
  });

  it('starts the companion with the folder of the model, gives it the sound and takes its text', async () => {
    const x = await setup();
    expect(await x.d.open('local:other')).toBe(false);
    expect(await x.d.open(MODEL.id)).toBe(true);
    expect(x.args[0]).toEqual(['--models', x.models]);
    // the language of the interface first; two passes at most
    expect(x.children[0]!.got[0]).toEqual({ type: 'start', langs: ['en', 'ru'] });
    x.d.send('AAAA');
    await tick();
    expect(x.d.send('AAAA')).toMatch(/^слово \d$/);
    // not base64, or more than two seconds: not passed on
    expect(x.d.send('a b')).toBeNull();
    expect(x.d.send('A'.repeat(90_004))).toBeNull();
    expect(await x.d.close()).toBe('Всё сказанное.');
    expect(x.d.send('AAAA')).toBeNull();
    // the same companion serves the next dictation
    expect(await x.d.open(MODEL.id)).toBe(true);
    expect(x.children).toHaveLength(1);
    x.d.stop();
  });

  it('ends a dictation with no text when the companion falls, and gives up after three falls', async () => {
    const x = await setup();
    await x.d.open(MODEL.id);
    x.children[0]!.child.kill();
    expect(await x.d.close()).toBeNull();
    await x.d.open(MODEL.id);
    x.children[1]!.child.kill();
    await x.d.open(MODEL.id);
    x.children[2]!.child.kill();
    expect(x.changed()).toBe(1);
    expect(x.d.models()).toEqual([]);
    expect(await x.d.open(MODEL.id)).toBe(false);
  });

  it('counts a companion that cannot start as a fall', async () => {
    const x = await setup(false);
    const opening = x.d.open(MODEL.id);
    x.children[0]!.child.emit('error', new Error('ENOENT'));
    expect(await opening).toBe(false);
    // started again on the next dictation, not left as a failed start
    const again = x.d.open(MODEL.id);
    expect(x.children).toHaveLength(2);
    x.children[1]!.child.emit('error', new Error('ENOENT'));
    expect(await again).toBe(false);
  });

  it('does not open while the model does not load', async () => {
    const x = await setup(false);
    const opening = x.d.open(MODEL.id);
    x.children[0]!.child.kill();
    expect(await opening).toBe(false);
  });
});
