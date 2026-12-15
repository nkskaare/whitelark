# Plan: hosting Whitelark

From the user (2026-12-14): put Whitelark on real servers, on the App Store, for a handful of users at first (the
user and their ski buddies). Costs should follow use; no Kubernetes and no time spent looking after servers. The
wishes before this session are in `docs/HANDOVER-hosting.md` and "Hosting (later)" in `docs/ROADMAP.md`.

## What exists

- **Everything runs on one Mac** (`infra/README.md`): our Open-Meteo with four syncs, the conditions builder and
  API, a bucket (SeaweedFS), the map tile cache (nginx before `services/tiles`), the wind service, and the app's dev
  server, which proxies `/api/conditions`, `/api/tiles` and `/api/wind` to them.
- **The app already asks one origin.** Every server address is `DATA_BASE` + `/api/...` (`apps/app/src/data/base.ts`,
  `map/tileFetch.ts`, `windModel.ts`). The web build leaves `DATA_BASE` empty; the iOS build sets `VITE_DATA_BASE`
  (`apps/app/.env.native`, today `http://localhost:5199`).
- **What a build writes, measured 2026-12-14 in the local bucket:**

  | Per run | Files | Size | How often |
  |---|---|---|---|
  | MET Nordic, 1 km, Norway and Sweden | 33 315 | 686 MB | every hour |
  | ICON-CH | 1 405 | 27 MB | every 3 h |
  | ICON, ECMWF, GFS | 745 each | 14–20 MB | every 6 h |
  | Daily products (two products, three kept builds) | 756 | 12 MB | once a day |

  The whole bucket (three runs of each model kept): 112 000 files, 2.3 GB. As single files on R2, MET Nordic alone is
  about 24 million writes a month, about $100 at R2's write price.
- **CPU:** a full MET Nordic build took ~15 min on the MacBook (12 cores for Docker), so the builder is busy about a
  quarter of every hour. Our Open-Meteo uses up to ~10 cores per instance.

## What doesn't fit where (checked 2026-12-14)

- **Open-Meteo as a pay-per-use container:** it wants a disk that outlives the container (synced data, `cache.bin`;
  two instances can't share one cache file), up to ~10 cores, and minutes of reading from AWS after a cold start.
  Cloudflare Containers allow 1–4 vCPU, 12 GiB memory and 20 GB of disk per container; Cloud Run 8 vCPU. So it runs on
  a machine of its own.
- **The build's cost doesn't follow users.** It is the same for one user or a thousand: it follows regions × models ×
  resolution × how often. What follows users is serving: the CDN, the bucket's reads, `/cells`, the wind solver.

## Proposal

**Two halves.** A rented box makes the data; Cloudflare serves it. The box serves no user directly: if it stops, the
app goes on with the last data built (tiles, core file, manifest in R2 and Cloudflare's cache); only what is made per
request (`/cells`, stations, a tile not built ahead, the wind model, a map tile not cached yet) waits for it.

```
   phone / browser
        │  https://whitelark.app  (HTTP/2 and 3, one connection)
        ▼
  Cloudflare ─────────────────────────────────────────────────────────────────┐
   Pages: the web app (static)                                                │
   Worker on /api/*:                                                          │
     /api/conditions/manifest, /tiles/…  → R2 (PMTiles archives, read by range)│
     /api/conditions/daily/…, /core/…    → R2 (single files)                   │
     everything else                     → the box, through a Tunnel          │
   CDN cache in front of all of it                                            │
   R2 bucket  ◄────────────── the builder writes here (S3 API)                │
  ────────────────────────────────────────────────────────────────────────────┘
        │  Cloudflare Tunnel (outbound from the box; no open ports)
        ▼
  The box (Hetzner, Helsinki): Docker Compose as in infra/ today
   open-meteo + 4 syncs · conditions-builder · conditions-api · tiles-origin + nginx · wind · ingest (scheduled)
```

### The box

- **Hetzner in Helsinki (HEL1)**, the closest of their sites to Norway. Unmetered or 20 TB traffic, so the syncs'
  downloads from AWS cost nothing (Open-Meteo's open data has no egress charge either).
- **Size:** 8–16 cores, 32–64 GB memory, ~200 GB NVMe. Hetzner raised cloud prices in June 2026 (dedicated-vCPU CCX
  by roughly 2×) and cut Helsinki's by 15 % in November 2026, so pick from the live price list: a dedicated server
  (AX line, monthly) gives the most cores per euro; a cloud server (CCX dedicated or CPX shared vCPU) is hourly and
  can be resized. A shared-vCPU box is worth trying: the work is a batch job that can run a little slower.
- **The Compose stack as it is**, plus the wind service, a scheduled `pnpm ingest`, and `cloudflared` for the Tunnel.
  The bucket moves to R2; SeaweedFS stays for local development only.
- **Looking after it, as little as possible:** Ubuntu LTS with unattended security upgrades, Docker's restart
  policies (already set), a `deploy.sh` that pulls and runs `docker compose up -d --build`, secrets in `infra/.env`
  on the box only. No inbound ports at all: the Tunnel dials out, and SSH goes through Cloudflare or Hetzner's
  firewall to one address. The box is rebuildable from the repo and `.env`: a fresh disk re-syncs in minutes, and
  everything that matters lives in R2.
- **The fixed IP** is also what Statens vegvesen's DATEX access asks for.

### Cloudflare

- **Domain `whitelark.app`** on Cloudflare DNS. `.app` is HTTPS only (HSTS preloaded); Cloudflare's certificates
  cover it.
- **Pages** for the web app: `pnpm build` output, deployed from the repo.
- **One Worker on `whitelark.app/api/*`**, the same paths the dev server proxies today, so the web app needs no
  setting and the iOS app only `VITE_DATA_BASE=https://whitelark.app`:
  - weather tiles (`/api/conditions/tiles/…`, `/tile/…`) from the run's PMTiles archive in R2, falling back to a
    single file (tiles made on request), then to the box's API (which makes it);
  - the manifest, daily tiles and core files straight from R2;
  - all else (`/cells`, `/stations`, `/places`, `/api/wind`, `/api/tiles`) passed to the box through the Tunnel.
- **Cache headers stay as the services send them today**: immutable for tiles by run, a minute for the manifest and
  the latest run.
- **R2** with the free tier (10 GB, 1 M writes, 10 M reads a month); Cloudflare's cache answers most reads before
  they reach R2. Workers Paid ($5/month) for the Worker's requests.

### Weather tiles in PMTiles

One archive per model, run and group (`tiles/<model>/<run>/<group>.pmtiles`): 5 writes for a MET Nordic run instead
of 33 000, so the whole month fits inside R2's free million writes. The app's URLs and its offline cache stay per
tile; only the bucket stores them packed. PMTiles (v3) is an open format for exactly this, single files of z/x/y tiles
read by byte range from a bucket, and Protomaps publishes a Worker that serves it from R2.

- **Our lattice in PMTiles' terms:** z = 11 − level, x and y as they are, once the lattice starts at the globe's
  south-west corner (decision J). Our levels keep counting from the finest (0): the finest is what we fetch, the
  others are fitted from it; the mapping lives in the PMTiles adapter. Level 0 tiles are 0.16° × 0.3°, so the globe
  is 1 200 × 1 125 of them, inside zoom 11's 2 048 × 2 048. The zooms don't mean Web Mercator here; PMTiles doesn't
  care.
- **Tile type 0 ("unknown"), tile compression gzip:** the tiles stay the gzipped JSON they are now (`TILE_FORMAT`).
  The metadata JSON holds the model, run, group, format and the level mapping.
- **The builder** writes each group's archive at the end of the run (it already holds the run's tiles in memory to
  fit the coarser levels), then points the manifest at the run. A failed run is built again whole.
- **Tiles made on request** (outside the built box, wind aloft, UV, a kept place) stay single files at today's paths.
- **Reading:** the Worker and the API both read archives, with the `pmtiles` package (JavaScript, any byte-range
  source). Locally the API reads them from SeaweedFS or a folder, so the stack still runs without Cloudflare.
- **Writing:** our own writer in `packages/core/src/pmtiles.ts` (header, directories, leaf directories; tile ids from
  the `pmtiles` package), checked against its reader. The official package only reads; Protomaps' writers are Go and
  Python.

### The rest

- **The map tile cache:** `tiles-origin` + nginx stay on the box as the origin, Cloudflare caches in front for a year
  (as `docs/PLAN-tile-cache.md` planned), nginx's disk is the shield behind it. Which sources go through it is
  unchanged (Kartverket waits for its permission).
- **The wind service** on the box. Later, if it's used much, a Cloudflare Container (4 vCPU fits one solve).
- **The area bundle (`pnpm ingest`)**: a scheduled job on the box writing to R2 at `data/<area>/`, served by the
  Worker at the paths the app reads today.
- **iOS:** `.env.native` gets `VITE_DATA_BASE=https://whitelark.app`; the Worker answers CORS for Capacitor's origin
  (`capacitor://localhost`).

### What it costs (estimate, to check against live prices)

| | Per month |
|---|---|
| The box | €0–7.20 (Oracle's free tier, or Contabo Cloud VPS 4: 4 vCPU, 8 GB; netcup VPS 1000 at €14.50 for steadier cores; `PLAN-hosting-box.md`) |
| Cloudflare Workers | $0 on Workers Free (100 000 requests a day, 10 ms CPU per request) if a tile read fits in 10 ms; else Paid, $5 |
| R2 | ~$0 within the free tier (a few GB, under 1 M writes) |
| Pages, DNS, Tunnel, CDN | $0 |
| `whitelark.app` | ~$15 a year |

Fixed at about €1–9 a month (updated 2026-12-15), almost all of it the box. More users add Worker requests and R2 reads, both cheap and
mostly answered by the cache.

## Decisions

Confirmed by the user 2026-12-14:

- **A. Weather every hour,** all models as built today (MET Nordic over all of Norway and Sweden).
- **B. One rented box with the Compose stack** for Open-Meteo, the syncs and the builder. No Kubernetes.
- **C. Cloudflare for the CDN,** R2 as the bucket.
- **D. PMTiles** for the weather tiles in the bucket: fewer, larger files, the app's tile URLs unchanged.

To confirm:

- **E. Hetzner Helsinki** for the box (left open 2026-12-14: the Mac stands in until phase 3); the model picked from the live price list when ordering (dedicated AX vs cloud).
- **F. The box serves no user directly:** everything goes through the Worker and the Tunnel, no open ports.
- **G. The API, tile origin, wind service and ingest on the box,** not as pay-per-use containers, until use says
  otherwise. They cost nothing extra there.
- **H. Daily tiles packed too** (changed 2026-12-14): with the tiles behind one storage interface, a day's tiles go
  in one archive per product at no extra cost (one write a day instead of ~250).
- **I. One origin:** the Worker on `whitelark.app/api/*` (not a separate `api.` host), so the app keeps one HTTP/2
  connection and the web build needs no setting.
- **J. The lattice starts at 90 °S, 180 °W** (`LATTICE` in `packages/core/src/tiles.ts`, today 57.6 °N, 4.2 °E, from
  when it was Norway only). Then x and y are never negative, anywhere. Level 0's cells stay exactly where they are
  (the old origin is a whole number of level 0 cells from the new one: 14 760 × 0.01° and 9 824 × 0.01875°), so the
  finest data comes from the same points; the coarser cells and every tile's edges move, so all tiles are built
  again once, under a new `TILE_FORMAT`. Nothing is kept long (three runs, three days), so it costs one rebuild.
  Done before PMTiles. The origin is used only in `tiles.ts`.

## Steps

Three phases (asked 2026-12-14). Each ends with something that works on its own.

**Phase 1: PMTiles.** Locally, against SeaweedFS; nothing in the cloud yet.
1. **A global lattice origin** (decision J), a new `TILE_FORMAT`, and a check that the app drops tiles of the old
   format from its offline cache.
2. **A PMTiles writer and reader** in `services/conditions`: header, Hilbert tile ids, directories and leaf
   directories, the level mapping (z = 11 − level). Tests: a round trip, the mapping, and a real MET Nordic run read
   back with the reference reader (`pmtiles` package) and checked with `pmtiles verify`.
3. **The builder writes one archive per model, run and group;** the API reads tiles from the archive, then from a
   single file (tiles made on request), then makes it. Measured: writes and bytes per run, time to read a tile.

**Phase 2: the whole Cloudflare stack, fed from this Mac.** The local builder and `pnpm ingest` write to R2. In
detail: `docs/PLAN-hosting-cloudflare.md`.
4. **Accounts and domain** (the user): a Cloudflare account; `whitelark.app` moved to Cloudflare DNS (today on
   GoDaddy's name servers, parked); Workers Paid; an R2 bucket and an access key for the builder.
5. **The builder and `pnpm ingest` write to R2** (`S3_ENDPOINT` and keys in `infra/.env`).
6. **The Worker** (`services/edge`, Wrangler) on `whitelark.app/api/*`: the manifest, archives, daily tiles, core
   files and the area bundle from R2; the rest (`/cells`, stations, places, tiles made on request, wind, map tiles)
   through a Tunnel to the Mac (`cloudflared` as a Compose service). CORS for Capacitor.
7. **Pages** for the web app on `whitelark.app`; the iOS build against `https://whitelark.app`.
   Then the app works from anywhere: what's built is always there, the rest while the Mac is awake.

**Phase 3: the box.** In detail: `docs/PLAN-hosting-box.md`.
8. **A box for the builds** (where: decision E, Oracle's free tier, Contabo as the fallback), with a production override (`docker-compose.prod.yml`: R2,
   wind, ingest, cloudflared), `infra/deploy.sh` and `infra/HOSTING.md`. The Tunnel moves from the Mac to it.
9. **Watching it:** a check that the manifest's newest run is less than ~2 h old (a free uptime monitor on
   `/api/conditions/status`), and Cloudflare's own analytics.

## Status

- 2026-12-14: plan written; A–D confirmed, E–J to confirm. Phases: PMTiles locally (1), the Cloudflare stack fed from
  the Mac (2), the box (3).
- 2026-12-14, phase 1 done:
  - The lattice starts at 90 °S, 180 °W (`LATTICE`), `TILE_FORMAT` `json-global`; the app's weather cache is
    `whitelark-conditions-v3` (v2 deleted on start). Norway at level 5 is now 4 × 4 tiles (3 × 3 before).
  - PMTiles v3 in `packages/core/src/pmtiles.ts`: tile ids, directories with leaf directories, header, an archive
    writer's head and a reader over any byte-range source; our lattice as zoom = 11 − level. Tested against
    Protomaps' reader (`pmtiles` package, a dev dependency of core).
  - Tile storage behind one interface (`services/conditions/src/shared/tileStorage.ts`, `TILE_STORAGE=pmtiles` or
    `files`): the builder writes each model run's group and each daily product's day as a set, committed whole; tiles
    made on request stay single files beside the archive. The store gained range reads and file uploads.
  - Measured 2026-12-14 on the MacBook against our Open-Meteo (the running stack's builder busy at the same time):
    MET Nordic over Norway and Sweden, one run: 33 760 tiles in **5 archives, 696 MB** (wind 241, cloud 236,
    temperature 101, freezing level 85, precipitation 33 MB), instead of 33 760 objects. Fetch 684 s, fitting 133 s,
    writing the archives 7 s. ECMWF: 815 tiles, 14 MB. MET Nordic daily: 118 tiles, one archive. A tile read from an
    archive through the API: ~2 ms. The app (ECMWF wind over Norway, the point card's `/cells` with the daily values)
    checked in the browser against this build.
  - 2026-12-15: reading moved to Protomaps' `pmtiles` package (now a dependency of core): `LatticeArchive` in
    `pmtiles.ts` wraps its `PMTiles` with a pass-through for tiles, so they stay gzipped for the client to unpack (its
    cache unpacks only directories). Our reader, header decoding and Hilbert ids are gone; the writer stays. Same
    bytes and ~2 ms reads from the 2026-12-14 archives.
  - Dev aid: `CONDITIONS_URL` points the dev server's `/api/conditions` at another copy of the service (launch entry
    `app-try`, port 5299 → 5211).
