import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@ads-control/shared': path.resolve(__dirname, '../../packages/shared/src')
    }
  },
  server: {
    port: 3000,
    allowedHosts: (loadEnv(mode, __dirname, 'ADS_CONTROL_DEV_HOST').ADS_CONTROL_DEV_HOST || '')
      .split(',')
      .map((host) => host.trim())
      .filter(Boolean),
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true
      }
    }
  }
}));
