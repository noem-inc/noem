import { defineConfig } from 'tsup';

export default defineConfig({
  // CLI entry only for now. The browser UI will get its own entry
  // (platform: 'browser') once it exists.
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  treeshake: true,
  clean: true,
  dts: false,
  sourcemap: true,
  outDir: 'dist',
});
