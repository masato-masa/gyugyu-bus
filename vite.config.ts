import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /gyugyu-bus/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/gyugyu-bus/' : '/',
}));
