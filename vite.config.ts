import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [react(), VitePWA({
    strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', registerType: 'autoUpdate', injectRegister: null,
    injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png}'], globIgnores: ['ocr/**'] },
    manifest: {
      id: '/', name: 'Casa en Automático', short_name: 'Casa', description: 'Las tareas de la casa, en orden.', lang: 'es-AR',
      start_url: '/', scope: '/', display: 'standalone', background_color: '#f4f4f4', theme_color: '#f4f4f4',
      icons: [
        { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icono-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icono-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
  })],
})
