// The agents this computer signed in to: each with its own device key (encrypted by the system — Electron safeStorage:
// DPAPI, Keychain, libsecret), its address and the pinned key of the agent, and which one is shown now. Without
// system encryption nothing is written: the person signs in again next time (plan Б51). The single account of an
// earlier version is read once and moved here.
// spec: brief/client-app.md#носители-и-возможности (main repository) — several agents (В9)
import { randomBytes } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { replaceFile } from './disk.js';
import type { Cipher } from './keystore.js';
import { Keystore } from './keystore.js';

/** at most this many agents on one computer */
export const MAX_AGENTS = 20;

export type Agent = { id: string; title: string; server: string; key: string; serverKey: string };
export type AgentsState = { items: Agent[]; current: string | null };

const ID = /^[a-z0-9]{8,32}$/;

export const newAgentId = (): string => randomBytes(8).toString('hex');

/** What the page may see of an agent: never its key. */
export const viewOf = (a: Agent): { id: string; title: string; server: string } => ({ id: a.id, title: a.title, server: a.server });

export class Accounts {
  private readonly legacy: Keystore;

  /** @param file the list; @param legacyFile the one account of an earlier version, moved on first read */
  constructor(private readonly file: string, legacyFile: string, private readonly cipher: Cipher) {
    this.legacy = new Keystore(legacyFile, cipher);
  }

  canSave(): boolean {
    return this.cipher.available();
  }

  async load(): Promise<AgentsState> {
    if (!this.cipher.available()) {
      return { items: [], current: null };
    }
    let v: unknown;
    try {
      v = JSON.parse(await readFile(this.file, 'utf8'));
    } catch {
      return this.moveLegacy();
    }
    if (typeof v !== 'object' || v === null) {
      return { items: [], current: null };
    }
    const { items, current } = v as Record<string, unknown>;
    const agents: Agent[] = [];
    for (const raw of Array.isArray(items) ? items.slice(0, MAX_AGENTS) : []) {
      if (typeof raw !== 'object' || raw === null) {
        continue;
      }
      const { id, title, server, key, serverKey } = raw as Record<string, unknown>;
      if (typeof id !== 'string' || !ID.test(id) || typeof server !== 'string' || typeof key !== 'string' || typeof serverKey !== 'string') {
        continue;
      }
      try {
        agents.push({ id, title: typeof title === 'string' ? title.slice(0, 64) : '', server, key: this.cipher.decrypt(Buffer.from(key, 'base64')), serverKey });
      } catch {
        // a key this system cannot read any more (another user, a reinstalled system): that agent signs in again
      }
    }
    // a key of the earlier version left behind by a stop between the move and its delete
    await this.legacy.clear().catch(() => undefined);
    const shown = typeof current === 'string' && agents.some(a => a.id === current) ? current : agents[0]?.id ?? null;
    return { items: agents, current: shown };
  }

  /** Writes the list; false — the system cannot encrypt, nothing was written. */
  async save(state: AgentsState): Promise<boolean> {
    if (!this.cipher.available()) {
      return false;
    }
    const body = JSON.stringify({
      current: state.current,
      items: state.items.slice(0, MAX_AGENTS).map(a => ({ id: a.id, title: a.title, server: a.server, key: this.cipher.encrypt(a.key).toString('base64'), serverKey: a.serverKey })),
    });
    const tmp = this.file + '.tmp';
    await writeFile(tmp, body, { mode: 0o600 });
    await replaceFile(tmp, this.file);
    return true;
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
    await this.legacy.clear();
  }

  private async moveLegacy(): Promise<AgentsState> {
    const old = await this.legacy.load();
    if (old === null) {
      return { items: [], current: null };
    }
    const agent: Agent = { id: newAgentId(), title: '', ...old };
    const state = { items: [agent], current: agent.id };
    if (await this.save(state)) {
      await this.legacy.clear();
    }
    return state;
  }
}
