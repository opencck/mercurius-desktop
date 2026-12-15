import { describe, expect, it } from 'vitest';
import { latest, newer, releaseOf, sameRelease, updateWay } from '../electron/update.js';

describe('a newer version of the desktop client', () => {
  it('compares versions by their numbers', () => {
    expect(newer('0.1.0', 'v0.2.0')).toBe(true);
    expect(newer('0.10.0', 'v0.9.9')).toBe(false);
    expect(newer('1.2.3', 'v1.2.3')).toBe(false);
    expect(newer('0.1.0', 'v1.0.0-rc.1')).toBe(false);
    expect(newer('0.1.0', 'latest')).toBe(false);
  });

  it('builds the page of a release from its tag, never from the answer', () => {
    expect(releaseOf({ tag_name: 'v0.2.0', html_url: 'https://evil.example/' }))
      .toEqual({ version: 'v0.2.0', url: 'https://github.com/opencck/mercurius-desktop/releases/tag/v0.2.0' });
    expect(releaseOf({ tag_name: 'v0.2.0', draft: true })).toBeNull();
    expect(releaseOf({ tag_name: 'v0.2.0', prerelease: true })).toBeNull();
    expect(releaseOf({ tag_name: 'v0.2.0/../x' })).toBeNull();
  });

  it('asks the fixed address and takes nothing else', async () => {
    const asked: string[] = [];
    const ok = (body: unknown, status = 200): typeof fetch => (url) => {
      asked.push(url instanceof Request ? url.url : url.toString());
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    };
    expect(await latest(ok({ tag_name: 'v0.3.0' }))).toMatchObject({ version: 'v0.3.0' });
    expect(asked).toEqual(['https://api.github.com/repos/opencck/mercurius-desktop/releases/latest']);
    expect(await latest(ok({ message: 'Not Found' }, 404))).toBeNull();
    expect(await latest(() => Promise.reject(new Error('offline')))).toBeNull();
  });

  it('installs itself where the updater can, and opens the page elsewhere', () => {
    expect(updateWay('win32', {}, null)).toBe('install');
    expect(updateWay('linux', { APPIMAGE: '/home/a/Mercurius.AppImage' }, null)).toBe('install');
    expect(updateWay('linux', {}, 'deb')).toBe('install');
    expect(updateWay('linux', {}, null)).toBe('page');
    // an ad-hoc signature: the updater of macOS refuses it
    expect(updateWay('darwin', {}, null)).toBe('page');
  });

  it('installs only the version it offered', () => {
    expect(sameRelease({ version: 'v0.2.0', url: '' }, '0.2.0')).toBe(true);
    expect(sameRelease({ version: 'v0.2.0', url: '' }, '0.3.0')).toBe(false);
    expect(sameRelease(null, '0.2.0')).toBe(false);
  });
});
