import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'client',
  publicDir: '../img',
  build: { outDir: '../dist', emptyOutDir: true }
});
