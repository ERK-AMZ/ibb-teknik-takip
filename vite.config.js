import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      includeAssets: ['icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'İBB Teknik Takip',
        short_name: 'Teknik Takip',
        description: 'Arıza, bakım, mesai ve izin takibi',
        theme_color: '#FFFFFF',
        background_color: '#F4F6F8',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
        globIgnores: ['**/node_modules/**', 'assets/pptxgen*.js', 'assets/jszip*.js'] // sunum aracı büyük: yalnız sunum oluşturulurken iner
      }
    })
  ]
});
