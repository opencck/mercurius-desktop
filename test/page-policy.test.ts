// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const policy = new Map((/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '').split(';').map((d) => {
  const [name = '', ...sources] = d.trim().split(/\s+/);
  return [name, sources] as const;
}));

// spec: brief/client-app.md#видео-в-чате (main repository)
describe('the policy of the page', () => {
  it('lets the page play a sound and a video it made itself or the main process brings, and nothing from the network', () => {
    expect(policy.get('media-src')).toEqual(['blob:', 'agent-media:']);
    expect(policy.get('img-src')).toContain('blob:');
    expect(policy.get('default-src')).toEqual(["'none'"]);
    expect(policy.get('connect-src')).toEqual(["'none'"]);
  });
});
