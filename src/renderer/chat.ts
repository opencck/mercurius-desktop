// The lines of the private chat and how frames of the agent change them. Pure, so it is tested without a window.
import type { Button, ServerFrame } from '../shared/frames.js';

export type Line = { id: string; from: 'me' | 'agent'; text: string; buttons: Button[][]; pending: boolean; failed?: true };

const MAX_LINES = 500;

const keep = (lines: Line[]): Line[] => (lines.length > MAX_LINES ? lines.slice(lines.length - MAX_LINES) : lines);

/** My message, shown at once and marked pending until the agent acknowledges it. */
export function sent(lines: Line[], text: string): Line[] {
  return keep([...lines, { id: '', from: 'me', text, buttons: [], pending: true }]);
}

/**
 * The link broke: messages still waiting for an ack may never have reached the agent. They are marked as not sent, so
 * an ack after the reconnect cannot be taken for theirs.
 */
export function notSent(lines: Line[]): Line[] {
  return lines.some(l => l.pending) ? lines.map(l => (l.pending ? { ...l, pending: false, failed: true } : l)) : lines;
}

export function applyFrame(lines: Line[], frame: ServerFrame): Line[] {
  switch (frame.type) {
    case 'ack': {
      const i = lines.findIndex(l => l.from === 'me' && l.pending);
      if (i < 0) {
        return lines;
      }
      const out = [...lines];
      out[i] = { ...lines[i]!, id: frame.id, pending: false };
      return out;
    }
    case 'message':
      return keep([...lines, { id: frame.id, from: 'agent', text: frame.text, buttons: frame.buttons, pending: false }]);
    case 'file':
      return keep([...lines, { id: frame.id, from: 'agent', text: '📎 ' + frame.name + (frame.caption === '' ? '' : '\n' + frame.caption), buttons: [], pending: false }]);
    case 'edit':
      return lines.map(l => (l.id === frame.id && l.from === 'agent' ? { ...l, text: frame.text, buttons: frame.buttons } : l));
    case 'delete':
      return lines.filter(l => !(l.id === frame.id && l.from === 'agent'));
    default:
      return lines;
  }
}
