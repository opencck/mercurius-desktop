import { describe, expect, it } from 'vitest';
import { microphoneOnly, pageMay } from '../electron/permissions.js';

const PAGE = 'file:///C:/app/resources/renderer/index.html';

describe('the permissions of the window', () => {
  it('gives the microphone to the own page and nothing else', () => {
    expect(microphoneOnly('media', { requestingUrl: PAGE, mediaTypes: ['audio'] }, PAGE)).toBe(true);
    expect(microphoneOnly('media', { requestingUrl: 'file:///', mediaType: 'audio' }, PAGE)).toBe(true);
    expect(microphoneOnly('media', { requestingUrl: PAGE, mediaTypes: ['audio', 'video'] }, PAGE)).toBe(false);
    expect(microphoneOnly('media', { requestingUrl: PAGE, mediaTypes: [] }, PAGE)).toBe(false);
    expect(microphoneOnly('media', { requestingUrl: 'https://evil.example/', mediaTypes: ['audio'] }, PAGE)).toBe(false);
    expect(microphoneOnly('notifications', { requestingUrl: PAGE }, PAGE)).toBe(false);
    expect(microphoneOnly('media', undefined, PAGE)).toBe(false);
    expect(microphoneOnly('media', { mediaType: 'video' }, 'http://localhost:5173/')).toBe(false);
    expect(microphoneOnly('media', { requestingUrl: 'http://localhost:5173/x', mediaType: 'audio' }, 'http://localhost:5173/')).toBe(true);
  });

  it('lets a video of the own page take the whole screen', () => {
    expect(pageMay('fullscreen', { requestingUrl: PAGE }, PAGE)).toBe(true);
    expect(pageMay('fullscreen', { requestingUrl: 'https://evil.example/' }, PAGE)).toBe(false);
  });

  it('lets the own page write a text to the clipboard, and never read it', () => {
    expect(pageMay('clipboard-sanitized-write', { requestingUrl: PAGE }, PAGE)).toBe(true);
    expect(pageMay('clipboard-sanitized-write', { requestingUrl: 'file:///' }, PAGE)).toBe(true);
    expect(pageMay('clipboard-sanitized-write', undefined, PAGE), 'a check may name no address').toBe(true);
    expect(pageMay('clipboard-sanitized-write', { requestingUrl: 'https://evil.example/' }, PAGE)).toBe(false);
    expect(pageMay('clipboard-read', { requestingUrl: PAGE }, PAGE)).toBe(false);
    expect(pageMay('notifications', { requestingUrl: PAGE }, PAGE)).toBe(false);
    expect(pageMay('media', { requestingUrl: PAGE, mediaTypes: ['audio'] }, PAGE), 'the microphone stays').toBe(true);
    expect(pageMay('media', { requestingUrl: PAGE, mediaTypes: ['video'] }, PAGE)).toBe(false);
  });
});
