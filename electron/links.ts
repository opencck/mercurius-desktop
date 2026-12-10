// The links of the page to the agent. The main process dials (the key never leaves it) and passes the texts of
// JSON-RPC both ways; the page runs the protocol client over them. What the page sends is checked here again: a text,
// within the frame of the device protocol, on a link the page opened and that is still open.
// spec: brief/client-app.md#носители-и-возможности (main repository) — the main process holds the key and the link
import { MAX_TEXT, utf8Length, type Dial, type Link } from '@opencck/mercurius-ui/protocol';
import type { LinkEvent, LinkPolicy } from '../src/shared/bridge.js';

export type { LinkEvent };

/** at most this many links of the page at once: a page dials one, a reconnect replaces it */
export const MAX_LINKS = 4;

export class LinkHub {
  private readonly links = new Map<number, Link>();
  private next = 0;

  constructor(private readonly emit: (event: LinkEvent) => void) {}

  /** Dials; the events of the link go to the page with its number. */
  open(dial: Dial, url: string): number {
    while (this.links.size >= MAX_LINKS) {
      const [oldest] = this.links.keys();
      this.close(oldest!, true);
    }
    const id = ++this.next;
    let gone = false;
    const link = dial(url, '', {
      open: (status) => {
        if (!gone) {
          this.emit(status === undefined ? { id, kind: 'open' } : { id, kind: 'open', status: status.slice(0, 32) });
        }
      },
      message: (text) => {
        if (!gone) {
          this.emit({ id, kind: 'message', text });
        }
      },
      closed: (refused) => {
        if (!gone) {
          gone = true;
          this.links.delete(id);
          this.emit({ id, kind: 'closed', refused: refused ?? null });
        }
      },
    });
    if (!gone) {
      this.links.set(id, link);
    }
    return id;
  }

  /** Tells the page the ping of the server for a link it let in. */
  ready(id: number, policy: LinkPolicy): void {
    if (this.links.has(id)) {
      this.emit({ id, kind: 'ready', policy: { ping: policy.ping, pong: policy.pong } });
    }
  }

  /**
   * A text of the page for the agent. Anything but a text within the frame breaks the link: the page checks the size
   * itself, so only a page that misbehaves gets here, and it dials again.
   */
  send(id: unknown, text: unknown): boolean {
    const link = typeof id === 'number' ? this.links.get(id) : undefined;
    if (link === undefined) {
      return false;
    }
    if (typeof text !== 'string' || utf8Length(text) > MAX_TEXT || !link.send(text)) {
      this.close(id, true);
      return false;
    }
    return true;
  }

  /** Closes a link; `tell` — the page learns it closed (it did not ask for it). */
  close(id: unknown, tell = false): void {
    const link = typeof id === 'number' ? this.links.get(id) : undefined;
    if (link === undefined) {
      return;
    }
    this.links.delete(id as number);
    link.close();
    if (tell) {
      this.emit({ id: id as number, kind: 'closed', refused: null });
    }
  }

  /** The page went away (reload, closed window, sign-out): its links go too. */
  closeAll(): void {
    for (const id of [...this.links.keys()]) {
      this.close(id);
    }
  }

  get size(): number {
    return this.links.size;
  }
}
