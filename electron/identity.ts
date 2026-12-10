// The device of this computer for the shared protocol core: a P-256 key made and kept by the main process (on disk
// only encrypted by the system), signing with node:crypto; what the device tells about the machine.
// spec: brief/client-app.md#носители-и-возможности (main repository) — the key and the transport are the carrier's
// ref: clients/connect/device/key.go@00aa3a6:L135-L175 (FingerprintOf) — the same key and DER signatures as mercurius-connect
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { arch, hostname, userInfo } from 'node:os';
import type { DeviceIdentity, DeviceInfo } from '@opencck/mercurius-ui/protocol';

export const CLIENT = 'mercurius-desktop/0.2.0';

export type DeviceKey = { privatePem: string; publicPem: string };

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

/** The identity the handshake signs with: ECDSA P-256 over SHA-256, DER in base64, as the protocol wants. */
export function nodeIdentity(privatePem: string, serverKey: string): DeviceIdentity {
  const key = createPrivateKey(privatePem);
  return {
    publicPem: publicOf(privatePem),
    serverKey,
    sign: (data) => Promise.resolve(cryptoSign('sha256', Buffer.from(data, 'utf8'), key).toString('base64')),
  };
}

const GOOS: Record<string, string> = { win32: 'windows', darwin: 'darwin', linux: 'linux' };
const GOARCH: Record<string, string> = { x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'arm' };

/** The system, the processor, the computer's and the user's names, in the words of mercurius-connect. */
export function machineInfo(host?: string): DeviceInfo {
  let user = '';
  try {
    user = userInfo().username;
  } catch {
    // no user name on this system
  }
  return {
    os: GOOS[process.platform] ?? process.platform,
    arch: GOARCH[arch()] ?? arch(),
    host: (host ?? hostname()).slice(0, 255),
    user: user.slice(0, 255),
  };
}

