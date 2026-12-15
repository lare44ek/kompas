import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'data/floors.json', 'data/content.json'],
      manifest: {
        name: 'Компас · РГУ им. А.Н. Косыгина',
        short_name: 'Компас',
        description: 'Офлайн-справочник, расписание, миграционные сроки и планы корпусов для иностранных студентов РГУ им. А.Н. Косыгина',
        theme_color: '#1d5bb8',
        background_color: '#e9ecf0',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,json}'],
        globIgnores: ['data/schedule/groups/*.json'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.searchParams.has('__ping'),
            handler: 'NetworkOnly'
          },
          {
            urlPattern: /\/data\/schedule\/.*\.json$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'kompas-schedule-v1',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 }
            }
          }
        ]
      }
    })
  ]
});
