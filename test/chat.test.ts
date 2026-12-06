import { describe, expect, it } from 'vitest';
import { applyFrame, notSent, sent, type Line } from '../src/renderer/chat.js';

describe('the private chat', () => {
  it('shows my message as pending until the agent acknowledges it', () => {
    let lines: Line[] = sent([], 'hello');
    expect(lines).toEqual([{ id: '', from: 'me', text: 'hello', buttons: [], pending: true }]);
    lines = applyFrame(lines, { type: 'ack', id: 'm4' });
    expect(lines).toEqual([{ id: 'm4', from: 'me', text: 'hello', buttons: [], pending: false }]);
  });

  it('marks pending messages as not sent when the link breaks, so a later ack goes to the right one', () => {
    let lines: Line[] = notSent(sent([], 'lost'));
    expect(lines[0]).toMatchObject({ text: 'lost', pending: false, failed: true });
    lines = applyFrame(sent(lines, 'second'), { type: 'ack', id: 'm9' });
    expect(lines.map(l => [l.text, l.id, l.failed === true])).toEqual([['lost', '', true], ['second', 'm9', false]]);
  });

  it('adds, edits and deletes messages of the agent', () => {
    let lines: Line[] = applyFrame([], { type: 'message', id: 'm1', text: 'Allow?', buttons: [[{ text: 'Yes', data: 'y' }]] });
    lines = applyFrame(lines, { type: 'edit', id: 'm1', text: 'Allowed', buttons: [] });
    expect(lines).toEqual([{ id: 'm1', from: 'agent', text: 'Allowed', buttons: [], pending: false }]);
    expect(applyFrame(lines, { type: 'delete', id: 'm1' })).toEqual([]);
  });

  it('shows a file of the agent by its name', () => {
    const lines = applyFrame([], { type: 'file', id: 'm2', name: 'report.pdf', caption: 'done' });
    expect(lines[0]?.text).toBe('📎 report.pdf\ndone');
  });

  it('ignores frames that are not about the chat', () => {
    const lines: Line[] = [];
    expect(applyFrame(lines, { type: 'typing' })).toBe(lines);
    expect(applyFrame(lines, { type: 'projects', items: [] })).toBe(lines);
  });

  it('keeps at most the last 500 lines', () => {
    let lines: Line[] = [];
    for (let i = 0; i < 510; i++) {
      lines = applyFrame(lines, { type: 'message', id: 'm' + i, text: String(i), buttons: [] });
    }
    expect(lines.length).toBe(500);
    expect(lines[0]?.text).toBe('10');
  });
});
