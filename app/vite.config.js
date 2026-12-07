import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API runs separately (backend/, port 4000). In development Vite forwards
// /api to it, so the app and the API share an origin and the session cookie.
// Set LINKBERY_API to point at another backend.
const API_TARGET = process.env.LINKBERY_API || 'http://localhost:4000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // 5183 is the origin the API allows by default (CLIENT_ORIGIN); writes from
  // another origin are refused by its CSRF check.
  server: {
    port: 5183,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
    },
  },
  preview: {
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
    },
  },
})
