import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react';
export default defineConfig({ root: 'web', plugins: [react()], build: { outDir: '../app/public', emptyOutDir: true, chunkSizeWarningLimit: 3000 }, server: { proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true, configure: p => p.on('proxyReq', r => r.removeHeader('origin')) } } } });
