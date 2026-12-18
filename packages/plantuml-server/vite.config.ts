import { fileURLToPath } from 'node:url';

import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('./ui', import.meta.url)),
  // Relative asset URLs so the build works from any static host / sub-path.
  base: './',
  plugins: [preact()],
  // The engine resolves its companion files relative to its own URL;
  // esbuild pre-bundling would break that in dev.
  optimizeDeps: { exclude: ['@plantuml/core'] },
  build: {
    outDir: fileURLToPath(new URL('./dist/ui', import.meta.url)),
    emptyOutDir: true,
  },
});
