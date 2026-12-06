import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Keystore, type Cipher } from '../electron/keystore.js';

const reversing: Cipher = {
  available: () => true,
  encrypt: (s) => Buffer.from([...s].reverse().join(''), 'utf8'),
  decrypt: (b) => [...b.toString('utf8')].reverse().join(''),
};
const none: Cipher = { available: () => false, encrypt: () => { throw new Error('no'); }, decrypt: () => { throw new Error('no'); } };

const file = () => join(mkdtempSync(join(tmpdir(), 'mdesk-')), 'account.json');

describe('Keystore', () => {
  it('keeps the key only encrypted on disk and reads it back', async () => {
    const path = file();
    const store = new Keystore(path, reversing);
    expect(await store.save('https://a', 'mk_secret')).toBe(true);
    expect(readFileSync(path, 'utf8')).not.toContain('mk_secret');
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600);
    }
    expect(await new Keystore(path, reversing).load()).toEqual({ server: 'https://a', key: 'mk_secret' });
  });

  it('does not write the key when the system cannot encrypt it', async () => {
    const path = file();
    expect(await new Keystore(path, none).save('https://a', 'mk_secret')).toBe(false);
    expect(existsSync(path)).toBe(false);
  });

  it('forgets the account', async () => {
    const path = file();
    const store = new Keystore(path, reversing);
    await store.save('https://a', 'k');
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('reads a damaged file as no account', async () => {
    const path = file();
    const store = new Keystore(path, { ...reversing, decrypt: () => { throw new Error('bad'); } });
    await new Keystore(path, reversing).save('https://a', 'k');
    expect(await store.load()).toBeNull();
  });
});

describe('Keystore with a device key', () => {
  it('keeps the pinned server key next to the encrypted device key', async () => {
    const path = file();
    await new Keystore(path, reversing).save('https://a', '-----BEGIN PRIVATE KEY-----\nx\n', 'SHA256:' + 'ab'.repeat(32));
    expect(readFileSync(path, 'utf8')).not.toContain('PRIVATE KEY');
    expect(await new Keystore(path, reversing).load()).toEqual({ server: 'https://a', key: '-----BEGIN PRIVATE KEY-----\nx\n', serverKey: 'SHA256:' + 'ab'.repeat(32) });
  });
});
