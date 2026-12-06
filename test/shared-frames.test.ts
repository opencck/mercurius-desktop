import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The main process cannot load TypeScript from node_modules at run time, so it keeps its own copy of the frame
// parser; the copy must stay the one of mercurius-ui.
describe('src/shared/frames.ts', () => {
  it('is the parser of mercurius-ui, word for word', () => {
    const root = join(import.meta.dirname, '..');
    const norm = (s: string) => s.replace(/\r\n/g, '\n');
    expect(norm(readFileSync(join(root, 'src/shared/frames.ts'), 'utf8'))).toBe(norm(readFileSync(join(root, 'node_modules/@opencck/mercurius-ui/src/frames.ts'), 'utf8')));
  });
});
