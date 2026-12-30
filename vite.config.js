import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Em desenvolvimento e no preview, /api vai para a API (porta 3041).
const proxy = { '/api': { target: 'http://127.0.0.1:3041', changeOrigin: false } };

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  build: { rollupOptions: { input: { painel: resolve(import.meta.dirname, 'index.html'), proposta: resolve(import.meta.dirname, 'proposta.html') } } },
});
