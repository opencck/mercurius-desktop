// The socket of the protocol core over the ws library: a bound on the frame, no redirects, and the ping of the
// device protocol by the policy the server gave at `ready` (a link that died without a close — sleep, a new network,
// a NAT that forgot it — is noticed by a ping without answer).
// spec: brief/client-app.md#носители-и-возможности (main repository) — ping is the carrier's: the browser cannot
import WebSocket from 'ws';
import { MAX_TEXT, type OpenSocket, type Policy } from '@opencck/mercurius-ui/protocol';

const OPEN_TIMEOUT = 15_000;

export interface WsOpener {
  open: OpenSocket;
  /** Starts the ping of the socket this opener opened: every `ping` s, closed when no pong in `pong` s. */
  ping(policy: Pick<Policy, 'ping' | 'pong'>): void;
}

export type MakeSocket = (url: string, subprotocol: string) => WebSocket;

const makeWs: MakeSocket = (url, subprotocol) =>
  new WebSocket(url, [subprotocol], { maxPayload: MAX_TEXT + 64, handshakeTimeout: OPEN_TIMEOUT, followRedirects: false });

/** A text message of ws as a string, whichever of its buffer shapes it came in. */
export function textOf(data: WebSocket.RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return data instanceof ArrayBuffer ? Buffer.from(data).toString('utf8') : data.toString('utf8');
}

/** One opener per dial: it opens one socket and pings it once the handshake ends. */
export function wsOpener(make: MakeSocket = makeWs): WsOpener {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const alive = (): void => {
    clearTimeout(deadline);
    deadline = undefined;
  };
  const stop = (): void => {
    clearInterval(timer);
    timer = undefined;
    alive();
  };
  return {
    open: (url, subprotocol, handlers) => {
      const ws = make(url, subprotocol);
      socket = ws;
      let closed = false;
      // ws hands over every message of one network read in one go; the handshake of the core finishes its steps
      // between messages, so each event is delivered on its own turn of the loop, in order
      let chain: Promise<void> = Promise.resolve();
      const later = (fn: () => void): void => {
        chain = chain.then(() => new Promise<void>((done) => setImmediate(() => {
          fn();
          done();
        })));
      };
      const close = (): void => {
        stop();
        if (!closed) {
          closed = true;
          later(() => handlers.closed());
        }
      };
      ws.on('open', () => later(() => handlers.open(ws.protocol)));
      ws.on('message', (data, binary) => {
        alive();
        if (binary) {
          later(() => handlers.binary());
        } else {
          const text = textOf(data);
          later(() => handlers.text(text));
        }
      });
      ws.on('pong', alive);
      ws.on('unexpected-response', (_req, res) => {
        res.resume();
        ws.terminate();
        close();
      });
      ws.on('error', close);
      ws.on('close', close);
      return {
        send: (text) => ws.send(text),
        close: () => {
          stop();
          ws.terminate();
        },
      };
    },
    ping(policy) {
      const ws = socket;
      if (ws === null) {
        return;
      }
      stop();
      timer = setInterval(() => {
        if (deadline === undefined) {
          deadline = setTimeout(() => ws.terminate(), policy.pong * 1000);
        }
        ws.ping();
      }, policy.ping * 1000);
    },
  };
}
