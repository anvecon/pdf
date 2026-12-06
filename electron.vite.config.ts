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
    // onnxruntime-web (OCR MRZ worker) finds its wasm with new URL(..., import.meta.url); dev
    // pre-bundling would move the module away from the wasm file.
    optimizeDeps: {
      exclude: ['onnxruntime-web']
    },
    build: {
      // pdf.js uses top-level await / modern syntax
      target: 'esnext'
    },
    worker: {
      format: 'es'
    }
  }
})
