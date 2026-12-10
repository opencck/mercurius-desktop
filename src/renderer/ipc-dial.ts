// The dial of the page: the main process holds the key and the socket, the page gets the texts of JSON-RPC of the
// link through the bridge and runs the protocol client of mercurius-ui over them.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import { MAX_TEXT, REFUSED, utf8Length, type Dial } from '@opencck/mercurius-ui/protocol';
import type { Bridge, LinkEvent, LinkPolicy } from '../shared/bridge.js';

/** @param onReady the agent let the device in: the ping of the link */
export function ipcDial(bridge: Pick<Bridge, 'openLink' | 'send' | 'closeLink' | 'onLink'>, onReady: (policy: LinkPolicy) => void): Dial {
  return (_url, _key, events) => {
    let id = 0;
    let done = false;
    /** events that came before the main process answered with the number of the link */
    const early: LinkEvent[] = [];
    const finish = (refused?: number): void => {
      if (!done) {
        done = true;
        off();
        events.closed(refused);
      }
    };
    const handle = (e: LinkEvent): void => {
      if (done) {
        return;
      }
      if (id === 0) {
        early.push(e);
        return;
      }
      if (e.id !== id) {
        return;
      }
      switch (e.kind) {
        case 'open':
          // "pending": the device waits for the owner's card; the protocol client stays quiet
          events.open(e.status);
          return;
        case 'message':
          events.message(e.text);
          return;
        case 'ready':
          onReady(e.policy);
          return;
        case 'closed':
          finish(e.refused ?? undefined);
      }
    };
    const off = bridge.onLink(handle);
    bridge.openLink().then((n) => {
      if (done) {
        if (n !== 0) {
          bridge.closeLink(n);
        }
        return;
      }
      if (n === 0) {
        // no account in the main process: as a device refused for good
        finish(REFUSED);
        return;
      }
      id = n;
      for (const e of early.splice(0)) {
        handle(e);
      }
    }, () => finish());
    return {
      send: (text) => {
        if (done || id === 0 || utf8Length(text) > MAX_TEXT) {
          return false;
        }
        bridge.send(id, text);
        return true;
      },
      close: () => {
        if (!done) {
          done = true;
          off();
          if (id !== 0) {
            bridge.closeLink(id);
          }
        }
      },
    };
  };
}
