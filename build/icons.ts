// The icons the page uses, cut from the Lucide set at build time: the page never asks the Iconify API (the CSP
// forbids connections), and the bundle carries only the icons it names.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getIcons } from '@iconify/utils';
import type { IconifyJSON } from '@iconify/types';
import type { Plugin } from 'vite';

const ID = 'virtual:icons';
const RESOLVED = '\0' + ID;

function names(dirs: string[]): string[] {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else if (/\.(vue|ts|js|mjs)$/.test(entry)) {
        for (const m of readFileSync(path, 'utf8').matchAll(/i-lucide-([a-z0-9-]+)/g)) {
          found.add(m[1]!);
        }
      }
    }
  };
  dirs.forEach(walk);
  return [...found].sort();
}

export function icons(root: string): Plugin {
  return {
    name: 'mercurius-icons',
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) {
        return null;
      }
      const set = JSON.parse(readFileSync(join(root, 'node_modules/@iconify-json/lucide/icons.json'), 'utf8')) as IconifyJSON;
      const wanted = names([join(root, 'src'), join(root, 'node_modules/@opencck/mercurius-ui/src'), join(root, 'node_modules/@nuxt/ui/dist')]);
      const subset = getIcons(set, wanted);
      if (subset === null) {
        throw new Error('no Lucide icons found');
      }
      return `export default ${JSON.stringify(subset)};`;
    },
  };
}
