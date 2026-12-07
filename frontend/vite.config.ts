import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
    fs: {
      allow: ['..'],
    },
    proxy: {
      '/api/gemini': {
        target: 'http://127.0.0.1:8002',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res && !res.headersSent) {
              res.writeHead(503, {
                'Content-Type': 'application/json',
                'Retry-After': '1',
              });
              res.end(
                JSON.stringify({
                  status: 'starting',
                  detail: 'AI service is initializing. Retrying automatically...',
                })
              );
            }
          });
        },
      },
      '/ws/gemini-live': {
        target: 'ws://127.0.0.1:8002',
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res && !res.headersSent) {
              res.writeHead(503, {
                'Content-Type': 'application/json',
                'Retry-After': '1',
              });
              res.end(
                JSON.stringify({
                  status: 'starting',
                  detail: 'Backend service is starting up. Retrying automatically...',
                })
              );
            }
          });
        },
      },
      '/health': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res && !res.headersSent) {
              res.writeHead(503, {
                'Content-Type': 'application/json',
                'Retry-After': '1',
              });
              res.end(JSON.stringify({ status: 'starting' }));
            }
          });
        },
      },
    },
  },
  preview: {
    allowedHosts: true,
  },
})
