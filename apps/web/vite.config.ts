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
    // Keep immutable setup data and the graphics runtime cacheable across UI updates.
    rollupOptions: {
      ...(process.env.VITE_COMMAND_DESK === '1'
        ? { input: { index: path.resolve(__dirname, 'index.html'), desk: path.resolve(__dirname, 'desk.html'), 'command-room': path.resolve(__dirname, 'command-room.html'), supply: path.resolve(__dirname, 'supply.html') } }
        : {}),
      output: {
        manualChunks(id) {
          if (id.endsWith('/v3/chain/weights.json')) return 'command-policies';
          if (id.includes('/node_modules/three/')) return 'three';
          if (id.includes('/content/scenarios/') && id.endsWith('.battlelab.json')) return 'catalog';
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
