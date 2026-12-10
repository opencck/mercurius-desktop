// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bridgeFetch, createImages, isImage, MAX_IMAGE } from '../src/renderer/images.js';

const tick = () => new Promise(r => setTimeout(r, 0));

describe('pictures of a chat', () => {
  it('takes only pictures within the bound from the main process', async () => {
    const png = { type: 'image/png', bytes: new Uint8Array([1, 2]) };
    expect((await bridgeFetch(() => Promise.resolve(png))('/api/app/files/x'))?.size).toBe(2);
    expect(await bridgeFetch(() => Promise.resolve({ type: 'image/svg+xml', bytes: new Uint8Array([1]) }))('/p')).toBeNull();
    expect(await bridgeFetch(() => Promise.resolve({ type: 'image/png', bytes: new Uint8Array(MAX_IMAGE + 1) }))('/p')).toBeNull();
    expect(await bridgeFetch(() => Promise.resolve(null))('/p')).toBeNull();
    expect(await bridgeFetch(() => Promise.reject(new Error('x')))('/p')).toBeNull();
  });

  it('asks one ticket per file, gives a blob address, and revokes them on clear', async () => {
    const tickets: string[] = [];
    const revoked: string[] = [];
    let n = 0;
    const images = createImages(
      (chat, file) => {
        tickets.push(chat + '/' + file);
        return Promise.resolve('/api/app/files/t' + file);
      },
      (path) => Promise.resolve(path.endsWith('bad') ? null : new Blob(['x'], { type: 'image/png' })),
      { make: () => 'blob:u' + ++n, revoke: (u) => revoked.push(u) },
    );

    expect(images.url('c', '1')).toBeNull();
    expect(images.url('c', '1')).toBeNull();
    await tick();
    expect(images.url('c', '1')).toBe('blob:u1');
    expect(images.resolver('c')('attachment:1')).toBe('blob:u1');
    expect(images.resolver('c')('https://evil.example/a.png')).toBeNull();
    images.url('c', 'bad');
    await tick();
    expect(images.url('c', 'bad')).toBeNull();
    expect(tickets).toEqual(['c/1', 'c/bad']);

    images.clear();
    expect(revoked).toEqual(['blob:u1']);
  });

  it('tells a picture by its type, or by its name without one', () => {
    expect(isImage('a.bin', 'image/png')).toBe(true);
    expect(isImage('a.svg', 'image/svg+xml')).toBe(false);
    expect(isImage('photo.JPG', null)).toBe(true);
    expect(isImage('notes.txt', null)).toBe(false);
  });
});
