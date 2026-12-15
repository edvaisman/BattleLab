import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  publicDir: path.resolve(__dirname, "../../assets"),
  base: process.env.VITE_BASE_PATH ?? './',
  resolve: {
    alias: {
      '@battlelab/scenario-schema': path.resolve(__dirname, '../../packages/scenario-schema/src/index.ts'),
      '@battlelab/terrain': path.resolve(__dirname, '../../packages/terrain/src/index.ts'),
      '@battlelab/simulation-core': path.resolve(__dirname, '../../packages/simulation-core/src/index.ts'),
      '@battlelab/analytics': path.resolve(__dirname, '../../packages/analytics/src/index.ts'),
      '@battlelab/renderer': path.resolve(__dirname, '../../packages/renderer/src/index.ts'),
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
    // Reuse the graphics library across game updates on the Pages origin.
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
