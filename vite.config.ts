import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// base './' makes the build work from any GitHub Pages path (user.github.io/<repo>/)
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      // rhino3dm (the .3dm export) has a Node.js branch that never runs in the browser
      external: ['ws', 'fs', 'path', 'crypto', 'module', 'url'],
    },
  },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
});
