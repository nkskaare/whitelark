# Conditions builder (`services/conditions`)

Weather tiles, daily products, weather stations and a core file per part (avalanche forecasts or observations),
made ahead once for every device and written to a bucket. It answers nothing: the Worker
([services/edge](../edge/README.md)) serves the bucket at `/api/conditions` (its routes are listed at the top of
`services/edge/src/conditions.ts`). Run the whole stack with Docker ([infra/README.md](../../infra/README.md)), or the
builder alone with `pnpm conditions`. Plans: `docs/PLAN-norway.md`, `docs/PLAN-regions.md`, `docs/PLAN-one-read-path.md`.

`src/`: `main` and `builder`; `products/` what it makes (`tiles` with the land `mask`, `daily`, `core`, `stations`);
`shared/` what they share (`config`, `context`, `store`, the call `budget`). What the Worker and the builder both
need to know (the bucket's keys, reading tiles and station files, cutting cells) is in `packages/core`.

## Build areas

The service builds ahead over **build areas**, from the source registry (`packages/core/src/sources.ts`,
`BUILD_AREAS`; `docs/PLAN-footprints.md`): `nordic` (Norway and Sweden) and `alps` (Switzerland and Austria whole, and
the Alps we drew past them, `packages/core/src/drawn.ts`: France's, Italy's, Germany's and Slovenia's, from the
Ligurian coast to Ljubljana). Each area's models are built over its boxes (its countries' and its shape's; there is no
weather outside them), and weather is fetched only where the area is (the land mask): its countries' land (the
outline and 10 km around it, `countryAt`) and its shape. ICON-CH over `alps` (2026-12-20, a MacBook, our own
Open-Meteo): 94 s fetching and 22 s fitting a run, 5 920 tiles, 111 MB; with Switzerland and Austria only it was 53 s,
15 s, 3 640 tiles and 67 MB. A daily product or a station
network is built over the built countries its footprint takes in (seNorge in Norway, Tirol's stations in Austria).
The **core files** come one per part (decision B there): an avalanche service (`varsom`, `slf`), each EAWS member
(`AT-07`, `IT-32-BZ`: the adapter's `partOf`) and each observation source (`regobs`), from the first source of each
port whose footprint takes a built country in. The manifest gives each part its path, its box and its source; the app
reads the manifest on start and every 5 minutes, and loads only the parts whose box is within 300 km of the map
(`coresNear` in `packages/core/src/tiles.ts`). The countries' files from before parts are dropped from the manifest
and the bucket on the first build.

## Which runs are built

Every 5 minutes the builder asks for each model's latest run (`meta.json` in Open-Meteo's open data on AWS) and
builds it if it is new (`runDue` in `shared/spacing.ts`). `BUILD_MIN_HOURS=met-nordic:3` builds a model less often than
its runs come: the next one built is the first at least 3 hours after the last built, by the runs' own times (06, 09,
12 …), so a slow build doesn't shift the ones after it. A model not listed has every new run built. Tiles in an older
file format (`TILE_FORMAT`) are built again at once, spacing or not. Changed boxes are built with the model's next run,
also inside the spacing, but not before there is one.

With a spacing the kept runs (`KEEP_RUNS`, 3) reach further back, and the forecast in the bucket is older before the
next one lands: up to the spacing, plus the wait and the build. Daily products, stations and core files have their own
clocks and don't follow it.

## Weather tiles

![The tile levels: each level up doubles the cell](../../docs/img/tile-levels.svg)

- A tile is **16 × 16 cells** of one variable group (`TILE_GROUPS`), for one model run: a gzipped JSON file
  (`encodeTile` in `packages/core/src/tiles.ts`) with each variable's hours, rounded to its step, null where missing.
- **Levels** 0 (about 1.1 km) to 5 (36 km); each level up doubles the cell. Each model's finest level comes from its
  grid (`finestLevel`): 0 for MET Nordic and ICON-CH, 3 (`BASE_LEVEL`, 9 km) for the others. The builder fetches the
  finest level and fits the coarser ones from it.
- The **lattice** covers the globe from 90 °S, 180 °W (`LATTICE`), so a tile's address never changes.
- A tile's address includes its run, so it is sent as immutable and the app's Cache API keeps it for good (offline
  too). In the bucket, a run's tiles of one group are one PMTiles archive (`shared/tileStorage.ts`); the Worker
  answers single tiles.
- The **manifest** says for each model which variables its latest run has and which hours it spans (`vars`, `hours`,
  worked out by `runContents` from the coarsest tiles), so the app knows before it has a tile; for each daily product, the first and last day its tiles hold (`from`, `to`). A run with no values at
  all is not put in the manifest: the last one stays.
- **Wind aloft** (`aloft`, for the 3D wind view) is five times the wind group, so it is built only where it is shown:
  at level 3 (9 km), fitted to level 4 (18 km), for the next 48 hours (`ALOFT_LEVEL`, `ALOFT_TOP`, `ALOFT_HOURS`), and
  only for the models with pressure levels of their own (ECMWF, ICON, GFS; MET Nordic's would be ECMWF's columns
  again). About 30 s and 9 MB a run for ECMWF and GFS, 75 s and 14 MB for ICON (2026-12-19, all four regions).
- **Daily tiles**, built once a day: MET Nordic's daily values and the snow models (seNorge, SNOWGRID), 14 days back
  and 2 ahead; and the day's highest UV index from GFS (`uv-daily`), the next 7 days at 9 km and no days back (33 s,
  0.1 MB).

The app asks for the finest level where a screen needs at most 36 tiles, keeps the whole country at the coarsest level,
and fills tiles not loaded yet from coarser ones, so panning never blanks the map.

## Weather stations

The builder fetches the last hours of every station every 20 minutes. Each round also fetches one past day that was
never fetched whole (missing, or cut short when the builder was off), up to 14 days back. The values are one gzipped
file per UTC day; the list of stations, gzipped too, is refreshed once a day. Keys stay on the server
(`FROST_CLIENT_ID`, `NVE_API_KEY`, `VEGVESEN_USER`, `VEGVESEN_PASSWORD`); a network without its key is off, and one that
fails is skipped for the round. A new network's id prefix goes in `PREFIX` in `products/stations.ts`. The networks
themselves: [packages/adapters](../../packages/adapters/README.md#weather-stations).

## Compression

One interface (`Compression` in `packages/core/src/compression.ts`), chosen in one place per side: here
`shared/compression.ts` (Node's gzip). Files are sent with that Content-Encoding; readers look at the bytes, so a file
the browser already unpacked is read as it is.
