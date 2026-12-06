// A link over the ws library: it sends the key in the Authorization header, which the browser WebSocket cannot.
import WebSocket from 'ws';
import type { Dial } from './connection.js';
import { textOf } from './device-dial.js';

const MAX_FRAME = 32 * 1024 * 1024; // the agent sends frames up to 30 MB
const OPEN_TIMEOUT = 15_000;
// A link that died without a close (sleep, a new network, a NAT that forgot it) is noticed by a ping without answer.
const PING_EVERY = 25_000;
const PONG_WAIT = 10_000;

export const wsDial: Dial = (url, key, events) => {
  let done = false;
  const finish = (refused?: number) => {
    stopTimers();
    if (!done) {
      done = true;
      events.closed(refused);
    }
  };
  const socket = new WebSocket(url, {
    headers: { Authorization: `Bearer ${key}` },
    maxPayload: MAX_FRAME,
    handshakeTimeout: OPEN_TIMEOUT,
    followRedirects: false,
  });
  let ping: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(deadline);
    deadline = undefined;
  };
  const stopTimers = () => {
    clearInterval(ping);
    alive();
  };
  socket.on('open', () => {
    ping = setInterval(() => {
      if (deadline === undefined) {
        deadline = setTimeout(() => socket.terminate(), PONG_WAIT);
      }
      socket.ping();
    }, PING_EVERY);
    events.open();
  });
  socket.on('pong', alive);
  socket.on('message', (data, binary) => {
    alive();
    if (!binary) {
      events.message(textOf(data));
    }
  });
  socket.on('unexpected-response', (_req, res) => {
    res.resume();
    socket.terminate();
    finish(res.statusCode);
  });
  socket.on('error', () => finish());
  socket.on('close', () => finish());
  return {
    send: (text) => {
      socket.send(text);
      return true;
    },
    close: () => {
      done = true;
      stopTimers();
      socket.terminate();
    },
  };
};
