// Local dictation: the companion `mercurius-tinyasr` (GPL, its own process) recognises the dictation on this computer.
// The main process starts it on the first dictation with a local model and keeps one for the app; one dictation at a
// time. The page gets a narrow door: the models, open, send sound, close, cancel — never a path or an argument. The
// sound goes nowhere but the companion; when it fails the page says so and sends nothing to the server.
// spec: brief/client-app.md#локальная-диктовка (main repository)
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export type DictationSpawner = (file: string, args: string[]) => ChildProcessWithoutNullStreams;

export interface LocalModel {
  id: string;
  title: string;
  traits: string[];
}

export interface DictationHost {
  /** the companion of this system; null — not in this installation */
  binary: string | null;
  /** the folder of its model */
  models: string;
  spawn: DictationSpawner;
  /** the language of the interface: it goes first */
  lang(): string;
  later(ms: number, fn: () => void): () => void;
  /** the models changed (the companion came up or fell for good): the page reads them again */
  changed(): void;
}

/** the model the installer carries; its files are checked again by the companion */
export const MODEL = { id: 'local:tinyasr-en-ru-uk', title: 'tinyasr (ru, en, uk)', files: ['en-ru-uk.tzf.gz', 'silero_vad.onnx.gz'], langs: ['ru', 'en', 'uk'] };
/** the most base64 of one piece of sound: two seconds of 16 kHz 16-bit mono, with room */
const MAX_PIECE = 90_000;
/** the most sound waiting for the companion: a few seconds of it */
const MAX_QUEUED = 1_000_000;
/** how long the model may load */
const READY_MS = 30_000;
/** how long the last text may take after the end */
const FINAL_MS = 15_000;
/** a dictation with no sound for so long is dropped */
const IDLE_MS = 30_000;
/** failures in a row after which the model is unavailable until the app starts again */
const FAILURES = 3;

type Waiter = (text: string | null) => void;

export class LocalDictation {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<boolean> | null = null;
  private failures = 0;
  /** the dictation under way: its number, the text so far, what waits for its end */
  private current: { id: number; text: string; final: Waiter | null } | null = null;
  private next = 0;
  private idle: (() => void) | null = null;

  constructor(private readonly host: DictationHost) {}

  /** The models of this computer: the one the installer carries, while the companion has not failed for good. */
  models(): LocalModel[] {
    if (this.host.binary === null || this.failures >= FAILURES || !MODEL.files.every(f => existsSync(join(this.host.models, f)))) {
      return [];
    }
    return [{ id: MODEL.id, title: MODEL.title, traits: ['stream'] }];
  }

  private start(): Promise<boolean> {
    if (this.ready !== null) {
      return this.ready;
    }
    const binary = this.host.binary;
    if (binary === null) {
      return Promise.resolve(false);
    }
    this.ready = new Promise<boolean>((resolve) => {
      let settled = false;
      const settle = (ok: boolean): void => {
        if (!settled) {
          settled = true;
          resolve(ok);
        }
      };
      let child: ChildProcessWithoutNullStreams;
      try {
        child = this.host.spawn(binary, ['--models', this.host.models]);
      } catch {
        this.failed();
        settle(false);
        return;
      }
      this.child = child;
      const stopWaiting = this.host.later(READY_MS, () => {
        settle(false);
        child.kill();
      });
      // a companion that cannot start (missing, not allowed) gives no exit: it counts as a fall here
      child.on('error', () => {
        stopWaiting();
        settle(false);
        if (this.child === child) {
          this.child = null;
          this.ready = null;
          this.failed();
          this.current?.final?.(null);
          this.current = null;
        }
      });
      // a companion gone before its exit is heard: a write to it is lost, not a crash of the app
      child.stdin.on('error', () => undefined);
      child.on('exit', () => {
        stopWaiting();
        settle(false);
        if (this.child === child) {
          this.child = null;
          this.ready = null;
          this.failed();
          // the dictation under way has no end
          this.current?.final?.(null);
          this.current = null;
        }
      });
      child.stdout.setEncoding('utf8');
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
      lines.on('line', (line) => {
        let m: { type?: unknown; text?: unknown };
        try {
          m = JSON.parse(line.slice(0, 1_000_000)) as typeof m;
        } catch {
          return;
        }
        if (m.type === 'ready') {
          stopWaiting();
          settle(true);
        } else if (m.type === 'partial' && typeof m.text === 'string' && this.current !== null) {
          this.current.text = m.text.slice(0, 20_000);
        } else if ((m.type === 'final' || m.type === 'error') && this.current?.final != null) {
          const done = this.current.final;
          this.current.final = null;
          if (m.type === 'final') {
            // a dictation that came to its end: the falls before it are no longer in a row
            this.failures = 0;
          }
          done(m.type === 'final' && typeof m.text === 'string' ? m.text.slice(0, 20_000) : null);
        }
      });
      // what the companion says on stderr stays out of the page
      child.stderr.resume();
    });
    return this.ready;
  }

  private failed(): void {
    this.failures++;
    if (this.failures === FAILURES) {
      this.host.changed();
    }
  }

  private write(message: Record<string, unknown>): boolean {
    if (this.child === null || !this.child.stdin.writable) {
      return false;
    }
    this.child.stdin.write(JSON.stringify(message) + '\n');
    return true;
  }

  private touch(): void {
    this.idle?.();
    this.idle = this.host.later(IDLE_MS, () => this.cancel());
  }

  /** Starts a dictation of the model; a dictation under way is dropped. */
  async open(model: string): Promise<boolean> {
    if (model !== MODEL.id || this.models().length === 0) {
      return false;
    }
    this.cancel();
    if (!(await this.start())) {
      return false;
    }
    const lang = this.host.lang().slice(0, 2).toLowerCase();
    // the language of the interface first, then Russian and English: each language is a pass of the recogniser
    const langs = [...new Set([lang, 'ru', 'en'])].filter(l => MODEL.langs.includes(l)).slice(0, 2);
    this.current = { id: ++this.next, text: '', final: null };
    this.write({ type: 'start', langs });
    this.touch();
    return true;
  }

  /** Gives sound of the dictation; the text heard so far, null — there is no dictation. */
  send(pcm: string): string | null {
    if (this.current === null || pcm.length > MAX_PIECE || !/^[A-Za-z0-9+/]*={0,2}$/.test(pcm)) {
      return null;
    }
    // the companion falls behind: sound beyond what it has not read yet is not queued without end
    if ((this.child?.stdin.writableLength ?? 0) > MAX_QUEUED) {
      return this.current.text;
    }
    this.write({ type: 'audio', pcm });
    this.touch();
    return this.current.text;
  }

  /** Ends the dictation: its whole text, null — the companion gave none. */
  close(): Promise<string | null> {
    const current = this.current;
    if (current === null || this.child === null) {
      this.current = null;
      return Promise.resolve(null);
    }
    this.idle?.();
    this.idle = null;
    const ended = new Promise<string | null>((resolve) => {
      const stop = this.host.later(FINAL_MS, () => finish(null));
      const finish = (text: string | null): void => {
        stop();
        if (this.current === current) {
          this.current = null;
        }
        resolve(text);
      };
      // waits before the end is written: the answer may come at once
      current.final = finish;
    });
    this.write({ type: 'end' });
    return ended;
  }

  cancel(): void {
    this.idle?.();
    this.idle = null;
    if (this.current !== null) {
      this.current.final?.(null);
      this.current = null;
      this.write({ type: 'cancel' });
    }
  }

  /** The app quits: the companion with it. */
  stop(): void {
    this.cancel();
    const child = this.child;
    this.child = null;
    this.ready = null;
    child?.stdin.end();
    child?.kill();
  }
}
