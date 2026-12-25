import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Syntax is lowered for the older Chromium shells (360, QQ) still common on industrial PCs.
const browserTargets = ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'];

export default defineConfig({
  plugins: [react()],
  define: {
    // Replaced at build time (also in the prerender's SSR modules), so server and client agree.
    __BUILD_YEAR__: JSON.stringify(new Date().getFullYear()),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: browserTargets,
  },
  server: {
    port: 3000,
    host: true,
  },
});
