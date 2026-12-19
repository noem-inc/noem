import { defineConfig } from 'vitest/config';

import rootConfig from '../../vitest.config';

// Server (src/) and the UI's pure logic (ui/src/) both run in Node: the UI
// tests cover modules without DOM access (paths, tree, tokenizer, includes).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'ui/src/**/*.test.ts'],
    coverage: {
      ...rootConfig.test?.coverage,
      include: ['src/**/*.ts', 'ui/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.ts', 'ui/src/**/*.d.ts'],
    },
  },
});
