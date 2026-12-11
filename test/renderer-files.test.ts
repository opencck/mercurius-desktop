// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_IMAGE } from '@opencck/mercurius-ui/app';
import { bridgeFetch, bridgePut } from '../src/renderer/files.js';

describe('files of a chat through the main process', () => {
  it('takes only pictures within the bound from the main process', async () => {
    const png = { type: 'image/png', bytes: new Uint8Array([1, 2]) };
    expect((await bridgeFetch(() => Promise.resolve(png))('/api/app/files/x'))?.size).toBe(2);
    expect(await bridgeFetch(() => Promise.resolve({ type: 'image/svg+xml', bytes: new Uint8Array([1]) }))('/p')).toBeNull();
    expect(await bridgeFetch(() => Promise.resolve({ type: 'image/png', bytes: new Uint8Array(MAX_IMAGE + 1) }))('/p')).toBeNull();
    expect(await bridgeFetch(() => Promise.resolve(null))('/p')).toBeNull();
    expect(await bridgeFetch(() => Promise.reject(new Error('x')))('/p')).toBeNull();
  });

  it('hands the bytes of an upload to the main process, whole', async () => {
    const got: [string, number][] = [];
    const put = bridgePut((path, bytes) => { got.push([path, bytes.length]); return Promise.resolve(true); });
    expect(await put('/api/app/files/t', { name: 'a', size: 3, type: '', blob: new Blob(['abc']) })).toBe(true);
    expect(await put('/api/app/files/t', { name: 'a', size: 9, type: '', blob: new Blob(['abc']) })).toBe(false);
    expect(await bridgePut(() => Promise.reject(new Error('x')))('/p', { name: 'a', size: 1, type: '', blob: new Blob(['a']) })).toBe(false);
    expect(got).toEqual([['/api/app/files/t', 3]]);
  });
});
