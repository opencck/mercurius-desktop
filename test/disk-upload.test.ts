// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { putFromDisk, streamMedia } from '../electron/files.js';

const T = '/api/app/files/' + 'a'.repeat(43);
const bytes = randomBytes(3_000_000);
let dir = '';
let base = '';
let server: Server;
const seen: { length: string | undefined; got: Buffer; range: string | undefined }[] = [];

// spec: brief/client-app.md#большие-файлы-чатов (main repository) — against a real server: a body read while it is sent
describe('a file of the disk and the agent', () => {
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'up-'));
    await writeFile(join(dir, 'film'), bytes);
    server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (d: Buffer) => parts.push(d));
      req.on('end', () => {
        seen.push({ length: req.headers['content-length'], got: Buffer.concat(parts), range: req.headers.range });
        if (req.method === 'PUT') {
          res.writeHead(204).end();
        } else {
          res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 1-2/4', 'content-length': '2', 'set-cookie': 'a=b' }).end('il');
        }
      });
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });
  afterAll(async () => {
    server.close();
    await rm(dir, { recursive: true });
  });

  it('goes whole, with its length, and tells how much went', async () => {
    const told: number[] = [];
    const stop = new AbortController();
    expect(await putFromDisk(base, T, join(dir, 'film'), bytes.length, n => told.push(n), stop.signal)).toBe(true);
    expect(seen[0]!.got.equals(bytes)).toBe(true);
    expect(seen[0]!.length).toBe(String(bytes.length));
    expect(told.at(-1)).toBe(bytes.length);
  });

  it('does not go when it changed, is a folder, is stopped, or the path is no ticket', async () => {
    const put = (path: string, disk: string, size: number, signal = new AbortController().signal) => putFromDisk(base, path, disk, size, () => undefined, signal);
    const before = seen.length;
    expect(await put(T, join(dir, 'film'), 5)).toBe(false);
    expect(await put(T, dir, 5)).toBe(false);
    expect(await put('/api/other', join(dir, 'film'), bytes.length)).toBe(false);
    expect(await put(T, join(dir, 'film'), bytes.length, AbortSignal.abort())).toBe(false);
    expect(seen).toHaveLength(before);
  });

  it('gives the player the range it asks for, from a ticket only', async () => {
    const ask = (url: string, headers: Record<string, string> = {}, method = 'GET') => streamMedia(base, { url, method, headers: new Headers(headers) });
    const res = await ask('agent-media://file' + T, { range: 'bytes=1-2', cookie: 'x' });
    expect(res.status).toBe(206);
    expect(await res.text()).toBe('il');
    expect(res.headers.get('content-range')).toBe('bytes 1-2/4');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(seen.at(-1)!.range).toBe('bytes=1-2');
    const before = seen.length;
    for (const bad of ['agent-media://file/api/app/hello', 'agent-media://evil' + T, 'agent-media://file' + T + '?x=1', 'https://evil.example' + T]) {
      expect((await ask(bad)).status).toBe(404);
    }
    expect((await ask('agent-media://file' + T, {}, 'POST')).status).toBe(404);
    expect((await streamMedia(null, { url: 'agent-media://file' + T, method: 'GET', headers: new Headers() })).status).toBe(404);
    expect(seen).toHaveLength(before);
  });
});
