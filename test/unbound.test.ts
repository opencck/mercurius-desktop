import { describe, expect, it } from 'vitest';
import { takenFrom } from '../src/renderer/unbound.js';

// spec: brief/connections.md#список-машин-и-отзыв (main repository)
describe('a folder taken from a project in the panel of the agent', () => {
  it('is told only for this computer, with whether the person may give it back', async () => {
    const lists: Record<string, { items: { id: number; blocked: boolean; can: string[] }[] } | { error: string }> = {
      'project:1': { items: [{ id: 9, blocked: false, can: [] }, { id: 28, blocked: true, can: ['revoke', 'rebind'] }] },
      'project:2': { items: [{ id: 28, blocked: true, can: ['revoke'] }] },
      'project:3': { items: [{ id: 9, blocked: true, can: ['rebind'] }, { id: 28, blocked: false, can: ['unbind'] }] },
      'project:4': { error: 'offline' },
    };
    expect(await takenFrom(c => Promise.resolve(lists[c]!), 28, ['1', '2', '3', '4'])).toEqual({ 1: true, 2: false });
  });
});
