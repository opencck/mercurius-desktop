// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE } from '@opencck/mercurius-ui/app';
import { bridgeFetch, bridgePut, mediaAddress } from '../src/renderer/files.js';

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
    const put = bridgePut({ uploadFile: () => null, upload: (path, bytes) => { got.push([path, bytes.length]); return Promise.resolve(true); } });
    expect(await put('/api/app/files/t', { name: 'a', size: 3, type: '', blob: new Blob(['abc']) })).toBe(true);
    expect(await put('/api/app/files/t', { name: 'a', size: 9, type: '', blob: new Blob(['abc']) })).toBe(false);
    expect(await bridgePut({ uploadFile: () => null, upload: () => Promise.reject(new Error('x')) })('/p', { name: 'a', size: 1, type: '', blob: new Blob(['a']) })).toBe(false);
    expect(got).toEqual([['/api/app/files/t', 3]]);
  });

  it('hands a file of the disk to the main process by itself, tells how much went, and stops it', async () => {
    const stopped = vi.fn();
    const told: number[] = [];
    let done: (v: boolean) => void = () => undefined;
    const upload = vi.fn(() => Promise.resolve(true));
    const put = bridgePut({ upload, uploadFile: (_path, _file, sent) => { sent(2); return { done: new Promise((r) => { done = r; }), stop: () => { stopped(); done(false); } }; } });
    const stop = new AbortController();
    const going = put('/t', { name: 'film', size: 4, type: '', blob: new File(['film'], 'film') }, n => told.push(n), stop.signal);
    stop.abort();
    expect(await going).toBe(false);
    expect(told).toEqual([2]);
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
    expect(mediaAddress('/api/app/files/x')).toBe('agent-media://file/api/app/files/x');
  });
});
