import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the site from /<repo-name>/. The workflow sets BASE_PATH;
// relative './' also works for any sub-path because routing is hash-based.
export default defineConfig(({ mode }) => ({
  base: process.env.BASE_PATH ?? './',
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === 'single'
      ? [viteSingleFile()]
      : [
          // Offline support: every file of the app is cached on first visit,
          // so the editor, 3D view and exports keep working without internet.
          VitePWA({
            registerType: 'autoUpdate',
            injectRegister: 'auto',
            includeAssets: ['apple-touch-icon.png'],
            manifest: {
              name: 'Basketball Tactics Studio',
              short_name: 'Тактика',
              description: 'Баскетбольная тактическая доска: комбинации в 2D и 3D, анимация и экспорт видео.',
              lang: 'ru',
              theme_color: '#141518',
              background_color: '#141518',
              display: 'standalone',
              orientation: 'any',
              start_url: './',
              scope: './',
              icons: [
                { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
                { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
                { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,woff2,woff,png,svg,webmanifest}'],
              maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
              navigateFallback: 'index.html',
              cleanupOutdatedCaches: true,
            },
          }),
        ]),
  ],
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
}));
