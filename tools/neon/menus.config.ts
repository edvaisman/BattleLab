import { defineConfig } from 'vitest/config';
import project from '../../vitest.config.js';

// Optional trajectory collection. Never part of the normal regression suite.
export default defineConfig({
  resolve: project.resolve,
  test: { include: ['tools/neon/menus.vitest.ts'], environment: 'node', testTimeout: 1800000 },
});
