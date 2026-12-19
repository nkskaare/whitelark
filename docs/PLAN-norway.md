# Plan: all of Norway, downloaded only where you go

Today the app knows one area (Jotunheimen – Hemsedal, 1.2° × 1.7°). One ingest writes one bundle, and the app loads
all of it. The goal: the map works anywhere in mainland Norway. The device only downloads what is on screen, at a
detail that fits the zoom, plus the places the user keeps offline. The app must stay fast on any device and spare the
battery outdoors.

## What scales and what doesn't (measured 2026-12-08)

| Data                                                               | Today (one area)                      | All of Norway                                                           | Verdict                                                       |
| ------------------------------------------------------------------ | ------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| Base maps, 3D terrain, slope, aspect, sun, danger overlay (online) | tiles                                 | already nationwide                                                      | works now: tiles load on demand                               |
| Avalanche regions + 3 days of forecasts (Varsom)                   | few regions                           | 23 A regions, 69 forecasts: **20 KB + 3 KB** gzipped                    | one national file                                             |
| Observations, 7 days (Regobs)                                      | ~40                                   | 221 (75 with a snow profile): **128 KB** gzipped, 60 KB without details | one national file now; split details off at the season's peak |
| Weather, 4 models (Open-Meteo)                                     | 165 grid points, 0.2–0.4 MB per model | ~6 000 points over land and coast: **~7 MB per model**                  | **tiled, and coarser when zoomed out**                        |
| Daily history (Open-Meteo, seNorge)                                | 165 points, 35 KB                     | ~6 000 points                                                           | tiled with the weather                                        |
| Offline map packs                                                  | built by hand per area                |                                                                         | per place the user keeps                                      |

## Decisions

1. **The server fetches, clients never call the sources.** A scheduled job fetches the weather and caches it server
   side; every client reads the cache. Upstream calls grow with the area and the model runs, never with the number of
   users.
2. **Refresh every hour.** The job runs hourly and fetches a model again only when it has a new run (MET Nordic runs
   every hour; ECMWF, ICON and GFS every 6 to 12 hours). Avalanche data and observations refresh every hour too.
3. **Open-Meteo's API first, our own Open-Meteo in Docker as the backup** when we hit the limits (numbers below: the
   finest grid for all of Norway will hit them).
4. **The amount of data stays about the same at every zoom.** Zoomed out, a coarser grid; zoomed in, a finer one. Like
   map tiles: each weather tile has the same number of cells at every level, and a screen always shows a handful of
   tiles.
5. **Device presets.** How much the app keeps in memory and how much it animates are set by a preset (Light, Standard,
   Full), picked automatically from the device and changeable in settings.
6. **Spare the battery.** Nothing redraws or refetches while the map and the time slider are still.
7. **Heavy work happens on the server.** Fields the built-in views need (new-snow sums, wind loading, levels of
   detail) are computed once on the server, so the phone only draws them.

8. **No privileged areas.** The service has no list of places it serves in full detail: it serves what devices ask for
   and what users keep, anywhere.
9. **Keeping a place keeps its map pack and its weather**, for the area in view, after a short confirmation.
10. **The service runs on localhost for now**, built so it can be hosted later (config by environment, cache on disk,
    no machine-specific paths).

## The shape of it

### A pyramid of weather tiles

The weather grid already uses a fixed step (0.08° × 0.15°, about 9 × 8 km). Anchor it to a national origin and build
levels on top of it, each with cells twice as large:

| Level | Cell  | One tile (16 × 16 cells) | Cells over Norway's land | Shown when                                      |
| ----- | ----- | ------------------------ | ------------------------ | ----------------------------------------------- |
| 0     | 9 km  | ~140 km                  | ~6 000                   | a valley to a mountain range                    |
| 1     | 18 km | ~280 km                  | ~1 500                   | a region                                        |
| 2     | 36 km | ~560 km                  | 516 (measured)           | all of Norway: 3 × 3 tiles, about 40 × 45 cells |

- **Same tile size at every level.** A tile is 16 × 16 cells whatever its level. The app picks the finest level at
  which the screen needs at most the preset's number of tiles (`levelFor`, 16 by default), so the data per screen
  stays about the same. Even all of Norway shows about 40 × 45 cells: enough to see fronts, cold valleys and the
  coast-to-inland gradient. (A first draft had a fourth level with 2 × 2 tiles for the country; too coarse to show
  weather.)
- **One group per file.** `tile/<model>/<group>/<level>/<x>/<y>` holds the variables of one map layer (temperature;
  wind with gusts; precipitation, rain and snow; cloud; freezing level) for all 104 forecast steps, as 16-bit numbers
  at fixed steps (0.1 °C, 0.1 m/s, 1 m …), gzipped. The app only fetches the group of the layer it shows, for the
  selected model. Measured: a level-0 temperature tile 33 KB, a level-2 tile 17 KB (before the steps were set to 0.1;
  not measured since, see Status).
- **Only land is fetched.** Cells that don't touch a built region stay empty: no calls for open sea. (Varsom's
  regions at first; since 2026-12-10 the country outlines of the regions plan, `docs/PLAN-regions.md`.) All of Norway at level 2, temperature: 516 calls.
- **Coarse levels are fitted, not fetched.** For each coarse cell the server fits a smooth surface (a quadratic, least
  squares) through the 4 × 4 finer cells around it and takes its value at the centre. Gusts keep the strongest; wind
  is fitted as a vector. No calls: built from cached finer tiles. Measured on MET Nordic temperature: the fit stays
  within 0.27 °C of the area's mean on average, while one point fetched at the coarse cell's centre is 1.28 °C off (a
  single 2.5 km spot, often a valley floor or a summit). So a fetched coarse level is a stopgap: fitted levels need
  level 0 underneath, which for all of Norway means our own Open-Meteo.
- **Values vary between the nodes.** Rather than sending polynomial coefficients per cell (more numbers per cell than
  simply sending the finer level), the app draws coarse tiles with bicubic interpolation: each point between nodes is
  a cubic through the 4 × 4 nodes around it, so the field curves smoothly instead of showing straight ramps. Same
  bytes, computed once per time step (step 3).
- **Stitching.** The app joins the tiles it has into one `WeatherGrid` per field (`mergeGrids` in core), so the map
  layers, the route profile and the wind code keep working on one grid as now.
- **The point card asks for its point.** `GET /api/conditions/point?lat&lon` answers all fields and all models for one
  point from the server cache. The card no longer needs other models' tiles on the device.
- Later: finer levels (4.5 km, 2 km) for MET Nordic, whose own grid is 1 km.

### Fields the server computes for the views

The built-in views (Touring, Trail running, Wind loading, Snow, New snow) draw a few fields that are costly to compute
on a phone. The server writes them as fields of their own, in the same tiles:

- **New snow** summed over 24, 48 and 72 hours (the views' time windows).
- **Wind loading**: wind speed and direction at the ridge level, and the local wind model's output
  (`packages/windmodel`) for kept places.
- **Freezing level** and the **snow line**, already used by the point card.

The phone draws these as they come. Anything the user changes beyond the built-in windows is computed on the phone as
now.

### Avalanche data stays one file

`core.json.gz` becomes national: regions, forecasts, observations (summaries). When it grows, observation details move
to `observations/<id>.json.gz`, fetched when a card opens and kept for observations near kept places.

### Kept places: the area in view

`Area` becomes a **place the user keeps**. There is no fixed list and nothing to draw: the user frames a region on the
map and taps "Keep this area offline". A short confirmation names the area, its size on screen and the download size
(map pack and weather), and the device then downloads:

- its **map pack**, built by the service for that box (the pack pipeline takes any box);
- the level-0 weather tiles covering it, all fields, for the models the preset keeps, and its daily history;
- the national core file (always).

Keeping a place also registers its box with the service, so the hourly job refreshes level 0 there. A kept place has a
maximum size (about one level-0 tile, 140 km) so a pack and its refreshes stay small. Anywhere else the app works
online and caches what it saw, within the preset's limit. The header shows the place in view instead of the area name;
the camera starts where the user left it.

### Device presets

|                             | Light                   | Standard                     | Full                     |
| --------------------------- | ----------------------- | ---------------------------- | ------------------------ |
| Weather tiles in memory     | ~20 (≈ 1 screen + ring) | ~60                          | ~150                     |
| Models kept per place       | the selected one        | 2                            | all 4                    |
| Wind                        | arrows only             | arrows, particles when asked | particles, 3D wind aloft |
| 3D terrain                  | off by default          | on                           | on, higher detail        |
| Redraw rate while animating | 15 fps                  | 30 fps                       | 60 fps                   |

The app picks one from the device (memory, cores, phone or desktop) and the user can change it. The saved view's
choices still apply; a preset only caps them (a view with particles shows arrows on Light).

### Sparing the battery

- No redraw loop while nothing moves; particles and the time-lapse stop when the map is still or the app is hidden.
- Tiles are fetched when the map stops moving (debounced), never during a pan.
- Refresh on a timer only while the app is in front; offline places refresh on Wi-Fi or when asked.
- Decoding tiles runs off the main thread (a worker).

### Where it runs

Laid out for several copies and a CDN from the start (`infra/README.md` has the details and measurements):

- **`open-meteo`**: our own Open-Meteo (step 8), one shared internal service, not one per copy of the API. A sync
  keeps Norway's box of the models on its disk (1.2 GB); elsewhere it reads Open-Meteo's open data on AWS.
- **A bucket is the shared cache and the source of truth** (SeaweedFS locally; S3, R2 or GCS in the cloud). Tiles live
  at `tiles/<model>/<run>/<group>/<level>/<x>/<y>.bin`: written once per run, never changed, so a CDN and the device
  keep them for good, and no cache is ever cleared. `manifest.json` (kept a minute) says which run is the latest.
- **The builder** (one job): after each model run, all tiles for Norway at all levels, then the manifest; every hour
  the core file; deletes runs older than the last three. MET Nordic's hourly run takes 80 s.
- **The API** (any number of copies, nothing of its own): the manifest, tiles and core files at the bucket's paths, kept
  places, and tiles the builder didn't make, made on the spot and written to the bucket.
- **Devices** read from the CDN (the bucket's address in the manifest's `base`) or from the API, the same paths.
- **Redis is not needed for this**: tiles are files, the bucket shares them, the CDN serves them. It would come in for
  counters or locks shared by several copies (the public API's call ledger).

### The limits, in numbers

Open-Meteo's free tier allows 600 calls a minute, 5 000 an hour and 10 000 a day (non-commercial; check
open-meteo.com/en/pricing). A location costs one call per 10 variables. Per tile group, one level-0 tile is at most
256 calls (temperature, wind, precipitation) or 512 (cloud and freezing level need the temperature profile).

| Fetch                                        | Calls          | Fits the free tier?                                             |
| -------------------------------------------- | -------------- | --------------------------------------------------------------- |
| All of Norway, level 2, one group, one model | 516            | yes                                                             |
| One level-0 tile, one group                  | up to 256      | yes; the first load takes up to a minute (the per-minute limit) |
| All of Norway, level 0, 5 groups, one model  | ~10 000        | no: needs our own Open-Meteo                                    |
| The same, hourly, 4 models                   | ~240 000 a day | no                                                              |

On 2026-12-08 Open-Meteo stopped us for the day after about 1 760 calls from the service: the day's earlier ingest
runs from the same machine count against the same quota. The free tier carries the national coarse view and a few
areas being looked at; anything like hourly national coverage needs the Docker instance (tens of GB of disk for the
Nordic domain plus the global models), which is a change of `OPEN_METEO_URL`.

## Steps

| Step | What                                                                                                                                                                                                                                    | Size         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 1    | Core: tile pyramid (`tileOf`, `tilesFor(bbox, level)`, `levelFor(bbox, maxTiles)`), aggregation per field, `mergeGrids`, the 16-bit tile format; tests                                                                                  | small–medium |
| 2    | `services/conditions`: hourly job (new-run check per model), national core file, tiles on request with land mask, fitted coarse levels, call budget, kept places; HTTP server with cache; dev proxy                                     | medium–large |
| 2c   | Shared storage: bucket, run-keyed tiles, manifest, separate builder, kept places in the bucket; Docker stack                                                                                                                            | medium       |
| 2b   | Daily history tiles (Open-Meteo daily, seNorge) in the service; new-snow sums stay on the device (measured)                                                                                                                             | medium       |
| 3    | App: read the manifest; load core + visible tiles for the shown layer at the zoom's level from the manifest's base, stitch, bicubic drawing between nodes, fetch when the map stops, decode in a worker; header shows the place in view | medium–large |
| 4    | Cells endpoint (a point or a route's box); the point card, its graphs and route timing read from it                                                                                                                                     | small        |
| 5    | Device presets and battery rules (redraw loop, particles, refresh timer)                                                                                                                                                                | medium       |
| 6    | Kept places: "Keep this area offline" for the area in view, confirmation with sizes, tiles kept and refreshed (replaces "Conditions data kept offline")                                                                                 | medium       |
| 7    | Map packs built by the service for a kept place's box                                                                                                                                                                                   | medium       |
| 8    | Our own Open-Meteo in Docker (`infra/open-meteo`); level 0 for all of Norway                                                                                                                                                            | medium       |
| 9    | Docs, release notes                                                                                                                                                                                                                     | small        |

Steps 1–7 work on Open-Meteo's free tier for the coarse national view and the areas being looked at.

## Status

Decisions 1–10 confirmed on 2026-12-08 (8 changed the same day: no list of areas).

- Step 1 done: `packages/core/src/tiles.ts`: the lattice (levels 0–2, 16 × 16 cells), `tileOf`, `tilesFor`,
  `levelFor`, `tilePoints`, tile groups, `fitCentre` and `aggregateTile` (smooth fit, strongest gust, wind as a
  vector), `mergeGrids`, `encodeTile`/`decodeTile` (steps in the header). Tests in `test/tiles.test.ts`.
- Step 2 done: `services/conditions` (config, budget, land mask, tile store, core file, places, hourly job, HTTP).
  The Open-Meteo adapter gained `points`, `cost` and `lastRun` (port `TileableWeatherSource`); Varsom `outlines()`;
  `getJson` throws `RateLimited` instead of waiting out a long block (the ingest no longer sleeps for hours either).
  Tried live: model runs, the core file (23 regions, 69 forecasts, 221 observations, 146 KB), all of Norway at level
  2, level-0 tiles, a fitted level-1 tile, places, the 503 when blocked.
- Not yet checked: tile sizes with the 0.1 steps (Open-Meteo blocked us for the day before the refetch), and the
  hourly job running on its own.
- Step 8, first part, done (2026-12-09): `infra/open-meteo/docker-compose.yml` runs Open-Meteo, reading the models
  from Open-Meteo's open data on S3 as asked and caching it; a health check restarts it when it gets stuck after the
  laptop sleeps. The service drops its limits against it (`OPEN_METEO_URL=http://localhost:8080/v1/forecast`). The
  adapter reads model runs from S3 (works for both). HTTP requests time out after two minutes. Not tried yet: the
  optional full copy of Norway (`--profile sync`), and level 0 for all of Norway.
- Step 2c done (2026-12-09): `infra/docker-compose.yml` (Open-Meteo with Norway synced, SeaweedFS as the bucket, the
  builder, the API); `services/conditions` split into `builder.ts` and `api.ts` over a shared `store.ts` (disk or S3),
  roles by `ROLE`, a Dockerfile. Measured: all of Norway, 4 models, 3 levels, 5 groups = 28 MB in the bucket; builds of
  80–400 s per run; tiles from the API in ~8 ms; the bucket serves them with CDN headers.
- Not yet: a CDN in front (the manifest's `base`), the land mask beyond Norway, a progress line during a build.
- Step 3 done (2026-12-09), the first part: `apps/app/src/data/conditions.ts` reads the manifest, the national core
  file and the tiles in view (shown layer's group only, level by `levelFor` with 16 tiles a screen, Cache API, decoded
  in `tileWorker.ts`, 60 in memory) and stitches them with `mergeGrids`; `sampleFieldCubic` in core draws between the
  nodes (colour layers and the freezing level / cloud base on the terrain); the field image is spaced in Web Mercator so
  the country-wide image lines up with the coast. The forecast list shows the regions in view, the header the region
  at the centre. Checked in the browser: levels switch 2 → 1 → 0 as you zoom in; tiles load in ~0.1 s from the cache.
  Still from the area's bundle: daily history, wind aloft, point card and footer graphs (step 4), routes. The model
  list still comes from the bundle.
- Tile loading reworked (2026-12-09, after trying it): what the map draws comes only from tiles in memory, so a pan
  or zoom redraws at once, and missing tiles are fetched after. The whole country at level 2 is always loaded (9
  tiles a layer); the view gets a ring of one tile; tiles not loaded yet are filled from coarser ones. The level always
  follows the zoom (keeping a finer level when zooming out was tried: a grid up to 4× larger for detail the screen
  can't show). Tiles kept as 32-bit floats, at most 100.
- Step 2b done (2026-12-09): daily tiles, built once a day, same lattice, levels and file
  (`daily/<product>/<day>/<level>/<x>/<y>.bin`, `ManifestDaily` in the manifest): MET Nordic daily from our Open-Meteo
  (49 land tiles, 7 018 points, ~5 min; a second sync keeps 15 days of MET Nordic on disk, 2.3 GB in all, because 14
  days read cold from AWS took minutes per request) and seNorge through NVE's multi-point request (one POST per tile and
  variable; points without a cell fail a whole request, so a failing batch is split in halves to find them, and they
  are kept in `state/senorge-no-cell.json`). A build with failed tiles is tried again an hour later. The app loads the
  daily product a layer needs, like the weather groups, so the history and the snow model work across Norway.
- Decision 7 revisited: **new-snow sums stay on the device.** Summing 72 hours over a screen of tiles takes ~1 ms on a
  laptop (2 300–4 100 cells), so precomputed sums would add files and downloads for nothing. Wind loading is the wind
  tiles as they are; the local wind model already runs on the server.
- Step 4 done (2026-12-09), widened to boxes: `GET /cells?bbox=s,w,n,e` returns every model and both daily products
  at the level-0 cells around a box (one more cell on each side), cut from the tiles (made on the spot where missing),
  at most 48 × 48 cells. A point: 3 × 3 cells, ~41 KB gzipped, <0.1 s; a 40 km route box ~230 KB. The point card, the
  footer graphs and a route's timing read it (the same grid code as before), so they work anywhere in Norway; the
  area's bundle still answers in pack mode and offline without a saved copy. Daily tiles over the sea now answer with
  an empty tile instead of a 404; `mergeGrids` takes its times from a tile that has them.
- Still from the area's bundle: wind aloft (3D), and the model list.
- Next: step 5 (device presets and battery rules) or 6 (kept places).
