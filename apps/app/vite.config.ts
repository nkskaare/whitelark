import { execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { compareIds, ID } from './src/releaseNotesFormat';

/**
 * What search engines and link previews need to know about the site's own address: the canonical link, the share
 * picture and the site's name. Only with VITE_SITE_URL (services/edge/deploy.sh sets it from the domain), so a copy
 * hosted elsewhere never points at ours.
 */
const siteTags = (site = process.env.VITE_SITE_URL?.replace(/\/$/, '')): Plugin => ({
  name: 'site-tags',
  transformIndexHtml: () =>
    site
      ? [
          { tag: 'link', attrs: { rel: 'canonical', href: `${site}/` } },
          { tag: 'meta', attrs: { property: 'og:url', content: `${site}/` } },
          { tag: 'meta', attrs: { property: 'og:image', content: `${site}/share.jpg` } },
          { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
          { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
          {
            tag: 'script',
            attrs: { type: 'application/ld+json' },
            children: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'Whitelark',
              url: `${site}/`,
            }),
          },
        ]
      : [],
});

/**
 * version.json, `{"version":"0.64"}`: the newest release in release-notes/, for whatever follows the deployed site (the
 * hosting's box polls it to run the same version). public/_headers serves it with no-cache.
 */
const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    const ids = readdirSync(new URL('./release-notes/', import.meta.url))
      .map((f) => f.replace(/\.md$/, ''))
      .filter((id) => ID.test(id));
    const version = ids.sort(compareIds).at(-1);
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ version })}\n` });
  },
});

/** The commit being built, with a "+" when there are changes on top of it; empty without git (a downloaded copy). */
const commit = () => {
  const git = (args: string) =>
    execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  try {
    return git('rev-parse --short HEAD') + (git('status --porcelain --untracked-files=no') ? '+' : '');
  } catch {
    return '';
  }
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), siteTags(), versionFile()],
  define: { __COMMIT__: JSON.stringify(commit()) },
  // cors: the native app (origin capacitor://localhost) downloads data from this dev server.
  server: {
    port: 5199,
    host: true,
    cors: true,
    // The whole /api is the Worker (services/edge), in Docker Compose (infra/), as on whitelark.app. WORKER_URL: another
    // one (a second stack on its own port, to try a change beside the running one).
    // Without a Worker running, our tile sets are answered as missing: the maps under them show, not a blank country.
    proxy: {
      '/api': {
        target: process.env.WORKER_URL ?? 'http://localhost:8787',
        // A hosted one answers to its own name only.
        changeOrigin: !!process.env.WORKER_URL?.startsWith('https:'),
        configure: (proxy) => {
          proxy.on('error', (_, req, res) => {
            if (req.url?.startsWith('/api/tilesets/') && 'writeHead' in res && !res.headersSent)
              res.writeHead(404, { 'Cache-Control': 'no-store' }).end();
          });
        },
      },
    },
  },
  // MapLibre 6 loads its worker relative to its own module; pre-bundling breaks that path.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  build: {
    // The browsers we build for: Vite's default ("baseline widely available") but with iOS 16.0, the iOS app's own
    // minimum, in place of 16.4. CSS nesting is turned into plain rules for these (docs/PLAN-css-split.md).
    target: ['chrome111', 'edge111', 'firefox114', 'safari16', 'ios16'],
    // public/ holds _headers (Cloudflare), the icons and the share picture: for the web only.
    copyPublicDir: mode !== 'native',
  },
}));
