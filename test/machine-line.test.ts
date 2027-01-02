import { describe, expect, it } from 'vitest';
import { machineLine } from '../src/renderer/machine-line.js';

const t = (key: string): string => `<${key}>`;

describe('machineLine', () => {
  it('says why the link was lost by a word of the list', () => {
    expect(machineLine('state', { state: 'offline', detail: 'silent', reason: 'silent' }, t)).toBe('offline · <machine.reason.silent>');
  });
  it('shows no word it does not know and no text of an error', () => {
    expect(machineLine('state', { state: 'offline', reason: 'read tcp 10.0.0.1:443' }, t)).toBe('offline');
    expect(machineLine('state', { state: 'offline', detail: 'read tcp 10.0.0.1:443' }, t)).toBe('offline');
  });
  it('keeps the reason of a refusal as it came', () => {
    expect(machineLine('refused', { reason: 'the path must be absolute' }, t)).toBe('the path must be absolute');
    expect(machineLine('file', { phase: 'start', op: 'read', path: '/a' }, t)).toBe('start · read · /a');
  });
});
