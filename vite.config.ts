/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import ui from '@nuxt/ui/vite';
import { icons } from './build/icons.js';

// The renderer only. The page is loaded from a file, so paths are relative; no router — the client has a few views.
export default defineConfig({
  base: './',
  plugins: [vue(), ui({ router: false, ui: { colors: { primary: 'mercury', secondary: 'gold', neutral: 'slate' } } }), icons(import.meta.dirname)],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
