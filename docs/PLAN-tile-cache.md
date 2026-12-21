# Plan: our own tile cache, a CDN for maps and terrain

From the user (2026-12-13): cache the maps ourselves. It is the same handful of maps for everyone, so a cache in front
of them takes load off the map servers and makes the app faster. Simulate it in our Docker Compose first, as the
conditions stack is. Whitelark is planned as an open-source project funded by sponsoring, not a commercial app; where a
licence doesn't allow caching, we don't cache that source.

## What exists

- **The app fetches map tiles straight from each provider** (`packages/core/src/basemaps.ts`): Kartverket (topo,
  grey), OpenTopoMap, swisstopo (colour, grey, winter, ski and snowshoe routes), Esri imagery, Sentinel-2 cloudless
  (EOX), and Lantmäteriet (needs a key, hidden).
- **Terrain** comes from AWS (`s3.amazonaws.com/elevation-tiles-prod/terrarium`; since 2026-12-21 by area,
  `docs/PLAN-terrain.md`), one download per tile in the app since 2026-12-13 (`onlineDem`).
- **How fast they answer** (2026-12-13, from Norway): Kartverket over HTTP/2, ~0.26 s to the first byte, and it lets
  tiles be cached for 4 days. OpenTopoMap over HTTP/2, ~0.56 s. AWS terrain over HTTP/1.1 only (6 connections per
  browser), in Virginia, 0.5–1 s, ~136 kB a tile, with no cache header. A tilted view at zoom 14 asks for ~200 map
  tiles and ~180 terrain tiles; on a quiet machine everything is in after about 6 s.
- **The conditions stack** (`infra/`) already runs a bucket (SeaweedFS) and an API, laid out as they would run in the
  cloud with a CDN in front.

## Proposal

1. **A `tiles` service in `infra/docker-compose.yml`: a caching proxy, standing in for a CDN.** nginx with
   `proxy_cache` on a disk volume. One path per source: `/tiles/kartverket/topo/{z}/{x}/{y}.png`,
   `/tiles/opentopomap/{z}/{x}/{y}.png`, `/tiles/swisstopo/<layer>/{z}/{x}/{y}.jpeg`,
   `/tiles/terrain/{z}/{x}/{y}.png` and so on. The first request for a tile goes to the provider; every later one,
   from anyone, comes from the cache. It answers with long cache headers, so the browser keeps tiles too.
2. **The app reads tiles through it when it is configured.** One setting, `VITE_TILES_URL` (the dev server proxies
   `/api/tiles` to it, as it does `/api/conditions`). Each provider in `basemaps.ts` gets a `cache` name; the app
   builds `${VITE_TILES_URL}/<name>/{z}/{x}/{y}` from it. Without the setting, or for a source with no `cache` name,
   it fetches from the provider as today.
3. **How long tiles are kept: a year, maps and terrain alike.** Maps change little. When a provider's map changes a
   lot, a version in that source's path (`/tiles/opentopomap/v2/…`) makes every cache fetch it anew.
4. **Polite to the providers:** one cache for everyone means far fewer requests to them. Requests carry a
   `User-Agent` naming Whitelark and the project's page (no personal address), and a cap on requests at once per
   provider, so a burst of users doesn't become a burst at their servers. Errors are not cached for long (a minute),
   so a provider's hiccup doesn't stick.
5. **In the cloud: the CDN is the cache, with no bucket of ours.** A CDN (Cloudflare or CloudFront) with these same
   paths and the providers as its origins, through a small rewrite (the paths above to each provider's URL, the
   `User-Agent`). A tile the CDN has forgotten is fetched from the provider again. A CDN can also keep its cache
   for good, which is the "bucket on the CDN": Cloudflare's Cache Reserve stores cached files in R2 until they
   expire, and CloudFront's Origin Shield puts one shared cache in front of the origins. Either cuts the
   requests to the providers further, with nothing for us to run.
   Locally the proxy runs without TLS, so the browser talks to it over HTTP/1.1. Near-zero latency makes that cheap
   here, but the local numbers will be better than a phone's.
6. **Measured:** the same cold start as before (a new place, tilted, zoom 14), three ways: straight to the providers,
   through a cold cache, through a warm cache. Also the request count reaching each provider.

## Decisions

Confirmed 2026-12-13: tiles kept for a year (maps too); the CDN is the cache, no bucket of ours; a source whose
licence doesn't allow caching isn't cached. The licences, read 2026-12-13 (`kartverket.no/api-og-data/vilkar-for-bruk`,
`opentopomap.org/about`, `geo.admin.ch/en/general-terms-of-use-fsdi`, `registry.opendata.aws/terrain-tiles`,
`github.com/tilezen/joerd/blob/master/docs/attribution.md`, `cloudless.eox.at/documentation/license`,
`lantmateriet.se/sv/geodata`). This is our reading, not legal advice:

- **A. Which sources go through the cache:**
  - **OpenTopoMap: yes.** CC BY-SA. Its servers may be used by apps as long as they aren't loaded heavily (no mass
    downloads); a cache that fetches each tile once fits that. They ask to be told about the use: write to them
    before launch.
  - **swisstopo: yes.** Free for any use with "© Data: swisstopo", within fair use (about 20 000 users a day for a web
    app; above that, write to info@geo.admin.ch first). Caching isn't mentioned; each layer's own limits are on
    geocat.ch, to read for the five layers we use.
  - **AWS terrain: yes**, with every source's credit shown for the regions we serve. In Norway the data is
    Kartverket's ("Norway terrain data © Kartverket", CC BY 4.0), which the app doesn't credit today: fix in step 2.
  - **Kartverket: not yet.** Its cache tiles at zoom 12–20 hold Geovekst data that Kartverket doesn't own alone, and
    copying it needs permission from the rights holders. Ask Kartverket (post@kartverket.no) whether a shared cache for
    an open-source app is allowed. Until they answer, Kartverket stays direct (it is quick and over HTTP/2 already).
  - **Sentinel-2 cloudless (EOX): not without asking.** CC BY-NC-SA, and its terms bar letting others re-use the
    imagery or sub-licensing it without EOX's permission; whether sponsoring counts as non-commercial is also unclear.
    Stays direct.
  - **Esri imagery: no.** Development only, stays direct.
  - **Lantmäteriet: later** (F), after checking the exact product's terms on Geotorget.
  - **The radar (RainViewer): no.** It changes every few minutes and has its own CDN.
- **B. No bucket:** the CDN's own cache (above); nginx `proxy_cache` stands in for it locally.
- **C. When the cache is down:** the app fetches that tile from the provider, so the map never goes blank.
- **D. Offline packs:** the pack builder may use the cache too, a later step.
- **E. Before anyone outside the project uses it:** write to OpenTopoMap and, if needed, swisstopo; Kartverket's answer
  for A; the credits for terrain.
- **F. Lantmäteriet:** the cache could add its key on the server, so the app needs none. Later.

## Steps

1. The `tiles` service (nginx config in `infra/tiles/`), with OpenTopoMap, swisstopo and terrain;
   `infra/README.md`. Check by hand: a tile twice, the second from the cache (`X-Cache-Status: HIT`).
2. The app: `cache` names in `basemaps.ts`, `VITE_TILES_URL` and the dev server proxy, terrain through it, the
   fallback (C). Check in the browser: every tile through the cache, the map the same.
3. Measure (proposal point 6), README and release notes.
4. Later: packs through the cache (D), Lantmäteriet (F), the cloud CDN (proposal point 5).

## Status

- 2026-12-13: plan written. Confirmed: a year for every tile, the CDN as the cache (no bucket), no caching where a
  licence doesn't allow it. Licences read: OpenTopoMap, swisstopo and the AWS terrain go through the cache; Kartverket
  waits for its permission; EOX and Esri stay direct.
- 2026-12-13: steps 1–3 done, with two changes from the proposal. (1) The list of sources is not written into nginx:
  it comes from `@whitelark/core` (`cachedTileSources()`: every `TileSource` with a `cache` name), served by a small origin,
  `services/tiles`, behind nginx. Adding a provider is a `cache` name on its tiles. (2) The app uses the cache by
  default (`${DATA_BASE}/api/tiles`, as for the conditions API); `VITE_TILES_URL=` empty turns it off. Checked: a tile
  twice (MISS, then HIT in 5 ms), the app's map through it (terrain, OpenTopoMap, swisstopo in Switzerland), and with
  the cache stopped the map still loads from the providers. Measured: 4.3 s straight from the providers, 5.1 s through
  the empty cache, 2.0 s through the filled one (1.5 s of it the map's flight). Jumping there instead: everything
  drawn after 484 ms (tiles in after 278 ms; the cache answers in ~5 ms, the rest is the browser's line of 6 HTTP/1.1
  connections to the dev server, then drawing). The terrain's credit now names
  Kartverket, Copernicus and USGS. Not yet: a real CDN (HTTP/2 near the user), packs through the cache (D),
  Lantmäteriet (F), the letters to OpenTopoMap and Kartverket (E).
- 2026-12-13: over Switzerland the swisstopo map came slowly in Topo (Auto) while the cache was empty: through the dev
  server every cached tile shared the browser's 6 HTTP/1.1 connections, and terrain tiles fetched from AWS held them
  for a second each. Fixed in three ways: a national map (Kartverket) is no longer asked for outside its coverage; the
  origin sends up to 64 requests at once to AWS's S3 (8 to map servers); and the cache also listens over HTTPS with
  HTTP/2 on port 5204, as a CDN would (`infra/tiles/make-cert.sh`, a certificate for localhost that this Mac trusts;
  `VITE_TILES_URL` in `apps/app/.env.local`). Without the certificate nothing changes.
- 2026-12-14: HTTP/2 checked in the browser (every tile `h2`). A new Swiss view, tilted at zoom 14: 2.5 s instead of
  5.3–5.8 s over HTTP/1.1.
- 2026-12-14: the iOS simulator too: the certificate added to the simulator (`xcrun simctl keychain … add-root-cert`),
  and the setting moved to `apps/app/.env.local` so the native build has it. Checked on the iPhone 18 Pro simulator:
  every tile it asked for came over HTTP/2.
- 2026-12-19: removed (`docs/PLAN-local-stack.md`). Locally it added nothing (the dev server's own latency is near
  zero), and on whitelark.app the app already went straight to the providers. Its origin, nginx, the HTTPS
  certificate script and every source's `cache` name are gone. The measurements above stay as history.
