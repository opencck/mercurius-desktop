// What the renderer may ask of the main process. The key never crosses this bridge; the page gets the texts of
// JSON-RPC of the links the main process dialled, and runs the protocol client over them.
// spec: brief/client-app.md#носители-и-возможности (main repository)

export type AccountView = { server: string; signedIn: boolean; remembered: boolean };

export type SignInResult = { ok: true; remembered: boolean; server: string } | { ok: false; error: 'address' | 'insecure' | 'empty' | 'code' | 'unsafe' };

export type LinkPolicy = { ping: number; pong: number };

/** What happens on a link, with its number. */
export type LinkEvent =
  | { id: number; kind: 'open'; status?: string }
  | { id: number; kind: 'message'; text: string }
  | { id: number; kind: 'ready'; policy: LinkPolicy }
  | { id: number; kind: 'closed'; refused: number | null };

/** The bytes of a picture of a chat, fetched by the main process with a ticket; null — not a picture to show. */
export type ImageBytes = { type: string; bytes: Uint8Array } | null;

export interface Bridge {
  account(): Promise<AccountView>;
  /** signs in with the `mdc1.` line of the server */
  signIn(line: string): Promise<SignInResult>;
  signOut(): Promise<void>;
  /** dials the agent of the account; 0 — there is no account */
  openLink(): Promise<number>;
  send(id: number, text: string): void;
  closeLink(id: number): void;
  onLink(fn: (event: LinkEvent) => void): () => void;
  /** a ticket path of the agent (`/api/app/files/<token>`) */
  image(path: string): Promise<ImageBytes>;
  /** sends the bytes of an upload to its ticket path; true — the agent took them */
  upload(path: string, bytes: Uint8Array): Promise<boolean>;
}
