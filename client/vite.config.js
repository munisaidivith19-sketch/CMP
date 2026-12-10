import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const API = process.env.VITE_API_PROXY || 'http://127.0.0.1:5000';

// While the API server is still connecting to MongoDB on dev startup, return a
// clean 503 instead of spamming AggregateError [ECONNREFUSED] stack traces.
const handleProxyError = (proxy) => {
  proxy.on('error', (err, _req, res) => {
    if (err?.code === 'ECONNREFUSED' && res && typeof res.writeHead === 'function') {
      if (!res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '2' });
        res.end(JSON.stringify({ message: 'API server is starting up, please retry in a moment.' }));
      }
      return;
    }
    if (res && typeof res.destroy === 'function') res.destroy();
  });
};

// Vendor libraries split into their own long-cached chunks.
const vendorChunk = (pkgs) => new RegExp(`[\\\\/]node_modules[\\\\/](${pkgs.join('|')})[\\\\/]`);

// Production bundles (app and web worker) carry no console / debugger
// statements (no stray data in the browser console) and no license comments.
const productionOutput = (mode) =>
  mode === 'production'
    ? { minify: { compress: { dropConsole: true, dropDebugger: true } }, comments: { legal: false } }
    : {};

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // In development every /api, /uploads and /socket.io request is proxied to the
  // Express server, so the browser sees a single origin (cookies just work).
  server: {
    port: 5173,
    proxy: {
      '/api': { target: API, changeOrigin: true, configure: handleProxyError },
      '/uploads': { target: API, changeOrigin: true, configure: handleProxyError },
      '/socket.io': { target: API, changeOrigin: true, ws: true, configure: handleProxyError },
    },
  },
  // The bus map's MapLibre worker is bundled into one same-origin file
  // (?worker&url), so the CSP never needs blob: or remote scripts for it.
  worker: {
    format: 'es',
    rolldownOptions: { output: productionOutput(mode) },
  },
  build: {
    // Never publish source maps: they would hand out the original source.
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        ...productionOutput(mode),
        codeSplitting: {
          groups: [
            { name: 'react', test: vendorChunk(['react', 'react-dom', 'react-router', 'react-router-dom', 'scheduler']) },
            { name: 'redux', test: vendorChunk(['@reduxjs/toolkit', 'react-redux', 'redux', 'immer', 'reselect']) },
            { name: 'charts', test: vendorChunk(['recharts', 'd3-[a-z]+', 'victory-vendor']) },
          ],
        },
      },
    },
  },
}));
