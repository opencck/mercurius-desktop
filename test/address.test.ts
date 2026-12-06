import { describe, expect, it } from 'vitest';
import { entranceUrl, validKey } from '../electron/address.js';

describe('entranceUrl', () => {
  it('turns the address of the agent into its WebSocket entrance', () => {
    expect(entranceUrl('https://agent.example')).toBe('wss://agent.example/api/ws');
    expect(entranceUrl(' agent.example/ ')).toBe('wss://agent.example/api/ws');
    expect(entranceUrl('https://agent.example:8443/base/')).toBe('wss://agent.example:8443/base/api/ws');
    expect(entranceUrl('agent.example:8443')).toBe('wss://agent.example:8443/api/ws');
  });

  it('allows plain http only to this computer', () => {
    expect(entranceUrl('http://localhost:8080')).toBe('ws://localhost:8080/api/ws');
    expect(entranceUrl('http://127.0.0.1')).toBe('ws://127.0.0.1/api/ws');
    expect(() => entranceUrl('localhost:8080')).not.toThrow();
    expect(() => entranceUrl('http://agent.example')).toThrow('insecure');
  });

  it('refuses what is not an address of an agent', () => {
    for (const bad of ['', 'ftp://agent.example', 'https://user:pass@agent.example', 'https://agent.example/?a=1', 'https://agent.example/#x', 'javascript:alert(1)']) {
      expect(() => entranceUrl(bad), bad).toThrow();
    }
  });
});

describe('validKey', () => {
  it('accepts a key of the WebSocket API only', () => {
    expect(validKey('mk_' + 'a1'.repeat(24))).toBe(true);
    expect(validKey('mk_short')).toBe(false);
    expect(validKey('sk_' + 'a1'.repeat(24))).toBe(false);
    expect(validKey('mk_' + 'a1'.repeat(24) + '\n')).toBe(false);
  });
});
