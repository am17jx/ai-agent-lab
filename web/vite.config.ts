import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // السيرفر (node server.js) بدون cors: الطلبات على /api تمر من Vite
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
