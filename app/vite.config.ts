import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3040' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
