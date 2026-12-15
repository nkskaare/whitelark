# Plan: hosting, phase 2: the whole Cloudflare stack, fed from this Mac

Part of `docs/PLAN-hosting.md` (read that first: why Cloudflare, what PMTiles is for). Written 2026-12-14, to pick up
after phase 1 (weather and daily tiles as PMTiles archives behind `shared/tileStorage.ts`) is merged.

**Goal:** the app works from anywhere at `https://whitelark.app`, web and iOS. Everything built ahead (manifest,
weather and daily tiles, core files, the area bundle) is served by Cloudflare from R2 and its cache, so it is there
even while the Mac sleeps. What is made per request goes through a Tunnel to the Mac's Compose stack, and works while
the Mac is awake. The Mac is the box until phase 3 (`docs/PLAN-hosting-box.md`).

## What exists after phase 1

- The builder writes one PMTiles archive per model run and group, one per daily product and day, and single files
  for tiles made on request (`services/conditions/src/shared/tileStorage.ts`). Keys:
  `tiles/<model>/<run>/<format>/<group>.pmtiles`, `daily/<product>/<day>/<format>.pmtiles`, single files under
  `tiles/<model>/<run>/<format>/<group>/<level>/<x>/<y>.json`.
- `packages/core/src/pmtiles.ts`, pure, so a Worker uses the same code: our writer, our lattice's zooms, and
  `LatticeArchive`, Protomaps' reader (`pmtiles` package) over any byte-range source (`PmSource`), giving tiles back
  still gzipped.
- The store is S3-compatible (`STORE=s3`, `S3_ENDPOINT`, keys), with range reads; R2 speaks the same API.
- The app asks one origin for everything: `DATA_BASE` + `/api/conditions/…`, `/api/tiles/…`, `/api/wind`, `/data/…`.

## Shape

```
  browser / iOS app ── https://whitelark.app ──► Cloudflare
     Pages: the web app (static, apps/app/dist)
     Worker "edge" on whitelark.app/api/* and whitelark.app/data/*
       /api/conditions/manifest.json                      R2 manifest.json                         60 s
       /api/conditions/tiles/<m>/<run>/<g>/<l>/<x>/<y>.json R2 archive, then R2 single file,     immutable
                                                          then the origin (it makes the tile)
       /api/conditions/tile/<m>/<g>/<l>/<x>/<y>           the same for the manifest's latest run   60 s
       /api/conditions/daily/<p>/<day>/<l>/<x>/<y>.json   R2 archive (empty tile when absent)     immutable
       /api/conditions/core[/…]                           R2                                       as today
       /data/<area>/…                                     R2 (the area bundle)                     as today
       everything else (/cells, /stations, /places, /status, /api/wind, /api/tiles)  → the origin
     Cache in front of all of it (the Worker puts what it reads from R2 in the cache API)
     R2 bucket "whitelark" ◄── the Mac's builder and pnpm ingest (S3 API, an access key)
                │
     Tunnel ────┘ origin.whitelark.app (Cloudflare Access: only the Worker's service token gets in)
                ▼
  the Mac: Docker Compose as today, plus cloudflared; SeaweedFS no longer used for this stack
```

## Steps

1. **Accounts and domain (the user; Claude can't create accounts or pay).**
   - A Cloudflare account; add `whitelark.app` on the Free plan; at GoDaddy, switch DNSSEC off if on, then set the
     two name servers Cloudflare gives. Wait for "Active" (usually within an hour).
   - Workers Paid ($5/month): Workers & Pages → Plans.
   - R2: create bucket `whitelark` (location hint: Western Europe), then an R2 API token with Object Read & Write on
     that bucket only. Its access key id and secret go into `infra/.env` on the Mac, never in git.
   - `pnpm dlx wrangler login` once on the Mac (a browser sign-in).
2. **Move the storage layout into core.** The key functions (`setKey` and the single-file key) move from
   `services/conditions/src/shared/tileStorage.ts` to `packages/core` next to `pmtiles.ts`, so the Worker and the
   service can't drift apart. One test: the same keys from both.
3. **The builder and the API on R2.** In `infra/.env`: `STORE=s3`, `S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com`,
   `S3_REGION=auto`, `S3_BUCKET=whitelark`, the token's keys. A `docker-compose.r2.yml` override that drops `storage`
   (SeaweedFS) from the conditions services. Check: `ensureBucket` with a bucket-scoped token (HeadBucket may be
   refused: then skip it when the endpoint is R2), `DeleteObjects` for pruning, `ListObjectsV2` with a delimiter.
   Measure a MET Nordic run's upload time from home (~140 MB per group archive, 5 per run, hourly; the upload must
   stay well under the hour).
4. **The area bundle to R2.** `services/ingest` writes through an output interface (a folder, as today, or the
   bucket, by environment), the same rule as the tile storage: nothing else in ingest builds paths. Keys
   `data/<area>/…`, with the cache headers the files have today.
5. **The Worker** (`services/edge`, TypeScript, Wrangler; `wrangler.toml` with the R2 binding `BUCKET`, the routes,
   `ORIGIN_URL`, and the Access service token as secrets).
   - Reads archives with core's `LatticeArchive` over a `PmSource` on `BUCKET.get(key, { range: { offset, length } })`
     (directories are unpacked by the `pmtiles` package with `DecompressionStream`). Archives are kept open per
     isolate (header and root directory read once per isolate); an object that isn't there throws, and the archive
     is opened anew later, as `PmTilesStorage` does.
   - Which format a run is in: `manifest.models[model].format` (the manifest is read from R2, kept a minute).
   - Tiles go out as stored: `Content-Type: application/json`, `Content-Encoding: gzip`, with the response's
     `encodeBody: 'manual'` so Workers doesn't pack them a second time. The client unpacks them (the idea: more
     data per byte sent). If that turns out not to pay, a reader that unpacks and lets Cloudflare pack the answer
     (gzip or Brotli, by the client) is a one-line change in `LatticeArchive`.
   - Every R2-served answer goes into `caches.default` with the services' own `Cache-Control`.
   - CORS for the iOS app (`capacitor://localhost`) and the web origin.
   - Tests with Miniflare (Wrangler's local runtime) against a folder of real archives from phase 1.
6. **The Tunnel.** A Tunnel in the Cloudflare dashboard (Zero Trust → Networks → Tunnels), its token in
   `infra/.env`; `cloudflared` as a Compose service routing `origin.whitelark.app` to the conditions API, the tile
   cache and the wind service by path. An Access application on `origin.whitelark.app` that lets in only a service
   token, which the Worker sends. No port opens on the Mac. (Alternative to look at: Workers VPC, which binds a
   Worker to a Tunnel without a public hostname, if it's out of beta by then.)
7. **Pages** for the web app: `pnpm --filter @whitelark/app build`, then `wrangler pages deploy apps/app/dist` from
   the Mac (later: Pages' Git integration, which builds pnpm monorepos). Custom domain `whitelark.app`; the Worker's
   routes take `/api/*` and `/data/*` before Pages.
8. **iOS:** `apps/app/.env.native` → `VITE_DATA_BASE=https://whitelark.app`; build and run on a real phone away from
   home Wi-Fi.
9. **Check end to end** (below), then update `infra/README.md`, the README's hosting section and this plan's status.

## Checks before calling it done

- `curl -sI https://whitelark.app/api/conditions/tiles/…` twice: the second answer from Cloudflare's cache
  (`cf-cache-status: HIT`), `content-encoding: gzip`, and the app decodes it.
- The Mac asleep (or `cloudflared` stopped): the map still shows the last built weather, daily layers and avalanche
  data; the point card says it can't reach the service, rather than hanging.
- A run built after the Tunnel is back: the manifest moves on, old runs' archives are pruned from R2.
- R2's dashboard after a day: Class A operations in the thousands, not millions.
- The iOS app on mobile data: map, weather, point card, wind model.

## Costs (to check against the dashboard after a week)

| | Per month |
|---|---|
| Workers Paid | $5 (10 M requests, then $0.30 per million) |
| R2 | ~$0: a few GB stored (10 GB free), writes ~10–50 k (1 M free), reads mostly answered by the cache (10 M free) |
| Pages, DNS, Tunnel, Access (up to 50 users), cache | $0 |
| `whitelark.app` | its yearly renewal, at GoDaddy or moved to Cloudflare Registrar later |

## Open questions

- Single files made on request for kept places: worth packing too, once a place is built ahead by the builder?
- `PUBLIC_BASE` (the manifest's `base`) is no longer needed when everything is on one origin: remove it, or keep it
  for a second region later?
- Map tiles (`/api/tiles`): stay behind the Tunnel with Cloudflare caching them, or move to a Worker that fetches
  providers and keeps tiles in R2 (no Mac needed for a map tile not cached yet)? Licences as in `PLAN-tile-cache.md`.

## Status

- 2026-12-14: written; waits on phase 1.
