import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: true },
  build: { target: 'es2022', outDir: 'dist', sourcemap: false },
  test: { globals: true, environment: 'node', include: ['tests/**/*.test.ts'] },
});
