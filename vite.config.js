import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        // EPMT_API_PORT lets local development use another port when Windows reserves 3001.
        target: `http://localhost:${process.env.EPMT_API_PORT || 3001}`,
        changeOrigin: true,
      },
    },
  },
})
