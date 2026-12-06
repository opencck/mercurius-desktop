import { describe, expect, it } from 'vitest';
import { parseServerFrame } from '../src/shared/frames.js';

describe('parseServerFrame', () => {
  it('reads a message of the agent with its buttons', () => {
    const frame = parseServerFrame(JSON.stringify({
      type: 'message', id: 'm7', text: 'Allow?', parse_mode: 'html', reply_to: null,
      buttons: [[{ text: 'Yes', data: 'ok:1' }, { text: 'No', data: 'no:1' }]],
    }));
    expect(frame).toEqual({ type: 'message', id: 'm7', text: 'Allow?', buttons: [[{ text: 'Yes', data: 'ok:1' }, { text: 'No', data: 'no:1' }]] });
  });

  it('reads the lists of projects and chats', () => {
    expect(parseServerFrame(JSON.stringify({ type: 'projects', items: [{ id: 3, name: 'Site', goal: 'g', status: 'active', access: 'own' }] })))
      .toEqual({ type: 'projects', items: [{ id: 3, name: 'Site', goal: 'g', status: 'active', access: 'own' }] });
    expect(parseServerFrame(JSON.stringify({ type: 'chats', items: [{ id: 'ws:p2', kind: 'private', title: 'Me' }, { id: 'telegram:-1', kind: 'project', title: 'Site', project: 3, channel: 'telegram' }] })))
      .toEqual({ type: 'chats', items: [{ id: 'ws:p2', kind: 'private', title: 'Me' }, { id: 'telegram:-1', kind: 'project', title: 'Site', project: 3, channel: 'telegram' }] });
  });

  it('keeps the name of a file but not its content', () => {
    expect(parseServerFrame(JSON.stringify({ type: 'file', id: 'm9', kind: 'document', name: 'a.txt', caption: '', content_base64: 'aGk=' })))
      .toEqual({ type: 'file', id: 'm9', name: 'a.txt', caption: '' });
  });

  it('drops what is not a frame it knows', () => {
    expect(parseServerFrame('not json')).toBeNull();
    expect(parseServerFrame('[]')).toBeNull();
    expect(parseServerFrame(JSON.stringify({ type: 'message', id: 5, text: 'x' }))).toBeNull();
    expect(parseServerFrame(JSON.stringify({ type: 'unknown' }))).toBeNull();
    expect(parseServerFrame(JSON.stringify({ type: 'message', id: 'm1', text: 'x', buttons: [[{ text: 1, data: 'a' }]] }))).toBeNull();
  });

  it('drops a list item that is malformed and keeps the rest', () => {
    const frame = parseServerFrame(JSON.stringify({ type: 'projects', items: [{ id: 'x' }, { id: 1, name: 'A', goal: '', status: 'active', access: 'read' }] }));
    expect(frame).toEqual({ type: 'projects', items: [{ id: 1, name: 'A', goal: '', status: 'active', access: 'read' }] });
  });
});
