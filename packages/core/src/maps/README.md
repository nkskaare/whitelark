# Base maps: one file per map

Each base map is one class in a folder per country (`norway/kartverket.ts`, `italy/igmi.ts`, `global/opentopomap.ts`),
implementing `MapSource` (`types.ts`). `index.ts` lists them **in the order they lie in Auto, top first**. Everything
else is made from that list (`derive.ts`): each map's entries in the picker (one per edition: `igmi`, `igmi-grey`), the
Auto stacks (`topo`, `grey`, `satellite`), the grey of a map without one, the overlays drawn in Auto, coverage and
bounds from the country's outline, the relays and tile sets the Worker serves, pack sizes, and how many layers the
map makes (`MAX_UNDER`). Plan and decisions: `docs/PLAN-maps.md`.

## The maps we have, and why (2026-12-22)

How to choose a country's map is in AGENTS.md ("Choosing a country's base map"): the mapping agency's paper map up close
where its licence lets us host it and keep it on a device, our own drawing of the agency's open vector data elsewhere,
OpenTopoMap where a country has neither.

| Country         | Up close                                      | Zoomed out                | The paper map                                                                                                                                        |
| --------------- | --------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Norway          | Kartverket's topo map (CC BY 4.0)             | the same                  | Is what we show.                                                                                                                                     |
| Norway, by name | our drawing of Kartverket's N50 (not in Auto) | N250, N500 and N1000      | See `docs/PLAN-norway-map.md`.                                                                                                                       |
| Switzerland     | swisstopo's national map (open, with credit)  | the same                  | Is what we show, with the winter map.                                                                                                                |
| Austria         | BEV's 1:50 000 (KM50-R, CC BY 4.0), from 12.3 | our drawing of BEV's data | The printed ÖK 50 is sold; its digital twin KM50-R is open. It holds the rock and scree BEV's vector data lacks.                                     |
| Sweden          | our drawing of Lantmäteriet's Topografi 10    | Topografi 250 and 1M      | The 1:50 000 raster is CC0 but made for print, and was not the map wanted; Min karta's map is the same data as ours, drawn differently.              |
| Italy           | our drawing of IGMI's DBSN (ODbL)             | made from the same        | The 1:25 000 sheets ("Serie 25 DBSN automatica") are drawn by a program from the DBSN and sold; no open licence found. IGMI's web map is under ours. |
| France          | our drawing of IGN's BD TOPO (Etalab 2.0)     | made from the same        | SCAN 25: a public app, free or paid, needs a signed licence, and the tiles sit behind a key. Plan IGN was dropped for our drawing.                   |
| Elsewhere       | OpenTopoMap (CC BY-SA)                        | the same                  | —                                                                                                                                                    |

What we learned making them:

- **A paper map holds what vector data lacks:** drawn rock, cliffs, gullies and small features of the ground. Our
  drawings have only what the agency's data has: IGMI's rock areas (none in Aosta Valley), BEV's and IGN's bare ground,
  IGN's crevasses (from Plan IGN's tiles). No agency's open data we found has cliffs as such: IGMI's _scarpata_ is any
  step in the slope, a road's bank too.
- **Only the agency's data.** Cliffs from OpenStreetMap lay round flat ground by lakes; cliffs worked out from the
  contour lines and rock traced from pictures were wrong too. All were taken out. A gap is better than a wrong cliff.
- **Vector tiles are small and sharp, and the look is ours:** one set gives the topo and grey maps, and a change of
  style (`apps/app/src/map/vector/papers.ts`) needs no new tiles. A paper map is pictures: fixed, larger, and soft past
  its scale.
- **A drawing of a country must hold all of its outline,** cut at the border: the app shows no other map inside it, and
  whatever lies past the border is drawn over the neighbour's map.
- How the sets are built, and what went wrong building them: `pipeline/packs/README.md`.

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
     holds vector tiles, and the app needs a drawing for it (`apps/app/src/map/vector/look.ts`). Inside its
     country no other map is loaded or shown, also while it loads (see below). Offline packs keep its tiles as they are, so a tile set drawn in another way needs a
     new name: packs made from the old one then say that they must be made again.
     Its names and signs can then also be shown over the satellite maps, with nothing more to do.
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
   A map that isn't ready for that says `auto = false`: picked by name only (`norway/kartverket-data.ts`).
7. **A release note** in `apps/app/release-notes/next/`.

## What shows under our own maps

Inside a country we have a tile set for, OpenTopoMap is neither fetched nor shown (`tileUnder` in `../mapStack.ts`):
until our tiles come, the plain background shows.

- **A tile wholly inside** isn't fetched. **A tile across the border** has the country cut out (`cutOut` in
  `apps/app/src/map/tileMask.ts`). Another map of the same country (IGMI's, BEV's) gives way to our drawing the same way.
- **Along the border** the map underneath still shows a little way in, as our ground may end short of the outline: the
  outline's tolerance where the outline is made from the map's own data (`fromMapData`: France, Italy and Sweden about
  600 m, Austria 100 m), 3 km where it is Natural Earth's (none now; a new country's until its set is built).
- **So a drawing has an outline of its own** (`ITALY_DRAWN`, `SWEDEN_DRAWN`, `FRANCE_DRAWN`), cut from its tiles
  (`pipeline/packs/border.py`): make it anew when the set's border changes. Another map of the country may keep Natural
  Earth's, as IGMI's does; the two are known as one country by the outline's `name`.
- **Only a set known to be missing** (a 404 for its `probeTile`, asked once) gives its country back to the maps under
  it, for a self-hosted stack without our sets. When our API fails for a moment, the background shows and the
  tiles are asked for again after a pause (`ApiDown` in `apps/app/src/map/tileFetch.ts`).
- **Further out than our drawings start** (zoom 4, on screen from 3.5), the world map shows whole (`drawnFrom`), from a source of its own.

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
