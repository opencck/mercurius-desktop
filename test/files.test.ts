import { describe, expect, it } from 'vitest';
import { fetchImage, MAX_IMAGE } from '../electron/files.js';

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

    expect(await fetchImage('https://a', 'https://evil/x.png', fetchFn)).toBeNull();
    expect(await fetchImage('https://a', '/api/app/files/../../etc', fetchFn)).toBeNull();
    expect(await fetchImage('https://a', 42, fetchFn)).toBeNull();
    expect(asked).toEqual([]);
    expect(await fetchImage('https://svg', T, fetchFn)).toBeNull();
    expect(await fetchImage('https://big', T, fetchFn)).toBeNull();
    expect(await fetchImage('https://a', T, fetchFn)).toEqual({ type: 'image/png', bytes: new Uint8Array([1, 2]) });
    expect(asked).toEqual(['https://svg' + T, 'https://big' + T, 'https://a' + T]);
  });

  it('gives nothing when the fetch fails', async () => {
    const failing = (() => Promise.reject(new Error('down'))) as unknown as typeof fetch;
    expect(await fetchImage('https://a', T, failing)).toBeNull();
  });
});
