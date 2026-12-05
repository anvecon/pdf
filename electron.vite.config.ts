import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve(__dirname, 'src/renderer/src'),
        '@core': resolve(__dirname, 'src/core')
      }
    },
    plugins: [react()],
    build: {
      // pdf.js uses top-level await / modern syntax
      target: 'esnext'
    },
    worker: {
      format: 'es'
    }
  }
})
