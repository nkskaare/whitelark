# Plan: the Worker as the one front door

From the user (2026-12-19), after `docs/PLAN-local-stack.md`: follow up on the debt spotted there. The Worker is the
single front door for every `/api` request, locally and on whitelark.app. The build machine (whitelark.app's box)
only builds and writes to the bucket: nothing ever reaches it, no tunnel. Less is more.

## Today

- **Two copies of the conditions read path.** The Worker (`services/edge/src/conditions.ts`) and the conditions API
  (`services/conditions/src/api.ts`) both serve the manifest, weather and daily tiles and core files from the bucket.
  On whitelark.app only the Worker runs, so `/cells` (the point card), `/stations`, `/places` and tiles outside the
  built boxes answer 404. Locally the dev server sends `/api/conditions` to the API and `/api/tilesets` to the
  Worker.
- **What the API does that the Worker doesn't:**
  - `/cells`: cuts the finest cells around a point or route out of built tiles. A read of the bucket, except where
    the builder built nothing (then it makes tiles from Open-Meteo).
  - `/stations`, `/stations/latest`, `/stations/at/<hour>`, `/stations/<id>`: reads of the station files the builder
    writes to the bucket every 20 minutes.
  - Tiles outside the built boxes: made from Open-Meteo on request.
  - `/places`: the list of places users keep offline, which the builder then builds. A write.
  - `/status`: what runs.

## Proposal

1. **The Worker answers every `/api` request itself, from the bucket.** `/cells` and the station reads move into the
   Worker. Their logic moves to `@whitelark/core` (pure: cut cells from decoded tiles, pick station values from day
   files), so nothing is written twice.
2. **The conditions service is only the builder.** Its API role goes: `api.ts`, `ROLE`, the API's port and the
   `conditions-api` container. The build machine is never reached; `/status` becomes a file the builder writes.
3. **Nothing on request asks Open-Meteo through us.** Inside the built regions everything is built ahead. Outside
   them, see decision A.
4. **The dev server sends `/api` to the Worker.** One proxy rule (two with the wind service, decision C).
5. **The Worker caches its answers by their `Cache-Control`** (it already does for what it reads from R2).
6. **The two bucket clients stay two.** The builder writes, lists, deletes and uploads in parts, and the AWS SDK does
   that well. The Worker only reads, which is what `aws4fetch` is for. Making them one would mean our own XML
   handling for listing and multipart: more code to save one dependency.
7. **Terrain from our bucket is a feature, not debt:** its own plan (size, and R2's free 10 GB, 6.9 GB used).

## Decisions

- **A. Weather outside the built regions: none** (confirmed 2026-12-19; a POC). Inside the regions everything is
  built ahead; outside, the map and point card show no weather. The on-request tile making goes.
- **B. Kept places: removed completely** (confirmed 2026-12-19). They were a testing tool from the start, not a
  feature: the app never used `/places`. Offline use is the app saving an area inside a built region to the device.
  Gone: the API's `/places`, the builder's building of them, the context's place list, the Worker's mention.
- **C. The wind service** (later a general simulation service) stays its own service. The Worker forwards
  `/api/wind` to `WIND_ORIGIN` when set; locally Docker Compose sets it, on whitelark.app it stays unset (404) until
  the service is hosted somewhere. Confirmed 2026-12-19, and the app hides the wind model where `/api/wind` isn't
  served: it asks once at start, and a 404 or no answer hides it.
- **D. CPU per request, for `/cells`.** No leftover format: the weather tiles are PMTiles archives (one per model run
  and group), and each tile in them is gzipped JSON, by choice (`docs/PLAN-performance.md`, 2026-12-12: a 16-bit
  binary format was only 2–15 % smaller and unreadable with ordinary tools). Unpacking is gunzip and `JSON.parse`,
  0.6–1.4 ms a tile measured then. A point's `/cells` reads one tile (up to four at a tile's corner) for each of the
  five groups of each model, plus the daily products: about 20–80 tiles, so roughly 15–110 ms of CPU. Over the free
  plan's 10 ms. Workers Paid is fine with the user (confirmed 2026-12-19): $5 a month, 30 s of CPU a request,
  10 million requests and 30 million CPU-milliseconds a month included. Measured in step 1.

## Steps (after the decisions)

1. Cells and station reads into core, then into the Worker, with tests; measure `/cells`' CPU time.
2. The conditions service as builder only; Docker Compose and the dev server's proxy; `WIND_ORIGIN`.
3. Decisions A and B as chosen.
4. Check in the browser: weather, the point card, stations, all through the Worker; then with `API_S3_*` on R2.
5. Docs: READMEs, AGENTS.md, the release note (`infra`: the API is gone).

## Status

- 2026-12-19: wind aloft and UV built ahead, cheaply (the user's call: the build machine is already busy). Aloft at
  9 km and 18 km only, the next 48 hours, for ECMWF, ICON and GFS (MET Nordic's aloft was ECMWF's columns: Norway and
  Sweden now take ECMWF's). UV as the day's highest per 9 km cell, a daily product from GFS. Measured on the local
  stack: aloft 30 s and 9 MB a run (ECMWF, GFS), 75 s and 14 MB (ICON); UV 33 s and 0.1 MB a day. Checked in the
  browser through the Worker: UV layer (values match Open-Meteo), 3D wind aloft, the note past two days.
- 2026-12-19: built, steps 1–5. `/cells` measured in Node against the local bucket: 229 ms cold, 50–94 ms warm,
  answers of 180–265 KB. Checked through the local Worker, in the browser (weather, core files, the point card,
  stations, BEV tiles) and with `API_S3_*` on R2 (manifest, cells, stations, core file, BEV). The wind model shows
  when `pnpm wind` runs and hides when it doesn't. Also gone: the manifest's `base` (`PUBLIC_BASE`), the budget's
  share for requests (`REFRESH_SHARE`), `VITE_WIND_URL` (the wind model is under `VITE_DATA_BASE` like the rest).
  The 3D wind view's `aloft` group and `uv` were only made on request, so nothing served them (they were 404 on
  whitelark.app already); see the next entry.
- 2026-12-19: decisions A–D confirmed; building.
- 2026-12-19: first draft put the API on the build machine behind a tunnel. Rejected: the build machine is never
  reached. Rewritten as above; waiting for decisions A–D.
