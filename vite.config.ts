/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import { live, version } from './scripts/live-plugin.ts';
import { serviceWorker } from './scripts/sw-plugin.ts';

// `--mode live` is the build with player stats, for `npm run deploy`. Any other build has none.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [...(mode === 'live' ? [live(loadEnv(mode, process.cwd()))] : []), serviceWorker()],
  define: { 'import.meta.env.VITE_VERSION': JSON.stringify(version()) },
  server: { host: true },
  build: {
    target: 'es2022',
    // The physics engine (Rapier, -compat build) embeds its WebAssembly as
    // base64, so its chunk is ~4.3 MB (1.6 MB gzipped) and cannot shrink further. Everything
    // else stays well under this limit; the service worker keeps it offline.
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      input: mode === 'live' ? ['index.html', 'admin.html', 'privacy.html'] : ['index.html'],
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
}));
