import { fileURLToPath } from 'node:url';

import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const API_TARGET = process.env.NOEM_PLANTUML_API ?? 'http://127.0.0.1:4321';

export default defineConfig({
  root: fileURLToPath(new URL('./ui', import.meta.url)),
  // Relative asset URLs so the build works from any static host / sub-path.
  base: './',
  plugins: [preact()],
  // The engine resolves its companion files relative to its own URL;
  // esbuild pre-bundling would break that in dev.
  optimizeDeps: { exclude: ['@plantuml/core'] },
  // `pnpm dev`: the API comes from the noem-plantuml server (scripts/dev.mts).
  // Its apiGuard only accepts its own origin, so Origin is rewritten too.
  server: {
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (request) => {
            if (request.getHeader('origin')) {
              request.setHeader('origin', API_TARGET);
            }
          });
        },
      },
    },
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/ui', import.meta.url)),
    emptyOutDir: true,
  },
});
