// What the renderer may ask of the main process. The key never crosses this bridge back to the renderer.
import type { ServerFrame } from './frames.js';

export type ConnectionState = 'idle' | 'connecting' | 'online' | 'offline' | 'refused';

export type AccountView = { server: string; signedIn: boolean; remembered: boolean; state: ConnectionState };

export type SignInResult = { ok: true; remembered: boolean; server: string } | { ok: false; error: 'address' | 'insecure' | 'empty' | 'key' | 'code' | 'unsafe' };

export interface Bridge {
  /** The page listens now: frames that came before are handed over. */
  ready(): Promise<void>;
  account(): Promise<AccountView>;
  signIn(server: string, key: string): Promise<SignInResult>;
  signOut(): Promise<void>;
  send(text: string): Promise<boolean>;
  press(data: string, messageId: string): Promise<boolean>;
  ask(what: 'projects' | 'chats'): Promise<boolean>;
  onState(fn: (state: ConnectionState, detail?: string) => void): () => void;
  onFrame(fn: (frame: ServerFrame) => void): () => void;
}
