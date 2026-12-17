import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // API_PORT لازم يطابق PORT مال server.js (الافتراضي 3000)
  const apiPort = loadEnv(mode, '.', '').API_PORT || '3000';
  return {
    plugins: [react(), tailwindcss()],
    // السيرفر (node server.js) بدون cors: الطلبات على /api تمر من Vite
    server: { proxy: { '/api': `http://127.0.0.1:${apiPort}` } },
    // الخطوط ملفات عادية، مو data: داخل الـ CSS، لأن سياسة المحتوى بالسيرفر ما تسمح بيها
    build: { assetsInlineLimit: 0 },
  };
});
