import type { CapacitorConfig } from '@capacitor/cli';

// The web app is bundled into the iOS app (dist/), so it starts with no network.
// Data (condition bundles) is fetched from VITE_DATA_BASE, see .env.native. Offline packs are built on the device.
const config: CapacitorConfig = {
  appId: 'app.whitelark',
  appName: 'Whitelark',
  webDir: 'dist',
};

export default config;
