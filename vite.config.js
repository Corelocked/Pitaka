import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  css: {
    postcss: {
      plugins: []
    }
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8788',
        changeOrigin: true
      }
    }
  },
  build: {
    manifest: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined

          // Loaded after startup (see src/firebase.js), so keep it out of the eager Firebase chunk.
          if (/@firebase\/(analytics|installations)\/|firebase\/analytics\//.test(id)) {
            return 'firebase-analytics'
          }

          // Loaded once someone signs in (see src/firestore.js).
          if (/@firebase\/(firestore|webchannel-wrapper)\/|firebase\/firestore\//.test(id)) {
            return 'firebase-firestore'
          }

          if (id.includes('firebase')) {
            return 'firebase'
          }

          if (id.includes('react-dom') || id.includes('/react/')) {
            return 'react-vendor'
          }

          // Only packages on the initial path share the eager vendor chunk. Others (e.g.
          // @emailjs/browser) stay with their lazy importer so they are not preloaded.
          if (id.includes('/@capacitor/') || id.includes('/react-router')) {
            return 'vendor'
          }

          return undefined
        },
      },
    },
  },
})
