# Plan: a smaller local stack, with one bucket switch

From the user (2026-12-19): switching the local setup between the local bucket and the remote one should switch
everything, Austria's map included. The tile service should not know where tiles come from: each kind of tile knows
(provider tiles from the provider's API, our prebuilt sets from the bucket). The local app should not reach for
whitelark.app: a local Worker serves what the cloud's Worker serves, from whichever bucket the config names. The code
assumes an S3-compatible bucket, nothing R2-specific. The local tile cache (nginx in front of `services/tiles`) was there
to measure what a CDN would gain; locally it adds nothing, and in the cloud Cloudflare caches by itself. Remove it.
Less is more.

## Today

- **Provider tiles** (OpenTopoMap, swisstopo, basemap.at, terrain): the app asks the local tile cache when it runs
  (`VITE_TILES_URL`, `/api/tiles` → nginx on 5202/5204 → `services/tiles` on 5203), else the provider. The hosted app
  already goes straight to the providers (`.env.production`: `VITE_TILES_URL=`).
- **Our prebuilt sets** (`bev-oek`): the app asks the tile cache, else `VITE_TILESETS_URL` (whitelark.app in dev and
  native builds). The tile service reads a file in `pipeline/packs/cache`, else fetches whitelark.app over HTTP.
- **The bucket switch** (`API_S3_*` in `infra/.env`, `infra/README.md` "Reading production data") moves only the
  conditions API. The Worker (`services/edge`) reads R2 through Cloudflare's binding and never runs locally.

## Decisions (confirmed 2026-12-19)

1. **Remove the tile cache, all of it.** `services/tiles`, `infra/tiles` (nginx, the HTTPS certificate script),
   the `tiles` and `tiles-origin` services in Docker Compose, the `/api/tiles` proxy in the dev server,
   `VITE_TILES_URL`, `pnpm tiles`, and in core every source's `cache` name and `cachedTileSources()`. Provider tiles
   come straight from the provider everywhere, as on whitelark.app today. `docs/PLAN-tile-cache.md` gets a closing
   Status line (removed, and why); the measurements in it stay as history.
2. **Each kind of tile knows its place.** Provider tiles: the provider's URL. Prebuilt sets:
   `${DATA_BASE}/api/tilesets/<name>/{z}/{x}/{y}`, the app's own API, always. `VITE_TILESETS_URL` goes, and
   `tileFetch.ts` shrinks to the two cases. When the API has no tile or doesn't answer, the map under it shows
   (basemap.at under BEV), as now.
3. **The Worker reads the bucket over the S3 API, everywhere.** In place of the R2 binding, `S3_ENDPOINT`,
   `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, the same names the conditions service
   uses. Requests are signed with `aws4fetch` (MIT, one small file, made for Workers). `bucket.ts`'s `Bucket` interface
   gets this one implementation. On Cloudflare it is R2's S3 endpoint with a read-only token, as Worker secrets
   (`wrangler secret put`, once, in `services/edge/README.md`). One code path, and the one that runs locally is the
   one that runs in the cloud.
   The other way: keep the binding in the cloud and add an S3 implementation for local use. Two paths, and the
   cloud's never runs locally. Not recommended.
4. **A local Worker in Docker Compose.** A `worker` service runs `wrangler dev` (Cloudflare's local runtime, no
   account needed, with the same Cache API as the cloud) on port 8787, without the web app's files (the dev server
   serves those). The dev server proxies `/api/tilesets` to it, and so the native build reaches it through the dev
   server as it reaches everything else.
5. **One switch for both readers:** the `API_S3_*` variables in `infra/.env`, as today, now passed to both the
   conditions API and the Worker. Unset: the local bucket (SeaweedFS). Set to production's R2 with a read-only token:
   conditions and Austria's map both come from there. The builder keeps writing to the local bucket.
6. **`/api/conditions` stays on the conditions API locally**, for now: it has what the Worker lacks (`/cells`,
   `/stations`, `/places`, tiles outside the built boxes). See "Spotted" for the follow-up.
7. **A built tile set goes into a bucket to be seen.** No more `TILESETS_DIR` file read: after
   `build_bev_map.py`, `pnpm tilesets:upload bev-oek` puts it in the local bucket (the default, SeaweedFS's local
   keys), and `pnpm tilesets:upload bev-oek --remote` in the remote one. The write keys for the remote bucket are
   renamed from `R2_*` to `REMOTE_S3_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` (nothing
   R2-specific in our names); I rename the three lines in your `infra/.env` without reading or printing the values.
8. **Lantmäteriet goes too.** It is hidden, and its `{key}` was filled only by the tile cache's origin. Without it,
   nothing can add the key, and `{key}` support in `providerTileUrl` is dead code. It comes back when a keyed source
   has a route through our servers (AGENTS.md: keyed sources only through our servers).

## Spotted, not in this change

- **Two copies of the conditions read path.** `services/conditions/src/api.ts` and `services/edge/src/conditions.ts`
  both serve the manifest, weather and daily tiles and core files from the bucket. With a local Worker, the Worker
  could serve all of it everywhere, and the conditions API keep only what is made on request (or those move to the
  builder's output too). Then the local stack is the cloud's, one to one.
- **Two bucket clients.** `services/conditions/src/shared/store.ts` (the AWS SDK) and the Worker's `bucket.ts`
  (`aws4fetch` after step 3). Could become one read-side interface; worth it with the item above.
- **Terrain from our bucket** (`docs/ROADMAP.md`, the item that started the tile cache): with prebuilt sets served
  from the bucket, Terrarium tiles could be one more set, built by `pipeline/packs`.

## Steps

1. Remove the tile cache (decision 1, 8), core and app (decision 2). Tests and typecheck.
2. The Worker over S3 (decision 3), its tests on the folder-backed `Bucket` as now.
3. The `worker` service in Docker Compose and the dev server proxy (decisions 4, 5); the upload script (decision 7).
4. Check: locally with the local bucket (BEV uploaded there), then with `API_S3_*` on production's R2: BEV and the
   conditions both come from there; the browser shows ÖK50 over Innsbruck at zoom 14. `wrangler deploy --dry-run`.
5. Docs: `infra/README.md`, `services/edge/README.md`, `apps/app/README.md`, `pipeline/packs/README.md`, AGENTS.md's
   table, the front README; the release note with `infra` front matter (the tile cache is gone; the Worker needs its
   S3 secrets before the next deploy).

## Status

- 2026-12-19: plan written; decisions confirmed as written.
- 2026-12-19: built (steps 1–5). Checked: typecheck, tests (core 81, edge 8 with a new S3 client test, adapters 35,
  app 6, conditions 4), the app build and `wrangler deploy --dry-run`. The `worker` service in Docker Compose answers
  from the local bucket (BEV uploaded there in 31 s, ÖK50 over Innsbruck at zoom 14 in the browser, through the dev
  server's `/api/tilesets`), and with `API_S3_*` on whitelark.app's R2, BEV tiles and the manifest from there
  (about 0.7 s a cold tile from here). Found on the way: the Docker build copied Wrangler's local cache
  (`.wrangler/`) into the image; `.dockerignore` now leaves it out. The Worker keeps a 404 a day, so after a local
  upload the Worker is recreated (the upload script says how).
- Not done: whitelark.app's Worker still runs the R2 binding. Before the next deploy its five S3 secrets must be set
  (`services/edge/README.md`, step 5), with a read-only token.
