import { describe, expect, it } from 'vitest';
import { fetchImage, MAX_IMAGE, MAX_UPLOAD, MAX_VIDEO, putUpload } from '../electron/files.js';

const T = '/api/app/files/' + 'a'.repeat(43);

describe('pictures fetched by the main process', () => {
  it('fetches only a ticket path of the agent, and only pictures within the bound', async () => {
    const asked: string[] = [];
    const fetchFn = ((url: string) => {
      asked.push(url);
      const type = url.includes('svg') ? 'image/svg+xml' : 'image/png';
      const length = url.includes('big') ? String(MAX_IMAGE + 1) : '2';
      return Promise.resolve(new Response(new Uint8Array([1, 2]), { headers: { 'content-type': type, 'content-length': length } }));
    }) as unknown as typeof fetch;

    expect(await fetchImage('https://a', 'https://evil/x.png', 'media', fetchFn)).toBeNull();
    expect(await fetchImage('https://a', '/api/app/files/../../etc', 'media', fetchFn)).toBeNull();
    expect(await fetchImage('https://a', 42, 'media', fetchFn)).toBeNull();
    expect(asked).toEqual([]);
    expect(await fetchImage('https://svg', T, 'media', fetchFn)).toBeNull();
    expect(await fetchImage('https://big', T, 'media', fetchFn)).toBeNull();
    // asked for as a text: any type, but few bytes
    expect((await fetchImage('https://svg', T, 'text', fetchFn))?.bytes).toEqual(new Uint8Array([1, 2]));
    expect(await fetchImage('https://big', T, 'text', fetchFn)).toBeNull();
    expect(await fetchImage('https://a', T, 'media', fetchFn)).toEqual({ type: 'image/png', bytes: new Uint8Array([1, 2]) });
    expect(asked).toEqual(['https://svg', 'https://big', 'https://svg', 'https://big', 'https://a'].map(u => u + T));
  });

  it('fetches a sound of a voice message up to the bound of an upload', async () => {
    const fetchFn = ((url: string) => {
      const length = url.includes('big') ? String(MAX_UPLOAD + 1) : String(MAX_IMAGE + 1);
      return Promise.resolve(new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/webm;codecs=opus', 'content-length': length } }));
    }) as unknown as typeof fetch;
    expect(await fetchImage('https://a', T, 'media', fetchFn)).toEqual({ type: 'audio/webm', bytes: new Uint8Array([1]) });
    expect(await fetchImage('https://big', T, 'media', fetchFn)).toBeNull();
  });

  it('fetches a video bigger than an upload, up to its own bound', async () => {
    const fetchFn = ((url: string) => Promise.resolve(new Response(new Uint8Array([1]), {
      headers: { 'content-type': 'video/mp4', 'content-length': String(url.includes('big') ? MAX_VIDEO + 1 : MAX_UPLOAD + 1) },
    }))) as unknown as typeof fetch;
    expect((await fetchImage('https://a', T, 'media', fetchFn))?.type).toBe('video/mp4');
    expect(await fetchImage('https://big', T, 'media', fetchFn)).toBeNull();
  });

  it('gives nothing when the fetch fails', async () => {
    const failing = (() => Promise.reject(new Error('down'))) as unknown as typeof fetch;
    expect(await fetchImage('https://a', T, 'media', failing)).toBeNull();
  });

  it('puts an upload only to a ticket path of the agent, within the bound, and counts only 204 as sent', async () => {
    const sent: [string, RequestInit | undefined][] = [];
    let status = 204;
    const fetchFn = ((url: string, init?: RequestInit) => {
      sent.push([url, init]);
      return Promise.resolve(new Response(null, { status }));
    }) as unknown as typeof fetch;

    expect(await putUpload('https://a', 'https://evil/x', new Uint8Array([1]), fetchFn)).toBe(false);
    expect(await putUpload('https://a', T, 'bytes', fetchFn)).toBe(false);
    expect(await putUpload('https://a', T, new Uint8Array(), fetchFn)).toBe(false);
    expect(await putUpload('https://a', T, new Uint8Array(MAX_UPLOAD + 1), fetchFn)).toBe(false);
    expect(sent).toEqual([]);
    expect(await putUpload('https://a', T, new Uint8Array([1, 2]), fetchFn)).toBe(true);
    status = 413;
    expect(await putUpload('https://a', T, new Uint8Array([1, 2]), fetchFn)).toBe(false);
    expect(sent[0]![0]).toBe('https://a' + T);
    expect(sent[0]![1]).toMatchObject({ method: 'PUT', redirect: 'error' });
  });
});
