import { defineConfig, build } from 'vite';
import { resolve } from 'node:path';
import { copyFileSync, mkdirSync } from 'node:fs';

export default defineConfig({
  plugins: [
    {
      name: 'build-extension-scripts',
      async closeBundle() {
        // 1. Build content script as a standalone IIFE bundle (no import/export syntax)
        await build({
          configFile: false,
          build: {
            outDir: 'dist',
            emptyOutDir: false,
            minify: false,
            lib: {
              entry: resolve(__dirname, 'src/content.tsx'),
              name: 'AdsControlContent',
              formats: ['iife'],
              fileName: () => 'content.js'
            }
          }
        });

        // 2. Build background service worker as a standalone IIFE bundle
        await build({
          configFile: false,
          build: {
            outDir: 'dist',
            emptyOutDir: false,
            minify: false,
            lib: {
              entry: resolve(__dirname, 'src/background.ts'),
              name: 'AdsControlBackground',
              formats: ['iife'],
              fileName: () => 'background.js'
            }
          }
        });

        // 3. Copy manifest.json, managed policy schema, and store icons
        copyFileSync('manifest.json', 'dist/manifest.json');
        copyFileSync('managed_schema.json', 'dist/managed_schema.json');
        mkdirSync('dist/icons', { recursive: true });
        for (const size of ['16', '48', '128']) {
          copyFileSync(`icons/icon-${size}.png`, `dist/icons/icon-${size}.png`);
        }
      }
    }
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'popup.html')
      },
      output: {
        entryFileNames: '[name].js'
      }
    }
  }
});
