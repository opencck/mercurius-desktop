import { describe, expect, it } from 'vitest';
import { bannerShown, dismissBanner } from '../src/renderer/banner.js';

const online = { enabled: true, state: 'online' as const, paused: false, device: { name: 'PC', fingerprint: 'SHA256:a' } };

describe('the banner of the access to this computer', () => {
  it('is shown while the agent is connected until the person closes it, and again only for a new connection', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(bannerShown(online, storage)).toBe(true);
    expect(bannerShown({ ...online, paused: true }, storage)).toBe(false);
    dismissBanner(online, storage);
    expect(bannerShown(online, storage), 'closed stays closed after a restart').toBe(false);
    expect(bannerShown({ ...online, device: { name: 'PC', fingerprint: 'SHA256:b' } }, storage), 'a new key of the computer').toBe(true);
  });
});
