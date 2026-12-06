import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audience, clientData, fingerprintOf, generateKey, parseInvite, serverData, sign, validPolicy, verify } from '../electron/device.js';

type Vectors = {
  audience: string;
  audiences: Record<string, string>;
  client_public: string;
  client_fingerprint: string;
  client_nonce: string;
  client_signature: string;
  client_data: string;
  server_public: string;
  server_fingerprint: string;
  server_nonce: string;
  server_signature: string;
  server_data: string;
};

const v = JSON.parse(readFileSync(join(import.meta.dirname, 'testdata', 'handshake.json'), 'utf8')) as Vectors;

describe('the device protocol, against the vectors of mercurius-connect', () => {
  it('spells the audience the same way', () => {
    for (const [raw, want] of Object.entries(v.audiences)) {
      expect(audience(raw), raw).toBe(want);
    }
  });

  it('computes the same fingerprints and signed phrases', () => {
    expect(fingerprintOf(v.client_public)).toBe(v.client_fingerprint);
    expect(fingerprintOf(v.server_public)).toBe(v.server_fingerprint);
    expect(serverData(v.audience, v.client_nonce, v.server_nonce, v.client_fingerprint)).toBe(v.server_data);
    expect(clientData(v.audience, v.server_nonce, v.client_nonce, v.server_fingerprint)).toBe(v.client_data);
  });

  it('verifies the signatures of both sides', () => {
    expect(verify(v.server_public, v.server_data, v.server_signature)).toBe(true);
    expect(verify(v.client_public, v.client_data, v.client_signature)).toBe(true);
    expect(verify(v.server_public, v.server_data + 'x', v.server_signature)).toBe(false);
    expect(verify(v.server_public, v.server_data, 'not base64 DER')).toBe(false);
  });

  it('makes a key whose signatures verify', () => {
    const key = generateKey();
    expect(key.publicPem).toContain('BEGIN PUBLIC KEY');
    expect(fingerprintOf(key.publicPem)).toMatch(/^SHA256:[0-9a-f]{64}$/);
    expect(verify(key.publicPem, 'phrase', sign(key.privatePem, 'phrase'))).toBe(true);
  });

  it('keeps the policy in its bounds', () => {
    expect(validPolicy({ ping: 25, pong: 10, frame: 32768, window: 262144, streams: 16 })).toBe(true);
    expect(validPolicy({ ping: 1, pong: 1, frame: 32768, window: 262144, streams: 16 })).toBe(false);
    expect(validPolicy({ ping: 25, pong: 30, frame: 32768, window: 262144, streams: 16 })).toBe(false);
    expect(validPolicy({ ping: 25 })).toBe(false);
  });
});

describe('parseInvite', () => {
  const make = (o: unknown) => 'mdc1.' + Buffer.from(JSON.stringify(o)).toString('base64url');
  const key = 'SHA256:' + 'ab'.repeat(32);
  const code = 'A'.repeat(32);

  it('reads the string the server command prints', () => {
    expect(parseInvite(' ' + make({ server: 'https://agent.example', key, code }) + '\n')).toEqual({ server: 'https://agent.example', serverKey: key, code });
  });

  it('refuses anything else', () => {
    for (const bad of ['', 'mdc1.', 'mdc2.' + make({}).slice(5), make({ server: 'https://a', key: 'SHA256:x', code }), make({ server: 'https://a', key, code: 'lower' }), make({ server: 1, key, code })]) {
      expect(parseInvite(bad), bad).toBeNull();
    }
  });
});
