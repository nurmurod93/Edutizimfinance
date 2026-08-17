import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // API alohida portda turadi; brauzer uchun hammasi bitta origin bo'lib ko'rinadi.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
