import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@battlelab/scenario-schema': path.resolve(__dirname, 'packages/scenario-schema/src/index.ts'),
      '@battlelab/terrain': path.resolve(__dirname, 'packages/terrain/src/index.ts'),
      '@battlelab/simulation-core': path.resolve(__dirname, 'packages/simulation-core/src/index.ts'),
      '@battlelab/analytics': path.resolve(__dirname, 'packages/analytics/src/index.ts'),
      '@battlelab/renderer': path.resolve(__dirname, 'packages/renderer/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
  },
});
