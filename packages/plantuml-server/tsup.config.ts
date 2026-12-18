import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  treeshake: true,
  // tsup removes `**/*` plus these patterns; the negation keeps dist/ui,
  // which belongs to the Vite build.
  clean: ['!ui/**'],
  dts: false,
  sourcemap: true,
  outDir: 'dist',
});
