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

The app's dev server proxies `/api/conditions` to the API on http://localhost:5201.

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
`S3_SECRET_ACCESS_KEY`, `PUBLIC_BASE` (a CDN's URL, put in the manifest for devices), `BUILD_REGIONS` (the regions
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
