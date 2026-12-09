// The device key and the signed phrases of the device protocol mercurius-device.1, the same as mercurius-connect.
// spec: brief/connections.md#рукопожатие-и-опознание-устройства (main repository)
// ref: clients/connect/device/key.go@00aa3a6:L135-L175 (FingerprintOf, Audience); clients/connect/device/handshake.go@00aa3a6:L114-L121 (ServerData, ClientData)
//      — the same rules; the test vectors are shared (test/testdata/handshake.json)
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';

export type DeviceKey = { privatePem: string; publicPem: string };
export type Invite = { server: string; serverKey: string; code: string };
export type Policy = { ping: number; pong: number; frame: number; window: number; streams: number };

export function generateKey(): DeviceKey {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

export function publicOf(privatePem: string): string {
  return createPublicKey(createPrivateKey(privatePem)).export({ type: 'spki', format: 'pem' }).toString();
}

/** `SHA256:` and 64 hex of the DER public key; throws on a key that is not P-256. */
export function fingerprintOf(publicPem: string): string {
  const key = createPublicKey(publicPem);
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('not a P-256 key');
  }
  return 'SHA256:' + createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
}

/** ECDSA P-256 over SHA-256, DER in base64. */
export function sign(privatePem: string, data: string): string {
  return cryptoSign('sha256', Buffer.from(data, 'utf8'), createPrivateKey(privatePem)).toString('base64');
}

export function verify(publicPem: string, data: string, signature: string): boolean {
  try {
    return cryptoVerify('sha256', Buffer.from(data, 'utf8'), createPublicKey(publicPem), Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

/** The address of the server in one spelling: ws/http → http, wss/https → https, host in lower case, port if not default. */
export function audience(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return '';
  }
  const scheme = url.protocol === 'ws:' || url.protocol === 'http:' ? 'http' : 'https';
  const host = url.hostname.toLowerCase();
  const port = url.port;
  const keepPort = port !== '' && !(scheme === 'http' && port === '80') && !(scheme === 'https' && port === '443');
  return `${scheme}://${host}${keepPort ? ':' + port : ''}`;
}

export function serverData(aud: string, clientNonce: string, serverNonce: string, clientFingerprint: string): string {
  return ['mercurius-device-server', aud, clientNonce, serverNonce, clientFingerprint].join('\n');
}

export function clientData(aud: string, serverNonce: string, clientNonce: string, serverFingerprint: string): string {
  return ['mercurius-device-client', aud, serverNonce, clientNonce, serverFingerprint].join('\n');
}

const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** The server's link params (the field policy) within the bounds the protocol allows. */
export function validPolicy(p: unknown): p is Policy {
  if (typeof p !== 'object' || p === null) {
    return false;
  }
  const { ping, pong, frame, window, streams } = p as Record<string, unknown>;
  return int(ping) && ping >= 5 && ping <= 300
    && int(pong) && pong >= 1 && pong <= ping
    && int(frame) && frame >= 1024 && frame <= 1 << 20
    && int(window) && window >= frame && window <= 16 << 20
    && int(streams) && streams >= 1 && streams <= 256;
}

/**
 * The string `bin/desktop-code.php` prints: `mdc1.` and base64url of {server, key, code}. Null when it is anything
 * else — the address, the instance key and the code are then entered by hand.
 */
export function parseInvite(text: string): Invite | null {
  const t = text.trim();
  if (!t.startsWith('mdc1.') || t.length > 2000) {
    return null;
  }
  try {
    const v: unknown = JSON.parse(Buffer.from(t.slice(5), 'base64url').toString('utf8'));
    if (typeof v !== 'object' || v === null) {
      return null;
    }
    const { server, key, code } = v as Record<string, unknown>;
    if (typeof server !== 'string' || typeof key !== 'string' || typeof code !== 'string') {
      return null;
    }
    return validServerKey(key) && validCode(code) ? { server, serverKey: key, code } : null;
  } catch {
    return null;
  }
}

export const validServerKey = (key: string): boolean => /^SHA256:[0-9a-f]{64}$/.test(key);
export const validCode = (code: string): boolean => /^[A-Z2-7]{32}$/.test(code);
