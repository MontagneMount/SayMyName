// 3.2 网页版构建入口：npm run build:web → dist-web/（和桌面版的 dist/ 分开）。
// MODE=web 时 src/platform/index.js 在没有 window.api 的情况下返回网页版实现（IndexedDB 存储等）。
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  mode: 'web',
  plugins: [react()],
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    target: 'es2020',
  },
});
