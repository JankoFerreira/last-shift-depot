import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build`        -> dist/ (served by server/index.mjs, which also hosts co-op)
// `npm run build:single` -> dist-single/index.html (one self-contained file, solo only)
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  base: './',
  server: {
    proxy: { '/ws': { target: 'ws://localhost:3001', ws: true } },
  },
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 1500,
  },
}));
