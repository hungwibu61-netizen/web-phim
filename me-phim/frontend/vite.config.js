import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Mọi request /api/* được chuyển sang backend Node.js (cổng 5000), kể cả luồng chat streaming
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:5000' } },
});
