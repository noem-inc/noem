import { readFileSync } from 'node:fs';

import { defineConfig } from 'tsup';

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  treeshake: true,
  // Inlined so the CLI does not read package.json at runtime.
  define: { __VERSION__: JSON.stringify(version) },
  // tsup removes `**/*` plus these patterns; the negation keeps dist/ui,
  // which belongs to the Vite build.
  clean: ['!ui/**'],
  dts: false,
  sourcemap: true,
  outDir: 'dist',
});
