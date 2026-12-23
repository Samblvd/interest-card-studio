import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

function resolveBase(): string {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/$/, '');
  const buildId = process.env.RDFZ_BUILD_ID?.trim();
  if (basePath && buildId) return `${basePath}/_assets/${buildId}/`;
  if (basePath) return `${basePath}/`;
  return './';
}

export default defineConfig({
  plugins: [react()],
  base: resolveBase(),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
