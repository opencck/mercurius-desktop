// The chats kept for work without the network on this computer, encrypted by the system like the device key: one file
// a key (the list of chats, the messages of one chat, the queue), in a folder of the agent. Without system encryption
// nothing is kept. Signing out of an agent and a refused device wipe its folder.
// spec: brief/client-app.md#работа-без-сети (main repository) — on the desktop encrypted through the system
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { replaceFile } from './disk.js';
import { join } from 'node:path';
import type { Cipher } from './keystore.js';

/** a value bigger than this is not kept (200 messages of a chat fit well within it) */
export const MAX_VALUE = 8 * 1024 * 1024;
/** at most this many files a folder: what the session writes is far fewer */
const MAX_FILES = 512;
const KEY = /^[A-Za-z0-9:_.-]{1,200}$/;

export class OfflineFiles {
  /** a write runs after the one before, so a wipe is never undone by a write that was already on its way */
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(private readonly dir: string, private readonly cipher: Cipher) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private path(key: string): string {
    return join(this.dir, createHash('sha256').update(key).digest('hex').slice(0, 40) + '.bin');
  }

  readAll(): Promise<Map<string, unknown>> {
    return this.run(async () => {
      const out = new Map<string, unknown>();
      if (!this.cipher.available()) {
        return out;
      }
      let names: string[];
      try {
        names = (await readdir(this.dir)).filter(n => n.endsWith('.bin')).slice(0, MAX_FILES);
      } catch {
        return out;
      }
      for (const name of names) {
        try {
          const v: unknown = JSON.parse(this.cipher.decrypt(await readFile(join(this.dir, name))));
          if (typeof v === 'object' && v !== null && typeof (v as { key?: unknown }).key === 'string') {
            const { key, value } = v as { key: string; value: unknown };
            out.set(key, value);
          }
        } catch {
          // a file this system cannot read: left out
        }
      }
      return out;
    });
  }

  write(key: string, value: unknown): Promise<void> {
    return this.run(async () => {
      if (this.closed || !KEY.test(key) || !this.cipher.available()) {
        return;
      }
      const text = JSON.stringify({ key, value });
      if (text.length > MAX_VALUE) {
        return;
      }
      await mkdir(this.dir, { recursive: true, mode: 0o700 });
      const file = this.path(key);
      // a new key past the bound is not kept: what is read back is bounded too
      const names = await readdir(this.dir);
      if (names.length >= MAX_FILES && !names.includes(file.slice(this.dir.length + 1))) {
        return;
      }
      await writeFile(file + '.tmp', this.cipher.encrypt(text), { mode: 0o600 });
      await replaceFile(file + '.tmp', file);
    });
  }

  remove(key: string): Promise<void> {
    return this.run(async () => {
      if (!this.closed && KEY.test(key)) {
        await rm(this.path(key), { force: true });
      }
    });
  }

  /** Wipes the folder; after it this store writes nothing. */
  clear(): Promise<void> {
    this.closed = true;
    return this.run(() => rm(this.dir, { recursive: true, force: true }));
  }
}
