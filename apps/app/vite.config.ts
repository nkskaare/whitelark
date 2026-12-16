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
      // CONDITIONS_URL: another copy of the service (one on its own port, to try a change beside the running stack).
      '/api/conditions': { target: process.env.CONDITIONS_URL ?? 'http://localhost:5201', rewrite: (p) => p.replace(/^\/api\/conditions/, '') },
      // The tile cache (infra/: nginx before services/tiles); `pnpm tiles` alone is its origin, on 5203, uncached.
      '/api/tiles': { target: 'http://localhost:5202', rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
  // MapLibre 6 loads its worker relative to its own module; pre-bundling breaks that path.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  build: {
    // The browsers we build for: Vite's default ("baseline widely available") but with iOS 16.0, the iOS app's own
    // minimum, in place of 16.4. CSS nesting is turned into plain rules for these (docs/PLAN-css-split.md).
    target: ['chrome111', 'edge111', 'firefox114', 'safari16', 'ios16'],
    // public/ holds data, packs and _headers (Cloudflare). The native app downloads data and packs instead of shipping them.
    copyPublicDir: mode !== 'native',
  },
}));
