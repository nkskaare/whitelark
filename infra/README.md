# The conditions stack

Weather tiles and avalanche data for the app, laid out the way it would run in the cloud. One command runs it all
locally:

```bash
docker compose -f infra/docker-compose.yml --profile sync up -d --build
```

| Service | What it does | In the cloud |
|---|---|---|
| `open-meteo` | Weather API over the models' open data ([open-meteo/](open-meteo/README.md)) | a container with a disk |
| `open-meteo-sync` | Keeps the Nordic box's data (Norway and Sweden) on that disk, checked every 10 min (profile `sync`) | the same machine |
| `open-meteo-sync-alps` | The same for the Alps: ICON-CH, ICON, ECMWF, GFS (profile `sync`) | the same machine |
| `open-meteo-sync-history` | Keeps 15 days of MET Nordic on that disk for the daily history, hourly (profile `sync`) | the same machine |
| `storage` | An S3 bucket: tiles, core files, manifest, kept places (SeaweedFS here) | S3, R2 or GCS, a CDN in front |
| `conditions-builder` | After each model run: all tiles for Norway; every hour: the core file (one copy) | a long-running or scheduled job |
| `conditions-api` | Manifest, tiles, core file, kept places; makes tiles the builder didn't (any number of copies) | a container service |
| `tiles-origin` | Map and terrain tiles from their providers, by cache name (`services/tiles`) | a container service, or the CDN's own rewrite |
| `tiles` | Keeps every tile the origin gives it for a year (nginx, `tiles/nginx.conf`), on port 5202 | the CDN |

The app's dev server proxies `/api/conditions` to the API on http://localhost:5201.

## The tile cache

`docs/PLAN-tile-cache.md`. The same few maps go to everyone, so one cache in front of them saves the providers' servers
and our users' time. The app asks `/api/tiles/<name>/{z}/{x}/{y}` (the dev server proxies it to port 5202); nginx
answers from its disk, or asks the origin, which fetches the provider's tile once (8 at a time per provider, a
`User-Agent` naming Whitelark) and gives it a year's `Cache-Control`. Requests for the same missing tile wait for one
fetch. `X-Cache-Status` says HIT or MISS. A tile the provider has none of is a 404, kept a day; a provider's error, a
minute. Without the cache (stopped, or `VITE_TILES_URL=` empty) the app fetches from the providers itself.

Which sources go through it is in `@whitelark/core`: a source whose tiles have a `cache` name (`basemaps.ts`, and the
terrain in `tileSources.ts`). To add one: give it a `cache` name, after checking that its licence allows a shared
cache. A source whose URL has `{key}` is served only when `TILE_KEY_<NAME>` is set in `infra/.env`. Today:
OpenTopoMap, swisstopo (five layers) and the AWS terrain. Kartverket waits for its permission; Esri and EOX stay
direct.

Measured (2026-12-13, a MacBook, a tilted view at zoom 14, a place not loaded before): straight from the providers
4.3 s until every terrain, relief, slope and map tile is in; through the empty cache 5.1 s (every tile still comes from
AWS, by one more hop); through the filled cache 2.0 s, of which 1.5 s is the map's own flight there. Jumping there
instead (no flight), filled cache, browser cache bypassed: all 98 tiles in after 278 ms, everything drawn after 484 ms.
The cache answers a tile in ~5 ms; most of a tile's ~95 ms is waiting in the browser's line of 6 HTTP/1.1 connections to
the dev server (Vite's proxy), and the last ~200 ms is drawing the slope colours. A CDN over HTTP/2 removes the line.

**Over HTTPS with HTTP/2, as a CDN would be.** Over plain HTTP a browser opens at most 6 connections to one server
and sends one request at a time on each; a tile the cache must first fetch from AWS holds its connection for a second,
and every other tile waits behind it. Browsers speak HTTP/2, which sends every request at once over one connection,
only over HTTPS. So the cache also listens on port 5204 with HTTPS and HTTP/2, once this machine has a certificate:

```bash
infra/tiles/make-cert.sh     # a certificate for localhost only, in infra/tiles/certs/ (git-ignored)
security add-trusted-cert -r trustRoot -p ssl -k ~/Library/Keychains/login.keychain-db infra/tiles/certs/localhost.crt
docker compose -f infra/docker-compose.yml up -d tiles
echo 'VITE_TILES_URL=https://localhost:5204/tiles' > apps/app/.env.local   # the web app and the native build
```

The second line asks for your password: it tells this Mac to trust the certificate (for localhost only; it can't sign
anything else). `security delete-certificate -c "Whitelark local tile cache" ~/Library/Keychains/login.keychain-db` takes
it away. Without these steps the cache works as before, over HTTP through the dev server.

**The iOS simulator** reaches the Mac's localhost, so the native build uses the same address. Each simulator has its
own list of trusted certificates; add it once per simulator (it must be booted), then build and run as usual:

```bash
xcrun simctl keychain booted add-root-cert infra/tiles/certs/localhost.crt
```

A real phone can't reach the Mac's localhost: its tiles fall back to the providers (or set `VITE_TILES_URL=` empty in
`apps/app/.env.native.local` for a phone build).

Measured (2026-12-14, a tilted view at zoom 14 in Switzerland that the cache didn't have yet): over HTTP/1.1 through
the dev server 5.3–5.8 s until the terrain, slope and swisstopo map were in; over HTTP/2 2.5 s (terrain 1.8 s). What's
left is the cache fetching each tile from its provider the first time, 8 at a time per map server.

## The web app on Cloudflare

`docs/PLAN-hosting-cloudflare.md`. One Cloudflare Worker, `whitelark`, serves the web app as static files
(`services/edge/wrangler.jsonc`). You deploy it from your own machine with Wrangler, Cloudflare's command-line tool.
The same Worker (`src/worker.ts`) answers `/api/conditions/…` from an R2 bucket: the manifest, weather and daily tiles,
and the avalanche forecasts and observations. The point card's forecast, stations, the wind model and cached map tiles
need a server of ours and aren't there yet. Static files are free on Workers' free plan.

Once, by hand, in a browser:

1. A Cloudflare account (free).
2. For your own domain: add it in the dashboard (Account home → Add a domain, Free plan), switch DNSSEC off at your
   registrar if it's on, then set the two name servers Cloudflare shows. Once it says Active, put the domain in
   `infra/.env` (not a secret): `WHITELARK_DOMAIN=whitelark.app`. Without it the app is at
   `https://whitelark.<your account>.workers.dev`.
3. Sign Wrangler in. It opens the browser; the sign-in is kept in your home folder, not in the repo:

```bash
pnpm deploy:login
```

Then, each time you want to put the app up:

```bash
pnpm deploy:web
```

It runs `pnpm ingest` (so the area bundle in the build is as fresh as the deploy), builds the app and uploads what
changed. Ingest asks Open-Meteo's public API unless `OPEN_METEO_URL` is set (in `infra/.env` or the environment, e.g.
`http://localhost:8080/v1/forecast` while this stack runs); the public API's hourly limit runs out after a few runs. A
bundle with no weather model is not deployed (the app would wait on its loading screen). With `WHITELARK_DOMAIN` set, Cloudflare adds the domain's DNS record and certificate the first time.
`SKIP_INGEST=1 pnpm deploy:web` keeps the last bundle; `pnpm deploy:web --dry-run` builds and checks without uploading.

The hosted build reads `apps/app/.env.production`, which wins over a machine's `.env.local`, so a local tile cache
address never ends up in it. Cache headers for the app's hashed files are in `apps/app/public/_headers`.

### Live weather: the bucket

Once, by hand: in Cloudflare's dashboard, switch on R2 (Storage → R2; it asks for a payment method, also for the free
10 GB), then make the bucket, before the first `pnpm deploy:web` with the Worker:

```bash
pnpm --filter @whitelark/edge exec wrangler r2 bucket create whitelark --location weur
```

In R2 → Manage API tokens, make a token with **Object Read & Write** on this bucket only, and put it in `infra/.env`:

```
R2_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=…
R2_SECRET_ACCESS_KEY=…
```

Then run the stack with the builder writing to R2 instead of the local bucket (`docker-compose.r2.yml`):

```bash
docker compose -f infra/docker-compose.yml -f infra/docker-compose.r2.yml --profile sync up -d --build
```

It builds and uploads while it runs: MET Nordic about 670 MB an hour, the others 15–30 MB a run. For a small first
try, `BUILD_MODELS=ecmwf` in front of the command (about 15 MB). When the machine sleeps, whitelark.app keeps showing
the last runs built. Without the second file, the builder is back on the local bucket.

## How data flows

1. `open-meteo-sync` and `open-meteo-sync-alps` copy the Nordic box (Norway and Sweden) and the Alps from
   Open-Meteo's open data on AWS to the `open-meteo` disk: MET Nordic, ICON-CH, ECMWF, ICON (its 2, 7 and 13 km
   parts) and GFS. Elsewhere `open-meteo` reads from AWS when asked and caches it.
2. The builder checks each model's latest run every 5 minutes. For a new run (15 minutes after it appears, so the
   sync has it) it makes the model's finest tiles over the regions that use it (1 km for MET Nordic and ICON-CH, 9 km
   for the others), fits every coarser level from them, writes everything to the bucket under the run's own path,
   points `manifest.json` at the run, and deletes runs older than the last three. Each model builds on its own; their
   requests to Open-Meteo share one limit.
3. Devices read `manifest.json` (kept for a minute), then tiles at `tiles/<model>/<run>/<group>/<level>/<x>/<y>.json`
   (gzipped JSON)
   and the core file at `core/<time>/core.json.gz`. These never change, so the CDN and the device keep them for good.
   Those are the API's addresses, not the bucket's: in the bucket each model run's group is one PMTiles archive,
   `tiles/<model>/<run>/<format>/<group>.pmtiles`, read by byte range, with tiles made on request as single files
   beside it (`TILE_STORAGE`, `services/conditions/src/shared/tileStorage.ts`; `docs/PLAN-hosting.md`).
4. Once a day (MET Nordic daily from 06:00 Oslo time, seNorge from 12:00) the builder makes the daily tiles: 14 days
   back and 2 ahead, all levels, at `daily/<product>/<day>/<level>/<x>/<y>.json`, and keeps the last three days' builds.
   A build with failed tiles is tried again an hour later. Each model and product in the manifest carries its tiles'
   `format` (`TILE_FORMAT`); a run or day built in another format is built again.
5. The point card and routes ask the API for `/cells?bbox=…`: every model and daily product at the finest cells
   around a box, cut from the tiles (a point: ~40 KB, under 0.1 s).
6. The API answers the same paths from the bucket. A tile not in the bucket (outside the build box, or a kept place
   not built yet) is made on the spot and written there for everyone after.

Nothing in the API or the builder lives only in its own memory or disk: every copy reads and writes the bucket. The
call ledger for Open-Meteo's public API is per process; against our own Open-Meteo it isn't needed.

## Sync notes

- **A data set is in exactly one sync**, with one box around every region that uses it. Two syncs writing the same
  files over different boxes each see the other's files as up to date and skip their own box; the server then reads
  empty values from disk for the missing part (found 2026-12-10: ECMWF and GFS empty in Switzerland).
- **ICON's native data sets need a grid file** (`static/grid.bin`) that the server makes the first time it reads that
  data set, and the sync looks for it only when it starts. On a fresh disk: ask the server once for `icon_seamless`
  over each region, then restart `open-meteo-sync-icon`.
- To widen a box, delete that data set's folder on the disk (stop the server first, or restart it after) and let its
  sync fetch it again: the sync doesn't notice a file covers only part of the new box.

## Measured (2026-12-11, a MacBook, Docker with 12 cores)

| | |
|---|---|
| First sync, all four data set groups at once | a few minutes each; ICON-D2 0.7 GB in 61 s, ICON-EU 2.1 GB in 79 s |
| On disk | about 4 GB of data sets, plus Open-Meteo's own cache (8 GB) |
| Full build from an empty bucket, all models at once (fitting on the main thread, 16 requests) | MET Nordic 1 km over Norway and Sweden 14 min 44 s (fetch 8 min, fit 7 min); ICON-CH 1 km 2 min 42 s; ICON 2 min 40 s; ECMWF, GFS 1 min 47 s |
| The same with fitting on 4 threads and 32 requests | ICON-CH 1 min 24 s; ICON 2 min 11 s; ECMWF 53 s; GFS 51 s; MET Nordic not yet timed cleanly |
| Bucket after that build | 634 MB |
| Our Open-Meteo, 100 points, 168 h, 10 surface variables | about 48 requests a second at 16 at once (about 6 cores busy) |

## Earlier (2026-12-09, a MacBook, home connection)

| | |
|---|---|
| First sync of Norway's box, 6 data sets, ~60 variables | ~4 min, 1.2 GB on disk |
| Building a MET Nordic run (all of Norway, 3 levels, 5 groups) | 80 s |
| ECMWF / ICON run | 151 s / 401 s (ICON's blend reads data sets not synced) |
| All of Norway in the bucket: 4 models, 3 levels, 5 groups | 28 MB, ~3 800 files (6–8 MB per model) |
| A tile through the API, from the bucket | ~8 ms |
| MET Nordic daily, all of Norway (49 land tiles, 7 018 points, 3 levels) | ~5 min, once a day |
| Disk with 15 days of MET Nordic history | 2.3 GB in all |

## Settings

The conditions service reads everything from the environment (`services/conditions/src/shared/config.ts`): `ROLE`
(`api`, `builder`, `all`), `OPEN_METEO_URL`, `STORE` (`s3`, `disk`), `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY`, `TILE_STORAGE` (`pmtiles`, the default: one archive per run and group; `files`: one object per tile), `PUBLIC_BASE` (a URL that answers the API's own paths, such as a CDN in front of it, put in the manifest for devices; not the bucket itself), `BUILD_REGIONS` (the regions
built ahead, default all in the source registry `packages/core/src/sources.ts`: today `no`), `BUILD_MODELS` (limits
the regions' models), `BUILD_BBOX` (replaces the regions' boxes, to try one place),
`BUILD_EVERY_MIN`, `BUILD_LAG_MIN`, `KEEP_RUNS`, `BUILD_CONCURRENCY` (tiles at once, 16), `SOURCE_REQUESTS` (requests to Open-Meteo at once, all models together, 32), `SOURCE_WORKERS` (threads reading Open-Meteo's answers, 4), `FIT_WORKERS` (threads fitting coarser tiles, 4), `TILE_MEMORY_MB` (tile files kept in memory for the fitting, 1024), `BUILD_DAILY` (met-nordic-daily,senorge), `DAILY_PAST_DAYS`, `DAILY_FORECAST_DAYS`, `KEEP_DAYS`.

Weather stations, each network on when its key is set:
- `FROST_CLIENT_ID`: MET Norway, register with an e-mail at https://frost.met.no/auth/requestCredentials.html.
- `NVE_API_KEY`: NVE's snow stations, a key from https://hydapi.nve.no/Users (an e-mail; the key is shown once).
- `VEGVESEN_USER`, `VEGVESEN_PASSWORD`: Statens vegvesen's road weather, from "Request access to DATEX"
  (https://www.vegvesen.no/en/fag/technology/open-data/a-selection-of-open-data/what-is-datex/get-access/; asks for
  an organisation and a fixed IP address or DNS name; free).
- `STATIONS_EVERY_MIN` (20), `STATIONS_KEEP_DAYS` (14).
Put them in `infra/.env` (ignored by git); Compose passes them on. With none set the builder logs "Stations: off".

Without Docker, for development: `OPEN_METEO_URL=http://localhost:8080/v1/forecast pnpm conditions` runs the API and
the builder in one process with a folder as the store (`services/conditions/.cache/store`).

The bucket's keys in `seaweedfs/s3.json` are for local use only; anyone may read (as through a CDN), only the service
may write.

## Notes

- MinIO no longer publishes container images, so the local bucket is SeaweedFS (Apache 2.0, S3 interface). The
  service only uses plain S3 calls, so any S3-compatible store works.
- `packageManager` in the root `package.json` pins pnpm, so the image installs the way the host does.

## The box: builds when the Mac is off

`docs/PLAN-hosting-box.md`. A small always-on server (Oracle Cloud's free Ampere machine: Ubuntu 24.04, 2 cores,
12 GB) runs our Open-Meteo, its syncs and the builder, writing to R2 as the Mac does with `docker-compose.r2.yml`.
`docker-compose.box.yml` sizes it for that machine and leaves out the API and the map tile cache for now. It opens no
ports.

Once, on the box (after logging in with SSH as `ubuntu`):

```bash
curl -fsSL https://raw.githubusercontent.com/nkskaare/whitelark/main/infra/box/setup.sh | bash
```

Then from the Mac, with the box's address in `infra/.env` (`WHITELARK_BOX=ubuntu@<address>`). **Stop the Mac's
builder first**: only one builder may write to the bucket.

```bash
docker compose -f infra/docker-compose.yml -f infra/docker-compose.r2.yml stop conditions-builder
```

```bash
infra/box/deploy.sh --env
```

`--env` sends `infra/.env` (the keys) over SSH, once or when it changes; without it, `deploy.sh` pulls `main` on the
box and rebuilds what changed (push first). `infra/box/deploy.sh logs` follows the builder, `infra/box/deploy.sh ps`
shows what runs. On the first start the syncs fill the disk (about 15 GB, a while), so the first builds are slow.
