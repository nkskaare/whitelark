# Plan: prebuilt tile sets, hosted

Austria's BEV map (1:250 000 to zoom 12, 1:50 000 from 13) is a tile set we build ourselves
(`pipeline/packs/build_bev_map.py`: 40 GB downloaded from BEV, one 4.6 GB PMTiles file). Today it is an `own:bev-oek`
source that only the local tile service can serve, from a file on that machine. So it never shows on whitelark.app,
and on a fresh checkout or worktree Austria falls back to basemap.at at every zoom.

Goal: the file lives in the bucket next to the weather, and every app (web, native, dev) gets BEV tiles from there,
with basemap.at showing wherever BEV has no tile or the host can't be reached.

## Today

- `packages/core/src/basemaps.ts` declares the BEV map with `tiles: { url: 'own:bev-oek', … cache: 'bev-oek' }`.
- `packages/core/src/tileSources.ts`: `isOwnTiles` checks the `own:` prefix.
- `apps/app/src/map/tileFetch.ts`: an `own:` source is asked only of the tile cache (`TILES_BASE`); without the cache it
  is left out (`MapView.tsx` `applyBasemap`). Production sets `VITE_TILES_URL=` empty, so BEV is never asked for.
- `services/tiles`: `own:` sources are read from `OWN_TILES/<name>.pmtiles` (a folder, or an https base read by range).
- `services/edge` answers `/api/conditions/*` from R2 and already reads PMTiles from the bucket by byte range
  (`BucketSource` in `src/conditions.ts`, with core's `PmTiles` reader and a directory cache kept between requests).
- The bucket holds 2.25 GB (213 objects, 2026-12-19).

## Decisions (to confirm)

1. **The registry says what a map is, not where its tiles live.** No `own:` URLs. A map's `tiles` is one of two kinds:
   - provider tiles: `{ url: 'https://…/{z}/{x}/{y}', cache?, … }`, as today;
   - a prebuilt tile set: `{ tileset: 'bev-oek', … }`: tiles we cut ahead into a PMTiles file.

   Where each kind is fetched from is known in one place per kind, the way an adapter knows its upstream: provider
   tiles from the provider (through the tile cache when it runs), prebuilt sets from where our tile sets are hosted.
   `basemaps.ts` keeps only the declaration. Adding a country's own map later is a build script, an upload and one
   entry in the registry.

2. **The Worker answers tiles; the app doesn't read the archive itself.**
   `GET /api/tilesets/<name>/{z}/{x}/{y}` → the tile, read from `tilesets/<name>.pmtiles` in R2 with the reader
   `conditions.ts` already uses (moved to a shared `src/bucket.ts`). Compared with MapLibre reading the
   PMTiles file directly (the `pmtiles` protocol, byte ranges):

   |                        | Worker per tile                                                                                | Browser reads the archive                                                                                                        |
   | ---------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
   | Cache                  | one URL per tile: Cloudflare's edge and the browser keep it a week                             | byte ranges of one 4.6 GB file: over Cloudflare's 512 MB cache limit, so every range goes to R2; browsers don't keep ranges well |
   | Requests               | one per tile                                                                                   | one per tile, plus the header and leaf directories at first                                                                      |
   | CORS                   | `*`, as the conditions API                                                                     | needs `Range` allowed and `ETag` exposed, and a public bucket or a pass-through                                                  |
   | Bucket                 | stays private, read only by the Worker                                                         | must be public, or the Worker passes ranges through anyway                                                                       |
   | Native app             | a plain URL, like any tile                                                                     | works, but range requests from the WebView are one more thing to test                                                            |
   | Same as the tile cache | yes: `<base>/<name>/{z}/{x}/{y}`, so the local tile service and the Worker are interchangeable | no                                                                                                                               |
   | Offline packs          | BEV is `packable: false` today; a pack would fetch tiles by URL, as for other maps             | same                                                                                                                             |

   Cost to weigh: every tile, also a cache hit, is a Worker request (the script runs first for `/api/*`). The free
   plan allows 100 000 a day; Workers Paid ($5 a month) 10 million a month. A map session asks for a few hundred
   tiles, so a few hundred sessions a day would reach the free limit. Cache misses read R2 once each (class B: 10
   million a month free, then $0.36 a million).

3. **One file per set, always the latest build** (the user's choice, 2026-12-19). A new build replaces
   `tilesets/<name>.pmtiles`. Tiles are kept a week (not a year), so a new build shows everywhere within a week; a
   reader that meets the replaced file mid-read reads its directory again (the archive's etag). No versions, no index.
   A 404 (no tile there) is kept a day.

4. **Where the app gets a prebuilt set, in order:**
   1. the tile cache, when it runs (`VITE_TILES_URL`, or `/api/tiles` through the dev server): the local tile service
      serves the set from a local file if one is there, else from the hosted copy;
   2. the hosted copy at `VITE_TILESETS_URL`, default `${DATA_BASE}/api/tilesets`: whitelark.app's own origin, so
      production needs no setting. The development and native builds (`.env.development`, `.env.native`) set
      `VITE_TILESETS_URL=https://whitelark.app/api/tilesets`, so a fresh checkout shows BEV with nothing running.
      A self-hoster changes that line or leaves it.
   3. A 404, or a host that doesn't answer (then left alone a minute, as the tile cache is), gives no tile: basemap.at
      under it shows, as today.

5. **The local tile service** reads `<TILESETS_DIR>/<name>.pmtiles` if that file is there (default
   `pipeline/packs/cache`, where the build writes; mounted in Compose as today), else fetches the tile from
   `TILESETS_URL` (default `https://whitelark.app/api/tilesets`) like any provider, and nginx keeps it a week. `OWN_TILES`
   becomes `TILESETS_DIR` (release note with `infra` front matter). Building locally stays possible and wins.

6. **Upload: a small node script, `pnpm tilesets:upload <name> [file]`** (`services/edge/scripts/`), with the S3
   client the conditions service already uses (`@aws-sdk/client-s3`): a multipart upload in 16 MB parts, four at
   once, each part tried up to ten times (R2 allows 10 000 parts). It reads `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` and the bucket name (`R2_BUCKET`, default `whitelark`) from `infra/.env` (`ENV_FILE` for
   another), never prints them, and skips the upload when an object of the same size is already there.
   `build_bev_map.py` ends by printing the command.
   `wrangler r2 object put` stops at 300 MB, so it isn't used.

7. **Storage cost:** 2.25 GB now + 4.65 GB = about 6.9 GB, under R2's free 10 GB. Above it, $0.015 per GB a month
   (every further 10 GB: 15 cents a month). Uploading is free.
   Since 2026-12-21 Italy (2.67 GB) and Sweden (3.32 GB) are there too: about 13.2 GB, some 5 cents a month.

8. **Licence:** BEV's KM250-R and KM50-R are CC BY 4.0: copying, cutting into tiles and serving them is allowed with
   the credit, which the map already shows (`© BEV (CC BY 4.0)`). The README's source list says where the tiles are
   served from.

9. **Public and private:** this repo gets the registry change, the Worker route, the app's resolver, the tile
   service's fallback, the upload script, and the docs a self-hoster needs (`services/edge/README.md`,
   `infra/README.md`, the `pipeline/packs` README). whitelark.app's own steps (the upload of our file to our bucket,
   the deploy after the merge) go in `whitelark-hosting/cloudflare/README.md`, as a note handed to the user to commit.

## Steps

1. Core: the `tileset` kind in `TileSource` (`isTileset`, `cacheName`, `tilesetKey`, `tilesetTileUrl`, `tilesets()`);
   BEV moved to it; tests.
2. Edge: `src/bucket.ts` (the shared `BucketSource`), `src/tilesets.ts`, the route in `worker.ts`; tests.
3. App: `tileFetch.ts` resolves by kind (cache, then the host); `applyBasemap` adds a set whenever it can be reached;
   `.env.development`, `.env.native`.
4. Tile service: `TILESETS_DIR` file first, else `TILESETS_URL`.
5. Upload script; BEV uploaded; `build_bev_map.py` prints the command.
6. Docs, release note, hosting note; verified in the browser; typecheck, tests, build; PR.

## Status

- 2026-12-19: decisions confirmed, with one change: only the latest file of each set, no versions.
- 2026-12-19: built (steps 1–6). BEV uploaded to `tilesets/bev-oek.pmtiles` in whitelark.app's bucket. whitelark.app
  serves it once the Worker with the route is deployed; until then the dev server's fallback to whitelark.app finds
  nothing, and Austria shows basemap.at (or BEV through a local tile service with the file).
- 2026-12-19: deployed. Then simplified (`docs/PLAN-local-stack.md`): the tile service and `VITE_TILESETS_URL` are gone;
  the app asks only its own `/api/tilesets`, the Worker, which also runs locally and reads whichever bucket the stack
  points at. Decisions 4 and 5 above no longer hold.
- 2026-12-21: a second set for Austria, `bev-topo` (vector, zooms 4–12, 29 MB), drawn over `bev-oek` when zoomed out
  (`docs/PLAN-austria.md`, "Readable zoomed out").
- 2026-12-21: replaced by `bev-topo-14` (zooms 4–14, 0.57 GB). In Auto it is drawn to zoom 12.3 and `bev-oek` from there;
  `bev-oek` is also for offline packs and for when the vector set can't be reached (`docs/PLAN-austria.md`, "Vectors at every zoom").
