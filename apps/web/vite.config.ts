import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `base: './'` sirve igual en GitHub Pages (subcarpeta del repositorio) y en el dominio propio.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, target: 'es2022' },
  server: { port: 5173 },
});
