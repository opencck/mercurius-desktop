import { describe, expect, it } from 'vitest';
import { entranceUrl, httpBase } from '../electron/address.js';

describe('entranceUrl', () => {
  it('turns the address of the agent into its device entrance', () => {
    expect(entranceUrl('https://agent.example')).toBe('wss://agent.example/connect/ws');
    expect(entranceUrl(' agent.example/ ')).toBe('wss://agent.example/connect/ws');
    expect(entranceUrl('https://agent.example:8443/base/')).toBe('wss://agent.example:8443/base/connect/ws');
    expect(entranceUrl('agent.example:8443')).toBe('wss://agent.example:8443/connect/ws');
  });

  it('allows plain http only to this computer', () => {
    expect(entranceUrl('http://localhost:8080')).toBe('ws://localhost:8080/connect/ws');
    expect(entranceUrl('http://127.0.0.1')).toBe('ws://127.0.0.1/connect/ws');
    expect(() => entranceUrl('localhost:8080')).not.toThrow();
    expect(() => entranceUrl('http://agent.example')).toThrow('insecure');
  });

  it('refuses what is not an address of an agent', () => {
    for (const bad of ['', 'ftp://agent.example', 'https://user:pass@agent.example', 'https://agent.example/?a=1', 'https://agent.example/#x', 'javascript:alert(1)']) {
      expect(() => entranceUrl(bad), bad).toThrow();
    }
  });
});

describe('httpBase', () => {
  it('names where the file tickets of the agent are fetched', () => {
    expect(httpBase('https://agent.example/base/')).toBe('https://agent.example/base');
    expect(httpBase('http://localhost:8080')).toBe('http://localhost:8080');
  });
});
