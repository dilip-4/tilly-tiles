/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { serviceWorker } from './scripts/sw-plugin.ts';

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  server: { host: true },
  build: {
    target: 'es2022',
    // The physics engine (Rapier, -compat build) embeds its WebAssembly as
    // base64, so its chunk is ~4.3 MB (1.6 MB gzipped) and cannot shrink further. Everything
    // else stays well under this limit; the service worker keeps it offline.
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /@dimforge/ },
            { name: 'three', test: /node_modules[\/]three/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
  },
});
