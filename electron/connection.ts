// The connection to the agent: one link at a time, dialled again after a break with a growing pause.
// Lives in the main process; the renderer only sees the state and the frames (spec: brief/connections.md#клиент-для-рабочего-стола).
import { parseServerFrame, type ClientFrame, type ServerFrame } from '../src/shared/frames.js';

export type State = 'idle' | 'connecting' | 'online' | 'offline' | 'refused';

export interface LinkEvents {
  open(): void;
  message(text: string): void;
  /** The link is gone; refused — the HTTP status when the agent turned the key away before the upgrade. */
  closed(refused?: number): void;
}

export interface Link {
  /** false — the frame did not leave (too big, not ready) */
  send(text: string): boolean;
  close(): void;
}

export type Dial = (url: string, key: string, events: LinkEvents) => Link;

export interface Listener {
  state(state: State, detail?: string): void;
  frame(frame: ServerFrame): void;
}

export interface Clock {
  /** Calls fn after ms; the result cancels it. */
  later(ms: number, fn: () => void): () => void;
}

const FIRST_PAUSE = 1_000;
const MAX_PAUSE = 60_000;

export class Connection {
  private link: Link | null = null;
  private generation = 0;
  private online = false;
  private pause = FIRST_PAUSE;
  private cancelRetry: (() => void) | null = null;
  private target: { url: string; key: string; dial: Dial } | null = null;

  constructor(private readonly dial: Dial, private readonly listener: Listener, private readonly clock: Clock) {}

  /** @param dial how to reach the agent for this account; the one given to the constructor by default */
  start(url: string, key: string, dial: Dial = this.dial): void {
    this.stop(false);
    this.target = { url, key, dial };
    this.pause = FIRST_PAUSE;
    this.connect();
  }

  stop(report = true): void {
    this.generation++;
    this.target = null;
    this.online = false;
    this.cancelRetry?.();
    this.cancelRetry = null;
    const link = this.link;
    this.link = null;
    link?.close();
    if (report) {
      this.listener.state('idle');
    }
  }

  /** Sends a frame; false when there is no link to the agent right now. */
  send(frame: ClientFrame): boolean {
    if (!this.online || this.link === null) {
      return false;
    }
    return this.link.send(JSON.stringify(frame));
  }

  private connect(): void {
    const target = this.target;
    if (target === null) {
      return;
    }
    const generation = ++this.generation;
    const current = () => generation === this.generation;
    this.listener.state('connecting');
    this.link = target.dial(target.url, target.key, {
      open: () => {
        if (current()) {
          this.online = true;
          this.pause = FIRST_PAUSE;
          this.listener.state('online');
        }
      },
      message: (text) => {
        if (current()) {
          const frame = parseServerFrame(text);
          if (frame !== null) {
            this.listener.frame(frame);
          }
        }
      },
      closed: (refused) => {
        if (!current()) {
          return;
        }
        this.generation++;
        this.link = null;
        this.online = false;
        if (refused === 401 || refused === 403) {
          this.target = null;
          this.listener.state('refused', String(refused));
          return;
        }
        this.listener.state('offline');
        const pause = this.pause;
        this.pause = Math.min(this.pause * 2, MAX_PAUSE);
        this.cancelRetry = this.clock.later(pause, () => {
          this.cancelRetry = null;
          this.connect();
        });
      },
    });
  }
}
