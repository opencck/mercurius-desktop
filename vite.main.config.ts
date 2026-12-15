import { builtinModules } from 'node:module';
import { defineConfig } from 'vite';

// The main process and the preload, bundled from TypeScript: the protocol core of mercurius-ui is compiled from its
// sources in node_modules (the library ships no build). Electron, Node, ws and electron-updater stay outside the bundle.
// `--mode preload` builds the preload: CommonJS, as a sandboxed preload must be.
export default defineConfig(({ mode }) => {
  const preload = mode === 'preload';
  return {
    build: {
      ssr: preload ? 'electron/preload.cts' : 'electron/main.ts',
      outDir: 'dist-electron',
      emptyOutDir: !preload,
      target: 'node22',
      minify: false,
      sourcemap: false,
      rolldownOptions: {
        external: ['electron', 'ws', 'electron-updater', ...builtinModules, ...builtinModules.map(m => `node:${m}`)],
        output: { format: preload ? 'cjs' : 'es', entryFileNames: preload ? 'preload.cjs' : 'main.js' },
      },
    },
    ssr: { noExternal: ['@opencck/mercurius-ui'], external: ['electron', 'ws', 'electron-updater'] },
  };
});
