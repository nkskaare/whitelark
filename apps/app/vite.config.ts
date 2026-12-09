import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // cors: the native app (origin capacitor://localhost) downloads data and packs from this dev server.
  server: {
    port: 5199, host: true, cors: true,
    // The local wind model runs in its own service (services/wind, `pnpm wind`).
    proxy: {
      '/api/wind': { target: 'http://localhost:5200', rewrite: (p) => p.replace(/^\/api/, '') },
      '/api/conditions': { target: 'http://localhost:5201', rewrite: (p) => p.replace(/^\/api\/conditions/, '') },
    },
  },
  // MapLibre 6 loads its worker relative to its own module; pre-bundling breaks that path.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  build: {
    // public/ only holds data and packs. The native app downloads them instead of shipping them.
    copyPublicDir: mode !== 'native',
  },
}));
