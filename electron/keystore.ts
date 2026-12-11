// Where the client keeps the address of the agent and the key: one file, the key encrypted by the system
// (Electron safeStorage: DPAPI, Keychain, libsecret). Without system encryption the key is not written at all —
// the person signs in again next time (plan Б51).
import { readFile, rm, writeFile } from 'node:fs/promises';
import { replaceFile } from './disk.js';

export interface Cipher {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

/**
 * key — the private key of the device (PEM) with the pinned fingerprint of the instance key. An account of an earlier
 * version with a WebSocket API key (`mk_`, no instance key) reads as none: the client signs in as a device only
 * (spec: brief/client-app.md#вход-в-клиентское-приложение, main repository).
 */
export type Account = { server: string; key: string; serverKey: string };

export class Keystore {
  constructor(private readonly file: string, private readonly cipher: Cipher) {}

  /** whether a key can be kept at all: without system encryption it is not written */
  canSave(): boolean {
    return this.cipher.available();
  }

  async load(): Promise<Account | null> {
    try {
      const v: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (typeof v !== 'object' || v === null) {
        return null;
      }
      const { server, key, serverKey } = v as Record<string, unknown>;
      if (typeof server !== 'string' || typeof key !== 'string' || typeof serverKey !== 'string' || !this.cipher.available()) {
        return null;
      }
      return { server, key: this.cipher.decrypt(Buffer.from(key, 'base64')), serverKey };
    } catch {
      return null;
    }
  }

  /** Writes the account; false — the system cannot encrypt, nothing was written. */
  async save(server: string, key: string, serverKey: string): Promise<boolean> {
    if (!this.cipher.available()) {
      return false;
    }
    const body = JSON.stringify({ server, key: this.cipher.encrypt(key).toString('base64'), serverKey });
    const tmp = this.file + '.tmp';
    await writeFile(tmp, body, { mode: 0o600 });
    await replaceFile(tmp, this.file);
    return true;
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
