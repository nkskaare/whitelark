# Base maps: one file per map

Each base map is one class in a folder per country (`norway/kartverket.ts`, `italy/igmi.ts`, `global/opentopomap.ts`),
implementing `MapSource` (`types.ts`). `index.ts` lists them **in the order they lie in Auto, top first**. Everything
else is made from that list (`derive.ts`): each map's entries in the picker (one per edition: `igmi`, `igmi-grey`), the
Auto stacks (`topo`, `grey`, `satellite`), the grey of a map without one, the overlays drawn in Auto, coverage and
bounds from the country's outline, the relays and tile sets the Worker serves, pack sizes, and how many layers the
map makes (`MAX_UNDER`). Plan and decisions: `docs/PLAN-maps.md`.

## Adding a map

1. **Read the terms.** The licence, whether tiles may be kept on a device (`terms.packable`), and whether the
   provider sends a CORS header (`curl -sI <a tile> -H 'Origin: https://whitelark.app'`). Open data only, credited
   (AGENTS.md).
2. **Write the file** in its country's folder: `name`, `provider`, `attribution`, `terms`, `outline`, `growKm`, the
   editions in `variants`, a `note`. Copy the closest map: `italy/igmi.ts` (one edition, relayed),
   `switzerland/swisstopo.ts` (topo, grey, winter, pack archives), `france/ign.ts` (an overlay drawn in Auto).
3. **How tiles are reached** (`tiles`, the `TileSource` kinds in `../tileSources.ts`):
   - `{ url }`: the provider's own server, read by MapLibre. Needs CORS.
   - `{ relay, upstream }`: through our Worker (`/api/relay/<relay>`), for a provider without CORS or behind a key.
   - `{ tileset }`: a tile set we build and host (`pipeline/packs`, `/api/tilesets/<tileset>`). With `vector: true` it
     holds vector tiles, and the app needs a drawing for it (`apps/app/src/map/vector/look.ts`). Pictures under
     it are only loaded where the set can't be reached; offline packs hold the pictures.
     `drawnTo` ends the drawing at a zoom in Auto, where the map under it is better from there (`austria/bev-topo.ts`). If that map has
     relief of its own (`hillshade: false`), it then lies over our hillshade and the neighbours' maps: its outline must be exact.
   - `{ pmtiles }`: the provider's PMTiles file, read by range (swisstopo's archives, for packs: `packTiles`).
4. **Its place in Auto**: one line in `index.ts`. Above a neighbour where its map is the better one at the border, and
   `growKm` so that the two meet: grow the map that draws its neighbours well, shrink one that is blank past its border.
5. **A new country**: its `outline.ts` in its folder (Natural Earth's codes, tolerance 0.005 where it meets another
   national map), listed in `outlines.ts`, then run `npx tsx scripts/outlines.ts ne_10m_admin_0_countries.geojson <id>`
   from `packages/core` (the script's header says where to get the file).
6. **Test**: `pnpm --filter @whitelark/core test`. `test/maps.test.ts` checks every map (terms, tiles, outline) and
   walks the border between every two national maps that meet in Auto; it needs no new code. Then look at the border in
   the app.
7. **A release note** in `apps/app/release-notes/next/`.

## A map behind a key

A map class takes the server's keys in its constructor (`MapKeys`). The Worker makes the maps with its
`MAP_KEY_<NAME>` secrets (`services/edge/src/relay.ts`, `mapKeys`); the app makes them with none, so a keyed map must
be a `relay`, and only the Worker's copy of its `upstream` carries the key:

```ts
export class IgnScan25 implements MapSource {
  readonly variants: MapSource['variants'];
  // Set in the constructor: field initializers run before the constructor's arguments are kept.
  constructor(keys: MapKeys = {}) {
    this.variants = {
      topo: {
        tiles: {
          relay: 'ign-scan25',
          upstream: `https://data.geopf.fr/private/wmts?…&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&apikey=${keys.ign ?? ''}`,
          tileSize: 256,
          maxzoom: 16,
        },
      },
    };
  }
  // …
}
```

Set the secret with `wrangler secret put MAP_KEY_IGN` (and in `infra/.env` for the local stack). Without it the
Worker's tiles fail and the map under it shows: a relayed map never counts as filling a tile.
