// The dial of this computer over /connect/ws: the device handshake of the protocol core, signed by the key of the
// main process, over a ws socket that pings by the server's policy. A pending device opens its link with status
// "pending": the protocol client of the page sends nothing until the owner approves it.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import { deviceDial, type Dial, type Ready } from '@opencck/mercurius-ui/protocol';
import { CLIENT, machineInfo, nodeIdentity } from './identity.js';
import { wsOpener, type MakeSocket } from './ws-socket.js';

export interface DesktopDialOptions {
  privatePem: string;
  /** the pinned fingerprint of the instance key */
  serverKey: string;
  /** the one-time code for the first connection, asked once per dial; undefined — the device is known */
  enroll: () => string | undefined;
  onReady: (ready: Ready) => void;
  host?: string;
  makeSocket?: MakeSocket;
}

export function desktopDial(o: DesktopDialOptions): Dial {
  const identity = nodeIdentity(o.privatePem, o.serverKey);
  const info = machineInfo(o.host);
  return (url, key, events) => {
    // one opener per dial: it pings the socket it opened once the handshake ends
    const opener = wsOpener(o.makeSocket);
    return deviceDial({
      identity, openSocket: opener.open, client: CLIENT, info, enroll: o.enroll,
      onReady: (ready) => {
        opener.ping(ready.policy);
        o.onReady(ready);
      },
    })(url, key, events);
  };
}
