import { defineConfig } from 'vite';

export default defineConfig({
  base: '/home-manager/',
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
