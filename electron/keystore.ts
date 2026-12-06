// Where the client keeps the address of the agent and the key: one file, the key encrypted by the system
// (Electron safeStorage: DPAPI, Keychain, libsecret). Without system encryption the key is not written at all —
// the person signs in again next time (plan Б51).
import { readFile, rm, writeFile, rename } from 'node:fs/promises';

export interface Cipher {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export type Account = { server: string; key: string };

export class Keystore {
  constructor(private readonly file: string, private readonly cipher: Cipher) {}

  async load(): Promise<Account | null> {
    try {
      const v: unknown = JSON.parse(await readFile(this.file, 'utf8'));
      if (typeof v !== 'object' || v === null) {
        return null;
      }
      const { server, key } = v as Record<string, unknown>;
      if (typeof server !== 'string' || typeof key !== 'string' || !this.cipher.available()) {
        return null;
      }
      return { server, key: this.cipher.decrypt(Buffer.from(key, 'base64')) };
    } catch {
      return null;
    }
  }

  /** Writes the account; false — the system cannot encrypt, nothing was written. */
  async save(server: string, key: string): Promise<boolean> {
    if (!this.cipher.available()) {
      return false;
    }
    const body = JSON.stringify({ server, key: this.cipher.encrypt(key).toString('base64') });
    const tmp = this.file + '.tmp';
    await writeFile(tmp, body, { mode: 0o600 });
    await rename(tmp, this.file);
    return true;
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
