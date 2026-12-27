# The conditions stack

Weather tiles and avalanche data for the app, laid out the way it would run in the cloud. One command runs it all
locally:

```bash
docker compose -f infra/docker-compose.yml --profile sync up -d --build
```

| Service                   | What it does                                                                                                                                                     | In the cloud                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `open-meteo`              | Weather API over the models' open data ([open-meteo/](open-meteo/README.md))                                                                                     | a container with a disk         |
| `open-meteo-sync`         | Keeps the Nordic box's data (Norway and Sweden) on that disk, checked every 10 min (profile `sync`)                                                              | the same machine                |
| `open-meteo-sync-alps`    | The same for the Alps: ICON-CH, ICON, ECMWF, GFS (profile `sync`)                                                                                                | the same machine                |
| `open-meteo-sync-history` | Keeps 15 days of MET Nordic on that disk for the daily history, hourly (profile `sync`)                                                                          | the same machine                |
| `storage`                 | An S3 bucket: tiles, core files, manifest, stations, map tile sets (SeaweedFS here)                                                                              | S3, R2 or GCS                   |
| `conditions-builder`      | After each model run: its tiles over the built regions; every hour: the core files; every 20 min: the stations (one copy). Writes to the bucket, answers nothing | a long-running or scheduled job |
| `accounts`                | Signing in, with its own database (`services/accounts`); optional, profile `accounts`. Only the `worker` reaches it                                              | a second Worker, and D1         |
| `worker`                  | The app's whole `/api`, on port 8787 (`services/edge`, in Wrangler's local runtime): everything from the bucket, and `/api/wind` passed on to `WIND_ORIGIN`      | the Worker on Cloudflare        |

The app's dev server proxies `/api` to the Worker on http://localhost:8787, as on whitelark.app. Map and terrain tiles
from providers (Kartverket, swisstopo, basemap.at, AWS) come straight from them, locally as on whitelark.app. Nothing
reaches the builder: it only writes to the bucket.

The wind model (`services/wind`) isn't in Compose: run it with `pnpm wind` on port 5200, and the Worker passes
`/api/wind` on to it (`WIND_ORIGIN`, `http://host.docker.internal:5200` here). Where no wind service answers, the app
hides the wind model (as on whitelark.app for now).

Ready-made routes (`/api/routes`) come from geo.admin.ch, Geonorge and the Province of Bolzano, asked by the Worker with the same contact as below.
Closed areas (`/api/closed`, asked for when somebody shares a route) come from Miljødirektoratet and geo.admin.ch in the same way.
Place search (`/api/search`) asks Kartverket, geo.admin.ch, IGMI, South Tyrol, IGN and Tirol from the Worker. geo.admin.ch asks for a contact in the
User-Agent: put `SEARCH_CONTACT=` (your e-mail address or site) in `infra/.env`; unset, the Worker sends whitelark.app's.

Accounts (signing in, sync, hearts) are off, and so is sharing routes, which needs them. To turn them on, set a secret and how to send the codes in `infra/.env` and
start the profile `accounts`: `services/accounts/README.md`, "In Docker Compose". The database is the volume `accounts`,
the only data here that can't be fetched again: back it up.

## Our prebuilt map tile sets

`docs/PLAN-tilesets.md`. Maps we cut ahead ourselves, one PMTiles file each at `tilesets/<name>.pmtiles` in the bucket,
which the Worker serves tile by tile at `/api/tilesets/<name>/{z}/{x}/{y}`. The largest is Austria's national map from
BEV (`bev-oek`), built by `pipeline/packs/build_bev_map.py` (about 40 GB downloaded once from BEV, a 4–5 GB file, never
in git): the app shows it up close and in offline packs, and `bev-topo-14` (`build_bev_topo.py`) zoomed out. All of them:
`pipeline/packs/README.md`. Where the bucket has no tile, the Worker answers 404 and the app shows basemap.at there.

A set is seen once it is in the bucket the Worker reads:

```bash
pnpm tilesets:upload bev-oek             # into the local bucket (from pipeline/packs/cache/bev-oek.pmtiles)
pnpm tilesets:upload bev-oek --remote    # into the remote one, for everyone (REMOTE_S3_* in infra/.env)
```

Or read the remote bucket instead (below, "Reading production data"): then nothing needs uploading here.

## The web app on Cloudflare

`services/edge` is a Cloudflare Worker that serves the built web app and answers the app's `/api` straight from an
S3 bucket (R2 on Cloudflare), so a server is only needed for the builds. The
`worker` service above runs the same script locally. See its README.

## How data flows

1. `open-meteo-sync` and `open-meteo-sync-alps` copy the Nordic box (Norway and Sweden) and the Alps from
   Open-Meteo's open data on AWS to the `open-meteo` disk: MET Nordic, ICON-CH, ECMWF, ICON (its 2, 7 and 13 km
   parts) and GFS. Elsewhere `open-meteo` reads from AWS when asked and caches it.
2. The builder checks each model's latest run every 5 minutes. For a new run (15 minutes after it appears, so the
   sync has it) it makes the model's finest tiles over the regions that use it (1 km for MET Nordic and ICON-CH, 9 km
   for the others), fits every coarser level from them, writes everything to the bucket under the run's own path,
   points `manifest.json` at the run, and deletes runs older than the last three. `BUILD_MIN_HOURS` skips runs that
   come too soon after the last built ("A small machine" below). Each model builds on its own; their requests to
   Open-Meteo share one limit.
3. Devices read `manifest.json` (kept for a minute), then tiles at `tiles/<model>/<run>/<group>/<level>/<x>/<y>.json`
   (gzipped JSON)
   and the core file at `core/<time>/core.json.gz`. These never change, so the CDN and the device keep them for good.
   Those are the Worker's addresses, not the bucket's: in the bucket each model run's group is one PMTiles archive,
   `tiles/<model>/<run>/<format>/<group>.pmtiles`, read by byte range (`TILE_STORAGE`,
   `services/conditions/src/shared/tileStorage.ts`).
4. Once a day (MET Nordic daily from 06:00 Oslo time, seNorge from 12:00) the builder makes the daily tiles: 14 days
   back and 2 ahead, all levels, at `daily/<product>/<day>/<level>/<x>/<y>.json`, and keeps the last three days' builds.
   A build with failed tiles is tried again an hour later. Each model and product in the manifest carries its tiles'
   `format` (`TILE_FORMAT`); a run or day built in another format is built again.
5. The point card and routes ask for `/cells?bbox=…`: every model and daily product at the finest cells around a
   box, cut by the Worker from the built tiles (`cellsFor`, `packages/core/src/cells.ts`; a point: ~200 KB, 50–230 ms
   of CPU). Outside the built regions there is no weather: nothing is made on request.
6. The stations (`/stations`, `/stations/latest`, `/stations/at/<hour>`, `/stations/<id>`) are read by the Worker
   from the builder's day files (`StationFiles`, `packages/core/src/stations.ts`).

The call ledger for Open-Meteo's public API is per process; against our own Open-Meteo it isn't needed.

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

|                                                                                               |                                                                                                                                              |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| First sync, all four data set groups at once                                                  | a few minutes each; ICON-D2 0.7 GB in 61 s, ICON-EU 2.1 GB in 79 s                                                                           |
| On disk                                                                                       | about 4 GB of data sets, plus Open-Meteo's own cache (8 GB)                                                                                  |
| Full build from an empty bucket, all models at once (fitting on the main thread, 16 requests) | MET Nordic 1 km over Norway and Sweden 14 min 44 s (fetch 8 min, fit 7 min); ICON-CH 1 km 2 min 42 s; ICON 2 min 40 s; ECMWF, GFS 1 min 47 s |
| The same with fitting on 4 threads and 32 requests                                            | ICON-CH 1 min 24 s; ICON 2 min 11 s; ECMWF 53 s; GFS 51 s; MET Nordic not yet timed cleanly                                                  |
| Bucket after that build                                                                       | 634 MB                                                                                                                                       |
| Our Open-Meteo, 100 points, 168 h, 10 surface variables                                       | about 48 requests a second at 16 at once (about 6 cores busy)                                                                                |

## Earlier (2026-12-09, a MacBook, home connection)

|                                                                         |                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------- |
| First sync of Norway's box, 6 data sets, ~60 variables                  | ~4 min, 1.2 GB on disk                                  |
| Building a MET Nordic run (all of Norway, 3 levels, 5 groups)           | 80 s                                                    |
| ECMWF / ICON run                                                        | 151 s / 401 s (ICON's blend reads data sets not synced) |
| All of Norway in the bucket: 4 models, 3 levels, 5 groups               | 28 MB, ~3 800 files (6–8 MB per model)                  |
| A tile through the conditions API of the time, from the bucket          | ~8 ms                                                   |
| MET Nordic daily, all of Norway (49 land tiles, 7 018 points, 3 levels) | ~5 min, once a day                                      |
| Disk with 15 days of MET Nordic history                                 | 2.3 GB in all                                           |

## Settings

The builder reads everything from the environment (`services/conditions/src/shared/config.ts`): `OPEN_METEO_URL`, `STORE` (`s3`, `disk`), `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY`, `TILE_STORAGE` (`pmtiles`, the default: one archive per run and group; `files`: one object per tile), `BUILD_AREAS` (the build areas
built ahead, default all in the source registry `packages/core/src/sources.ts`: `nordic,alps`; `BUILD_REGIONS`, its
name before, is still read, and a country there, `no`, `se`, `ch` or `at`, stands for its area), `BUILD_MODELS` (limits
the areas' models), `BUILD_BBOX` (replaces the countries' boxes, to try one place),
`BUILD_MIN_HOURS` (hours between a model's built runs, at least: `met-nordic:3,icon-ch:6`; default none, every new run),
`BUILD_EVERY_MIN`, `BUILD_LAG_MIN`, `KEEP_RUNS`, `BUILD_CONCURRENCY` (tiles at once, 16), `SOURCE_REQUESTS` (requests to Open-Meteo at once, all models together, 32), `SOURCE_WORKERS` (threads reading Open-Meteo's answers, 4), `FIT_WORKERS` (threads fitting coarser tiles, 4), `TILE_MEMORY_MB` (tile files kept in memory for the fitting, 1024), `BUILD_DAILY` (the daily products; default every one some build area uses: met-nordic-daily, senorge, snowgrid, uv-daily), `DAILY_PAST_DAYS`, `DAILY_FORECAST_DAYS`, `KEEP_DAYS`.

Weather stations, each network on when its key is set:

- `FROST_CLIENT_ID`: MET Norway, register with an e-mail at https://frost.met.no/auth/requestCredentials.html.
- `NVE_API_KEY`: NVE's snow stations, a key from https://hydapi.nve.no/Users (an e-mail; the key is shown once).
- `VEGVESEN_USER`, `VEGVESEN_PASSWORD`: Statens vegvesen's road weather, from "Request access to DATEX"
  (https://www.vegvesen.no/en/fag/technology/open-data/a-selection-of-open-data/what-is-datex/get-access/; asks for
  an organisation and a fixed IP address or DNS name; free).
- `STATIONS_EVERY_MIN` (20), `STATIONS_KEEP_DAYS` (14).
  Put them in `infra/.env` (ignored by git); Compose passes them on. With none set the builder logs "stations off".

Without Docker, for development: `OPEN_METEO_URL=http://localhost:8080/v1/forecast pnpm conditions` runs the builder
with a folder as the store (`services/conditions/.cache/store`); nothing serves that folder, so this is for working on
the builder itself.

The bucket's keys in `seaweedfs/s3.json` are for local use only.

### Reading the log

The builder writes one JSON line per event, with the error and its stack where something failed. From the repository's folder,
readable:

```bash
docker compose -f infra/docker-compose.yml logs --no-log-prefix -f conditions | pnpm --filter @whitelark/log exec pino-pretty -m message
```

`LOG_LEVEL` in `infra/.env` (`debug`, `info`, `warn`, `error`; default `info`) sets how much the builder and the Worker write.
What is never in a line: [packages/log](../packages/log/README.md).

### A small machine

MET Nordic has a new run every hour. On a laptop with 12 cores a run builds in about 15 minutes; on 2 ARM cores shared
with Open-Meteo it took 75 to 80 (2026-12-21), so the builder never rested and skipped hours at random. If your
builder's log shows a MET Nordic run (`run built`) taking more than about 45 minutes (`ms` over 2 700 000), build every third one, in `infra/.env`:

```
BUILD_MIN_HOURS=met-nordic:3
```

The forecast is then up to 3 hours older before the next run lands. On a faster machine leave it unset.

## Reading production data

To try the app against the data of a hosted copy (its bucket grows past what a laptop builds, and holds the map tile
sets), point the local Worker at that bucket. In `infra/.env`:

```bash
API_S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
API_S3_REGION=auto
API_S3_BUCKET=<bucket>
API_S3_ACCESS_KEY_ID=<a read-only token's key id>
API_S3_SECRET_ACCESS_KEY=<its secret>
```

Then recreate it (`docker compose -f infra/docker-compose.yml up -d worker`); without them it reads the local bucket
again. Use a **read-only** token: the Worker only reads, and the builder still writes to the local bucket, never to
this one. Stop the local builder meanwhile if you like (`docker compose -f infra/docker-compose.yml stop
conditions-builder`): its work isn't shown.

## Notes

- MinIO no longer publishes container images, so the local bucket is SeaweedFS (Apache 2.0, S3 interface). The
  builder and the Worker only use plain S3 calls, so any S3-compatible store works.
- `packageManager` in the root `package.json` pins pnpm, so the image installs the way the host does.

## Use the published image

Each release (a tag `v<id>`, see [AGENTS.md](../AGENTS.md), "Releasing") publishes the conditions builder's image
for linux/amd64 and linux/arm64: `ghcr.io/nkskaare/whitelark-conditions:<id>`, and `:latest`. Anyone can pull it,
with no sign-in. With it, a server pulls the image instead of building it (a slow `pnpm install` on a small machine).

`docker-compose.yml` keeps `build:`, so a checkout still builds what it has. To run a release instead, check out its
tag (for the Compose files and configs of that version) and add a Compose file of your own beside it, say
`infra/image.yml` (not in the repo):

```yaml
services:
  conditions-builder:
    image: ghcr.io/nkskaare/whitelark-conditions:${WHITELARK_VERSION:?set WHITELARK_VERSION}
    build: !reset null
```

```bash
git checkout v0.65
WHITELARK_VERSION=0.65 docker compose -f infra/docker-compose.yml -f infra/image.yml --profile sync pull
WHITELARK_VERSION=0.65 docker compose -f infra/docker-compose.yml -f infra/image.yml --profile sync up -d
```

The manifest's `builder` (`/api/conditions/manifest.json`) then says which release the builder last wrote with; it is
absent in an image built from a checkout.

**Check where an image came from.** Each image carries a signed build provenance attestation from the release
workflow (`.github/workflows/release.yml`), made at the tag. With the GitHub CLI:

```bash
gh attestation verify oci://ghcr.io/nkskaare/whitelark-conditions:0.65 --repo nkskaare/whitelark \
  --signer-workflow nkskaare/whitelark/.github/workflows/release.yml --source-ref refs/tags/v0.65
```

It passes only for an image that workflow built from that tag; one pushed by hand, or from another branch, fails. To
be sure the image can't change after the check, pull the digest it printed (`…@sha256:…`), not the tag.

**Release notes for self-hosters.** A release whose stack needs more than new images says so in its GitHub release,
under "For self-hosters", and in its `release.json` asset (the release's notes as JSON): `infra.refetch` lists the
Open-Meteo data sets to fetch again (see "Sync notes"), `infra.note` explains, and `infra.manual: true` marks a step
to do by hand.

## On a server

The same stack runs on any Linux machine with Docker (ARM or x86, about 8 GB of memory and 40 GB of disk for Norway's
data), so the weather keeps coming when your own computer is off: clone the repo, put `infra/.env` there, and run the
command above. To write to a bucket elsewhere (any S3 interface: R2, AWS, Google Cloud Storage), add a Compose file
of your own that sets the builder's `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` and keys from `infra/.env`, and serve that
bucket with the Worker (`services/edge`). The server then only writes: nothing needs to reach it.
**Only one builder may write to a bucket.** How whitelark.app itself is hosted is kept apart from this repo.
