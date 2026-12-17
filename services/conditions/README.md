# Conditions service (`services/conditions`)

Weather tiles, daily products, weather stations and each region's core file (avalanche forecasts and observations),
fetched once and cached for every device. A **builder** makes them ahead; an **API** (port 5201) serves them and
makes what the builder didn't. Run the whole stack with Docker ([infra/README.md](../../infra/README.md)), or the
service alone with `pnpm conditions`. Plans: `docs/PLAN-norway.md`, `docs/PLAN-regions.md`.

`src/`: entry points (`main`, `api`, `builder`); `products/` what it makes (`tiles` with the land `mask`, `daily`,
`core`, `stations`, `cells`); `shared/` what they share (`config`, `context`, `store`, the call `budget`).

## API

```
GET /manifest.json                                    latest run per model, where it was built, each region's core file
GET /tiles/<model>/<run>/<group>/<level>/<x>/<y>.json one weather tile (immutable)
GET /tile/<model>/<group>/<level>/<x>/<y>             the same, latest run
GET /daily/<product>/<day>/<level>/<x>/<y>.json       daily history or snow model tile
GET /core/<region>/<time>/core.json.gz                a region's avalanche regions, forecasts, observations
GET /cells?bbox=s,w,n,e                               every model and daily product at the finest cells around a box
GET /stations, /stations/latest, /stations/at/<hour>, /stations/<id>?hours=
GET /places   POST /places   DELETE /places/<id>      places users keep offline
```

## Regions

The service works per region, from the source registry (`packages/core/src/sources.ts`): Norway, Sweden and
Switzerland today. Each region's preferred models are built over its box, weather is fetched only over its land (the
country's outline and 10 km around it, `regionAt`), and each region has its own core file. The app reads the
manifest on start and every 5 minutes, and loads every region's core file.

## Weather tiles

![The tile levels: each level up doubles the cell](../../docs/img/tile-levels.svg)

- A tile is **16 × 16 cells** of one variable group (`TILE_GROUPS`), for one model run: a gzipped JSON file
  (`encodeTile` in `packages/core/src/tiles.ts`) with each variable's hours, rounded to its step, null where missing.
- **Levels** 0 (about 1.1 km) to 5 (36 km); each level up doubles the cell. Each model's finest level comes from its
  grid (`finestLevel`): 0 for MET Nordic and ICON-CH, 3 (`BASE_LEVEL`, 9 km) for the others. The builder fetches the
  finest level and fits the coarser ones from it.
- The **lattice** covers the globe from 90 °S, 180 °W (`LATTICE`), so a tile's address never changes.
- A tile's address includes its run, so it is sent as immutable and the app's Cache API keeps it for good (offline
  too). In the bucket, a run's tiles of one group are one PMTiles archive (`shared/tileStorage.ts`); the API still
  answers single tiles.
- Some groups are made only when asked (`aloft` for 3D wind, `uv`).
- **Daily tiles**, built once a day: MET Nordic's daily values and the seNorge snow model, 14 days back and 2 ahead.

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
