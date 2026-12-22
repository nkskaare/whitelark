# Plan: one file per map

Base maps are national topo maps (Kartverket, swisstopo, BEV and basemap.at, IGN, IGMI) stacked in "Auto" maps over
OpenTopoMap, each cut at its country's footprint (`docs/PLAN-footprints.md`). Today they are one long list,
`BASEMAPS` in `packages/core/src/basemaps.ts`, and adding one map means editing that list in several places and
about ten other files. The aim: **adding a map is one new file and a release note**, the way
`packages/adapters` has one file per upstream API.

## Status

- 2026-12-20: drafted, from a read of the Italy (IGMI) and France (IGN) commits and of the code they touched.
  Decisions proposed, **not confirmed**. Nothing built.
- 2026-12-20: decisions **confirmed, with changes** (below, "Changes on confirming"), and built in one go rather than
  in steps (pre-release: breaking between steps is fine). Nine map classes in `packages/core/src/maps/<country>/`,
  the registry in Auto's order, `derive.ts` making all 22 entries (Auto stacks, editions, greys, the contour overlay),
  outlines defined per country, the Worker's relays from maps made with its `MAP_KEY_*` secrets, `MapView`'s layer
  slots from `MAX_UNDER`/`MAX_OVER`, `TILE_KB` gone into the maps, `maps.test.ts` over every map. Every entry's stack
  was compared with a saved copy of the old one: the same, apart from the boxes (within 0.1°), the two renamed ids,
  Kartverket's bounds (now Norway's outline: Jan Mayen to Svalbard), and OpenTopoMap now under swisstopo picked by
  name. Not yet looked at in the browser. SCAN 25 waits for IGN's terms.

- **To do** (the user, 2026-12-21): style our own drawings nearer each country's paper map, side by side with it, as for
  Sweden. Each has its colours already (`apps/app/src/map/vector/papers.ts`); line weights, path and road signs, lettering
  and symbols are still the same for all. Italy first: its colours are mostly our own. Only the style changes, no tiles.
- 2026-12-21: Plan IGN is gone (`docs/PLAN-france.md`), and with it overlays drawn in Auto (`inAuto`, `layerOnly`), which only
  its contour lines used. An overlay (swisstopo's ski routes) now shows only with its map picked by name.

## Why a map touches so many files (read from the code, 2026-12-20)

Italy's map came in with `0b01c6d` (PR #40), 22 files. That squash holds three plan PRs as well (#31, #34, #35); the
Italy commit itself is `b619d25`, 18 files, and France's is `dc507d5`, 12 files. Sorted by why each file changed:

| Why                                       | Italy (`b619d25`)                                                                                                                                                               | France (`dc507d5`)                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The map itself                            | `basemaps.ts`: `IGMI_TILES`, `ITALIAN_FOOTPRINT`, `ITALY` box, entries `igmi` and `igmi-grey`                                                                                   | `basemaps.ts`: `ign()`, `FRANCE` box, `FRENCH_FOOTPRINT`, four entries     |
| The Auto stacks, by hand                  | `basemaps.ts`: `igmi` in `topo` and `grey`, the `topo` note                                                                                                                     | `ign`, `ign-contours` in `topo` and `grey`; `ign-ortho` in `satellite`     |
| Neighbours' footprints                    | `basemaps.ts`: `SWISS_FOOTPRINT` 5 → 2 km, `FRENCH_FOOTPRINT` 0 → 1 km, their comments                                                                                          | –                                                                          |
| The country's outline                     | `scripts/outlines.ts` (`COUNTRIES`, `FINE`), `outlines.ts` (generated), `shapes.ts` (`OTHER_SHAPES`, `COUNTRY_NAMES`)                                                           | the same three, and `KEEP` (France in Europe only)                         |
| Pack sizes                                | `packs.ts`: `TILE_KB.igmi`                                                                                                                                                      | –                                                                          |
| A new tile access kind (relay), once      | `tileSources.ts` (`RelayTiles`, `isRelay`, `fromOurApi`, `relays()`), `mapStack.ts`, `tileFetch.ts`, `MapView.tsx`, `services/edge` (`relay.ts`, `worker.ts`, its test, README) | –                                                                          |
| A new kind of map part (an overlay), once | –                                                                                                                                                                               | `mapStack.ts` (`layerOnly` never fills), `basemaps.ts` (`layerOnly`)       |
| Room in the app                           | –                                                                                                                                                                               | `MapView.tsx`: `base-under-5` … `-7` in `BASE_LAYERS`                      |
| Tests naming maps                         | `basemaps.test.ts` (places, border boxes), `packs.test.ts` (the stack's ids), `sources.test.ts` (France a country)                                                              | `basemaps.test.ts`, `packs.test.ts` (the stack's ids, a Chamonix tile)     |
| Docs                                      | `AGENTS.md`, `apps/app/README.md`, `services/edge/README.md`                                                                                                                    | `README.md`, `apps/app/README.md`, `docs/PLAN-france.md`, the release note |

So a map that brings nothing new (no new access kind, no new kind of part) still costs today: `basemaps.ts` in four
or five places, the outline script, the generated outlines, `shapes.ts`, `packs.ts`, two or three tests, and the
README's prose list of maps. The new kinds (relay, overlay) are fair one-off costs; the plan keeps them in a few known
files rather than trying to remove them.

The causes, each checked in the code:

1. **Auto stacks list every national map by hand.** `topo` and `grey` each have eight `under` entries in a fixed
   order, `satellite` three (`basemaps.ts`). A map is added two or three times, and the order (who wins at a border)
   is spread over three lists that must agree. The `satellite` note already lags: it names only basemap.at, not IGN.
2. **Variants are separate entries.** 22 entries today, of which only 9 are maps: `swisstopo-grey`,
   `basemap-at-grey`, `kartverket-greyscale`, `swisstopo-winter`, `basemap-ortho`, `ign-ortho` are other layers of the
   same provider; `bev-grey`, `ign-grey`, `igmi-grey` have no tiles of their own and are only stacks that draw the
   colour map with `saturation: -1`; `ign-contours` is a `layerOnly` copy of what `ign`'s own `over` already holds.
   Each copies `coverage`, `bounds`, `footprint`, `fills`, `attribution`, `packable` from its sibling.
3. **Country boxes are hand constants** (`NORWAY`, `SWITZERLAND`, `AUSTRIA`, `FRANCE`, `ITALY`, `SVALBARD`) beside
   the outlines in `outlines.ts`, which `shapeBox` can already box. They agree today to within 0.1° (Italy by hand
   35.4–47.1° N, 6.6–18.6° E; its outline 35.49–47.09° N, 6.60–18.52° E).
4. **The outline script needs each country by hand**: `COUNTRIES` (Natural Earth's codes, with Monaco, Liechtenstein,
   San Marino and the Vatican), `FINE` (the finer tolerance, which every country with a national map in Auto needs)
   and `KEEP`. Then `shapes.ts` must list the outline too, in `COUNTRY_NAMES` or `OTHER_SHAPES`.
5. **Per-map facts outside the catalog**: `TILE_KB` in `packs.ts` (pack size per map id); MapView's `BASE_LAYERS` has
   exactly eight `base-under-*` slots, and Auto's `topo` and `grey` use all eight (`basemaps.test.ts` checks `<= 8`):
   **the next national map in Auto breaks that test** and needs MapView again.
6. **Access kinds leak into the app**: `MapView.applyBasemap` asks `isTileset || isArchive || isRelay` to decide
   whether MapLibre can fetch the tiles itself, so a new kind is edited in `MapView.tsx` as well as `tileFetch.ts`.
7. **Tests name maps and borders**: `basemaps.test.ts` picks the stacks by "has a Swiss and an Austrian map", walks
   three hand-drawn border boxes, and lists places per map; `packs.test.ts` freezes the stack's ids in order.
8. **Ids are irregular**: `kartverket-greyscale` (not `-grey`), `basemap-ortho` (not `basemap-at-ortho`). Saved
   views (`apps/app/src/views.ts`) and pack requests (`packBuild.ts`) hold these ids, and `RENAMED_BASEMAPS` already
   maps old ones.

Two findings that shape the plan:

- **Natural Earth's Norway reaches the South Atlantic.** `shapeBox(shape('no'))` is 54.46° S to 80.77° N, 9.12° W to
  33.64° E: the outline has Bouvet Island and Jan Mayen (119 rings). Bounds derived naively from the outline would
  ask MapLibre for Kartverket's tiles over half the globe. Derived boxes must come from the outline's rings, not
  its one box (decision E).
- **Auto already leaves a strip along the Austria–Italy border.** Of 17 803 places within 3 km of both outlines,
  4 385 get no national map (OpenTopoMap shows): the Austrian maps stop 1.5 km short of Austria, by design, and IGMI
  is white past Italy. Today's test skips that border on purpose. A contract test over every pair of neighbours
  must allow such a strip where both maps are blank past their border, and say so (decision H).

## The idea

Each map is one file, in a folder per country, like the adapters: `maps/italy/igmi.ts`, `maps/switzerland/swisstopo.ts`,
`maps/global/opentopomap.ts`. A map file says what the map is (name, attribution, terms), where it belongs
(a country and how far past or short of its border), how its tiles are reached, and which variants it has (topo,
grey, satellite, winter, a contour overlay). One registry lists the files **in the order they lie in Auto, top
first**. Everything else is derived from the registry:

- the providers the picker, the map and the packs read today (`BASEMAPS`, same shape, same ids);
- the Auto stacks: for each kind, every map with that variant, in registry order, over the kind's world map;
- grey where a map has none of its own (`saturation: -1` of its topo, as `bev-grey`, `ign-grey`, `igmi-grey` do now);
- overlays drawn over their map in Auto and by name (IGN's contour lines), never counted as filling;
- coverage and bounds from the outline, not hand boxes; `fills` from the footprint;
- the outlines the outline script writes, and the shapes `shapes.ts` knows;
- the relays and tile sets the Worker serves (`relays()`, `tilesets()` already walk the catalog);
- pack sizes (`packKb` in the map file), and MapView's number of layer slots (the longest stack).

Only the Worker (`services/edge/src/relay.ts`, `tilesets.ts`) and `apps/app/src/map/tileFetch.ts` know how each
access kind is fetched; `MapView.tsx` asks core one question (`directUrl`: can MapLibre fetch it itself?).

### Where it lives

In `packages/core/src/maps/`, not a new package. A map file is data: an upstream address is a provider's URL, not an
upstream field name, and it does no fetch and touches no DOM, so core's rule holds (today's `basemaps.ts` already
sits in core with the same URLs). `mapStack.ts`, `packs.ts` and `tileSources.ts` in core read the catalog, and the
Worker reads `relays()` from core; a separate `@whitelark/maps` package would either have to take those along or have
core import it, which turns the dependency the wrong way round. Where this differs from `packages/adapters`: adapters
hold fetch code and need their own package; map files hold none. (Decision A.)

```
packages/core/src/maps/
  README.md            "Adding a map": the one page a contributor reads
  types.ts             MapSource, Variant, Overlay, Footprint, Terms
  index.ts             the registry: MAPS, in Auto's order, top first
  derive.ts            MAPS → BasemapProvider[] (the Auto stacks, grey, overlays, boxes, ids)
  countries.ts         the outlines maps may name: Natural Earth codes, extras, the box to keep
  global/opentopomap.ts  global/esri.ts  global/sentinel2.ts
  norway/kartverket.ts
  switzerland/swisstopo.ts
  austria/bev.ts  austria/basemap-at.ts
  france/ign.ts
  italy/igmi.ts
```

`basemaps.ts` stays as the public face (`BASEMAPS`, `BASEMAP_KINDS`, `basemap`, `basemapsFor`,
`RENAMED_BASEMAPS`), built by `derive.ts`; nothing that imports `@whitelark/core` changes.

## The interface

```ts
// packages/core/src/maps/types.ts
import type { BasemapKind } from '../basemaps';
import type { TileSource } from '../tileSources';

/**
 * How a map's tiles are reached: today's TileSource kinds, unchanged (decision C).
 *   direct  { url }                   the provider's own server, read by MapLibre (needs CORS)
 *   relay   { relay, upstream, key? } the provider's tiles through our Worker's /api/relay/<relay>
 *   tileset { tileset }               a tile set we build and host (/api/tilesets/<tileset>)
 *   archive { pmtiles }               a provider's PMTiles file, read by range (swisstopo, for packs)
 */
export type Tiles = TileSource;

/** Where a national map is drawn in Auto: a country's outline (countries.ts), grown by `growKm` (shrunk if < 0). */
export type Footprint = { country: string; growKm: number };

export type Terms = {
  /** The licence, as the provider names it: "CC BY 4.0", "Etalab 2.0", "swisstopo free geodata (OGD)". */
  licence: string;
  /** Where the terms were read, so the next person can read them again. */
  source: string;
  /** May its tiles be kept on a device in a pack (docs/PLAN-packs.md, decision B)? */
  packable: boolean;
  /** Anything a maintainer must know: "tile policy: light use, no bulk downloads", "development only". */
  note?: string;
};

/** A transparent layer drawn over one variant: IGN's contour lines, swisstopo's ski routes. */
export type Overlay = {
  name: string;
  tiles: Tiles;
  /** Drawn in Auto too, over this map's part of the stack and kept to its footprint (IGN's contours); default: by name only. */
  inAuto?: boolean;
};

/** One layer of a map: its topo, grey, satellite or winter edition. */
export type Variant = {
  tiles: Tiles;
  /** Where a pack reads the tiles instead (swisstopo's own archive, as its terms ask). */
  packTiles?: Tiles;
  /** Draw our hillshade over it (maps without relief of their own). Default: the map's. */
  hillshade?: boolean;
  /** The footprint, when this variant's differs (basemap.at's orthophoto: 404 past Austria, so drawn to the border). */
  footprint?: Footprint;
  over?: Overlay[];
  /** In packs, when it differs from the map's terms (swisstopo's winter map: web tiles only). */
  packable?: boolean;
  /** Pack bytes per tile, KB at z ≤ 12, 13, 14, ≥ 15 (packs.ts); default 30 each. */
  packKb?: [number, number, number, number];
  /** For the picker's tooltip; default from the map's note and the variant. */
  note?: string;
};

export type MapSource = {
  /** The map's id: its topo variant's id; the others get `-grey`, `-ortho`, `-winter` (decision G). */
  id: string;
  /** In the picker under each kind: the source's name ("IGMI"). */
  name: string;
  /** Credit, drawn on the map and in the settings. */
  attribution: string;
  terms: Terms;
  /** A national map: kept to its country in Auto. A world map (OpenTopoMap, Esri): the kind's base in Auto. */
  footprint: Footprint | 'world';
  /** Draw our hillshade over its variants unless a variant says otherwise. */
  hillshade: boolean;
  variants: Partial<Record<BasemapKind, Variant>>;
  /**
   * Grey without a grey variant: its topo drawn at saturation −1 (the default, as BEV, IGN and IGMI today), or
   * left out of grey. Ignored when `variants.grey` is given.
   */
  grey?: 'desaturate' | 'none';
  /** Other maps of the same country under it where it has no tiles (BEV over basemap.at below zoom 8). */
  under?: string[];
  /** What it is, in a line: the picker's tooltip. */
  note: string;
};
```

```ts
// packages/core/src/maps/index.ts
/** Every map, in the order they lie in Auto: the first is on top where two meet (docs/PLAN-maps.md). */
export const MAPS: MapSource[] = [
  kartverket,
  swisstopo, // above its neighbours: it draws them as fully as Switzerland
  ign, // above IGMI: takes the slivers between France's and Italy's outlines
  igmi,
  bev,
  basemapAt, // under BEV, where BEV has no tiles
  opentopomap, // world maps last: the base of their kind
  esri,
  sentinel2,
];
```

```ts
// packages/core/src/maps/countries.ts
/** The outlines footprints may name, from Natural Earth (scripts/outlines.ts writes them for every country here). */
export const COUNTRY_OUTLINES: Record<string, { name: string; naturalEarth: string[]; keep?: Box }> = {
  no: { name: 'Norway', naturalEarth: ['NOR'] },
  se: { name: 'Sweden', naturalEarth: ['SWE'] },
  ch: { name: 'Switzerland', naturalEarth: ['CHE', 'LIE'] }, // Liechtenstein: swisstopo draws it, its sources cover it
  at: { name: 'Austria', naturalEarth: ['AUT'] },
  fr: { name: 'France', naturalEarth: ['FRA', 'MCO'], keep: [-6, 41, 10, 52] }, // Europe and Corsica, not overseas
  it: { name: 'Italy', naturalEarth: ['ITA', 'SMR', 'VAT'] },
};
```

`countries.ts` is about outlines, not about which countries `countryAt` puts places in: that stays `COUNTRY_NAMES` in
`shapes.ts`, a sources matter (France is one, Italy not yet). `shapes.ts` builds its `OTHER_SHAPES` from the outlines
here that are not countries, so a new map's country is a shape without touching `shapes.ts`.

## Worked example: IGMI and swisstopo

```ts
// packages/core/src/maps/italy/igmi.ts
// Italy's topo map from IGMI, the national survey ("Bart on Let", from its national database DBSN): contour lines,
// rock, spot heights, paths (docs/PLAN-italy.md, F). A faint IGM logo is stamped on each tile. IGMI sends no CORS
// header, so its tiles come through our Worker, cached at the edge. `key=4243` is the layer's number in IGMI's public
// WMTS template, the same for everyone, not a secret. Past Italy its tiles are white: kept to Italy's outline.
import type { MapSource } from '../types';

export const igmi: MapSource = {
  id: 'igmi',
  name: 'IGMI',
  attribution: '© IGM (CC BY 4.0)',
  terms: {
    licence: 'CC BY 4.0',
    source: 'IGMI, "Dati di elevato valore"',
    packable: true, // commercial use allowed
  },
  footprint: { country: 'it', growKm: 0 },
  hillshade: true,
  variants: {
    topo: {
      tiles: {
        relay: 'igmi',
        upstream: 'https://igmi.esercito.difesa.it/porta-magna/wmts/xyz/?iz={z}&ix={x}&iy={y}&key=4243',
        tileSize: 256,
        minzoom: 2,
        maxzoom: 16,
      },
      packKb: [105, 110, 100, 75],
    },
  },
  // grey: its topo at saturation −1 (the default)
  note: "Italy's map from IGMI, the national survey",
};
```

That one file stands for today's `IGMI_TILES`, `ITALIAN_FOOTPRINT`, `ITALY`, the `igmi` and `igmi-grey` entries, the
two lines in the Auto stacks, `TILE_KB.igmi`, and the `OTHER_SHAPES` line.

```ts
// packages/core/src/maps/switzerland/swisstopo.ts
// Switzerland's national maps from swisstopo (free geodata, OGD). They draw the neighbours as fully as Switzerland,
// so swisstopo lies above them in Auto (index.ts) and takes the first 2 km past the border: that meets the Austrian
// maps (1.5 km short of Austria's border) and covers the slivers between two outlines and Natural Earth's errors
// (its Liechtenstein lacks the north: Ruggell, Schellenberg and Mauren are in Austria by its outline). Relief drawn in.
// Its tiles reach further (5.1–11.5° E, 45.4–48.2° N); drawn that far, its edge with OpenTopoMap ran through
// Innsbruck, so it is kept to Switzerland's box by name too.
import type { MapSource } from '../types';

const wmts = (layer: string, ext = 'jpeg') =>
  `https://wmts.geo.admin.ch/1.0.0/ch.${layer.includes('karto') ? '' : 'swisstopo.'}${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
/** The same maps as one PMTiles file each, from swisstopo's download service: what its terms ask packs to read. */
const archive = (layer: string) =>
  `https://data.geo.admin.ch/ch.swisstopo.${layer}/${layer}/ch.swisstopo.${layer}_3857_0.5.pmtiles`;
const grid = { tileSize: 256, maxzoom: 18 };

export const swisstopo: MapSource = {
  id: 'swisstopo',
  name: 'swisstopo',
  attribution: '© swisstopo',
  terms: { licence: 'swisstopo free geodata (OGD)', source: 'swisstopo terms of use', packable: true },
  footprint: { country: 'ch', growKm: 2 },
  hillshade: false,
  variants: {
    topo: {
      tiles: { url: wmts('pixelkarte-farbe'), ...grid },
      packTiles: { pmtiles: archive('pixelkarte-farbe'), ...grid },
      packKb: [20, 27, 29, 30],
    },
    grey: {
      tiles: { url: wmts('pixelkarte-grau'), ...grid },
      packTiles: { pmtiles: archive('pixelkarte-grau'), ...grid },
      packKb: [20, 27, 29, 31],
    },
    // The winter edition (snow-covered look, cable cars and lifts) with the ski and snowshoe routes swisstopo publishes
    // with the Swiss Alpine Club SAC. Online only: offline it exists as 1:25 000 sheets in the Swiss grid and the
    // routes as a GeoPackage, not as web tiles.
    winter: {
      tiles: { url: wmts('pixelkarte-farbe-winter'), ...grid },
      packable: false,
      over: [
        {
          name: 'Snowshoe routes',
          tiles: { url: wmts('swisstopo-karto.schneeschuhrouten', 'png'), tileSize: 256, maxzoom: 17 },
        },
        { name: 'Ski routes', tiles: { url: wmts('swisstopo-karto.skitouren', 'png'), tileSize: 256, maxzoom: 17 } },
      ],
      note: "Switzerland's winter map, with ski routes (blue dashes) and snowshoe routes (green). Online only",
    },
  },
  note: "Switzerland's topo map",
};
```

This stands for today's `swisstopo()`, `swisstopoArchive()`, `SWISSTOPO_TILES`, `SWISS_FOOTPRINT`, the entries
`swisstopo`, `swisstopo-grey`, `swisstopo-winter`, their lines in the Auto stacks, and two `TILE_KB` lines. (The
`terms.licence` and `source` strings above are to be checked against swisstopo's page when the file is written; the
catalog today records only `packable`.)

IGN shows the overlay: `variants.topo.over: [{ name: 'Contour lines', tiles: …, inAuto: true }]` replaces both
`ign`'s own `over` and the `ign-contours` entry; in Auto the derived stack puts the contours right above IGN's layer,
kept to IGN's footprint, and they never fill (the rule `layerOnly` carries today, now `fillTest` skips overlays).

## How the rest is derived

| Today, by hand                                                       | Derived from                                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `topo`, `grey`, `satellite` stacks' `under` lists                    | `MAPS` in order, reversed (bottom first): the kind's world map at `saturation` −0.5 (topo) or −1 (grey), then each national map with that variant |
| `bev-grey`, `ign-grey`, `igmi-grey`                                  | `grey: 'desaturate'` (the default): an entry with no tiles, its topo at −1 under its overlays, over the world map at −1                           |
| `ign-contours` (`layerOnly`)                                         | `Overlay.inAuto`; the derived stack layer carries a flag that `fillTest` and the picker read                                                      |
| `coverage`, `bounds` (hand boxes)                                    | The footprint's outline: coverage the boxes of its rings, grown by `growKm`; bounds the box of those boxes (decision E)                           |
| `fills: 'no'` …                                                      | The footprint's country, for a `direct` or `archive` map; none from our own API (as `fromOurApi` today) or for an overlay                         |
| Each single map's `under: [{ id: 'opentopomap', saturation: -0.5 }]` | The kind's world map, then the map's own `under` (BEV: basemap.at)                                                                                |
| `scripts/outlines.ts` `COUNTRIES`, `FINE`, `KEEP`                    | `countries.ts`; the fine tolerance for every country a map's footprint names (they all meet a neighbour's map in Auto)                            |
| `shapes.ts` `OTHER_SHAPES`                                           | `countries.ts` minus `COUNTRY_NAMES`                                                                                                              |
| `packs.ts` `TILE_KB`                                                 | `Variant.packKb` (`terrain` stays in `packs.ts`)                                                                                                  |
| `MapView.tsx` `BASE_LAYERS` (8 slots)                                | The longest derived stack (`maxStackLength()` from core)                                                                                          |
| `MapView.tsx` `isTileset \|\| isArchive \|\| isRelay`                | `directUrl(tiles)` in `tileSources.ts`: the address MapLibre may fetch itself, or none                                                            |
| The stacks' notes ("Kartverket in Norway, …")                        | Joined from the maps' names and countries                                                                                                         |

Winter: only swisstopo has a winter map today, and there is no winter Auto. Derivation makes an Auto per kind only
where two or more maps have that variant, so nothing changes until a second winter map comes (decision F).

## What a new map costs afterwards

| A new map …                                                                       | Files                                                                                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| in a country we have an outline for (a second Austrian map), existing access kind | `maps/<country>/<map>.ts` (new), one line in `maps/index.ts`, the release note: **3**                                     |
| in a new country, existing access kind (Germany's BKG, Slovenia's GURS)           | the same, plus one line in `countries.ts` and the regenerated `outlines.ts` (run the script with the country's id): **5** |
| that needs a new access kind (as relay was)                                       | the above, plus `tileSources.ts` (the type, `directUrl`), `tileFetch.ts`, and the Worker's route and test, once           |
| that moves a neighbour's border                                                   | the neighbour's file too (its `growKm`), as Italy changed swisstopo's and IGN's                                           |

No test file and no MapView change: the contract test (decision H) runs over every map in `MAPS`, and a failure says
which map and place. The app's README describes how Auto is put together and points at `maps/`, instead of listing
the maps in prose (`apps/app/README.md` lines 180–200 today), so it doesn't change per map either (decision I).

## SCAN 25, with a key

IGN's 1:25 000 hiking map is on the Géoplateforme's private WMTS (`data.geopf.fr/private/wmts`), which answers 401
without a key; whether a free key may serve a free public app, and whether tiles may be kept offline, is still open
(`docs/PLAN-france.md`, question 1). If the answer is yes, it fits as a relay with a key, and the app never holds the
key (AGENTS.md: keyed sources only through our servers):

```ts
// in maps/france/ign.ts, a second map of France (or a variant, decision J)
export const ignScan25: MapSource = {
  id: 'ign-scan25',
  name: 'IGN SCAN 25',
  attribution: '© IGN, SCAN 25',
  terms: { licence: 'to read', source: 'cartes.gouv.fr', packable: false },
  footprint: { country: 'fr', growKm: 1 },
  hillshade: false,
  variants: {
    topo: {
      tiles: {
        relay: 'ign-scan25',
        upstream:
          'https://data.geopf.fr/private/wmts?SERVICE=WMTS&REQUEST=GetTile&…&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
        key: { secret: 'IGN_KEY', param: 'apikey' },
        tileSize: 256,
        maxzoom: 16,
      },
    },
  },
  note: "France's 1:25 000 hiking map from IGN",
};
```

- `RelayTiles` gains `key?: { secret: string; param: string }`: the name of a Worker secret and the query parameter
  it goes in. The catalog names the secret, never holds it.
- `relay.ts` adds `param=<env[secret]>` to the upstream address. `Env` in `services/edge/src/http.ts` becomes
  `S3Env & { WIND_ORIGIN?, SEARCH_CONTACT? } & Record<string, string | undefined>` for relay keys, or the relay keys
  are read as `env[secret]` with a check that the name starts `RELAY_` (decision K). Set with `wrangler secret put`,
  and in `infra/.env` for the local stack; `infra/README.md` says which maps need which secret.
- Without the secret the Worker answers 404 for that relay, as for any tile it has not got. A relayed map never counts
  as filling (`fromOurApi`), so the map under it shows: a self-hosted stack without the key gets Plan IGN in Auto and
  loses nothing. By name the picker would still offer it; the Worker could list its live relays
  (`/api/relay/` → names) so the app hides the ones without a key (open question 2).
- The parameter name (`apikey` here) is a guess, not read from the Géoplateforme's documentation: to check against
  a real key before building. If it wants a header instead, `key` gets a `header` form beside `param`.
- The key and Cloudflare's cache: the cache key is our own address (`/api/relay/ign-scan25/z/x/y`), so the key never
  appears in it.

## Changes on confirming (2026-12-20)

What was built differs from the proposal where the user decided otherwise; `packages/core/src/maps/types.ts` and its
README are the reference, the sketches above are kept as written.

- **Maps are classes, made with the server's keys.** `MapClass = new (keys: MapKeys) => MapSource`; `createMaps(keys)`
  makes them all. The Worker passes its `MAP_KEY_<NAME>` secrets as `{ <name>: value }` (`mapKeys` in
  `services/edge/src/relay.ts`), so a keyed map puts its key in its own `upstream` and only the Worker's copy has it.
  This replaces K's `RelayTiles.key` and `RELAY_` names. (Lantmäteriet for Sweden would come the same way.)
- **Each country's folder defines its outline** (`maps/<country>/outline.ts`: Natural Earth's codes, tolerance, the
  box to keep), and a map names its outline object, not a country id: `outline: ITALY`, `growKm: 0`. This replaces
  `countries.ts`. `shapes.ts` and the outline script read the outlines from `maps/outlines.ts`; Sweden has an outline
  folder with no map yet.
- **More metadata per map**: `provider` (name, URL), `terms.licence` (name, URL), `terms.source`, `terms.note`. The
  settings list each map with its provider, licence and credit.
- **E, simpler**: coverage and bounds are the box of the outline (grown with the map). Norway's outline keeps only
  the rings inside a box (as France's), which drops Bouvet Island; Jan Mayen and Svalbard stay.
- **H, the rule refined**: a pair is skipped only where neither map grows past its border and one stops short of it
  (Austria and Italy); two maps that stop at their borders must still cover the slivers. Checked by setting IGN's
  `growKm` to 0 and swisstopo's to −1: the test fails at the border where it should.
- **Named `MapSource`**, not `MapDef`: one map from one provider, with its editions (one provider may have several,
  as IGN would with SCAN 25). `BasemapProvider` (the picker's entries made from them) keeps its name.
- **A confirmed**, in core. A self-registering pattern (maps registering themselves, so core needn't list them) is
  left for later.

## Decisions (confirmed 2026-12-20, with the changes above)

- **A. Where it lives.** `packages/core/src/maps/`, one file per map in a folder per country, a registry in
  `maps/index.ts`. Not a new package: map files are data, and core's map logic and the Worker read them. (The brief
  allowed either; I'd differ from a new package for the reason in "Where it lives".)
- **B. The registry's order is Auto's order**, top first, one list for every kind. No priority numbers. A map that
  should be on top in one kind and below in another is not a case today; if it comes, a variant may override.
- **C. Access kinds stay as they are** (`ProviderTiles`, `RelayTiles`, `TilesetTiles`, `ArchiveTiles`, told apart
  by their field), with `direct` the name in docs for `ProviderTiles`. Retagging them as `{ kind: 'direct' | … }`
  would touch `tileFetch.ts`, `relay.ts`, `tilesets.ts` and every test for no gain. One new helper, `directUrl`,
  takes the question out of `MapView.tsx`.
- **D. Variants are parts of one map**: topo, grey, satellite, winter, each with its own tiles and optional
  footprint, packability and overlays. A map without a grey variant is greyed by `saturation: -1` unless it says
  `grey: 'none'`.
- **E. Coverage and bounds come from the outline's rings**, grown by the footprint's `growKm`: coverage the ring boxes
  (so Bouvet Island is a small box of its own, not a reason to cover the Atlantic), bounds the box around them. For
  Kartverket that box is still the world's south to Svalbard; so bounds are only set where the ring boxes lie within
  one 30° box, else left out, as Kartverket has none today. World maps have neither.
- **F. An Auto stack for a kind only where two or more maps have that variant.** Today: Topo, Grey, Satellite, as
  now; Winter comes when a second winter map does.
- **G. Ids by rule**: a map's topo is its id, the others `<id>-grey`, `<id>-ortho`, `<id>-winter`; the Auto stacks
  keep `topo`, `grey`, `satellite`. Two ids change: `kartverket-greyscale` → `kartverket-grey`, `basemap-ortho` →
  `basemap-at-ortho`, both added to `RENAMED_BASEMAPS` so saved views and pack requests still load.
- **H. One contract test over every map** (`maps.test.ts`), with no map's name in it:
  - each map's file is in `MAPS`, ids are unique, every variant has tiles with `{z}`, `{x}`, `{y}` (or a relay or
    tile set name that passes the name check), `terms.licence` and `terms.source` set, `packKb` set when packable (Sentinel-2 is packable and has the default today: to measure);
  - every footprint's country has an outline (else: "run `npx tsx scripts/outlines.ts <file> <id>`");
  - for every pair of national maps in a stack whose outlines come within 3 km of each other, a walk every 300 m
    along that border (near the vertices of one outline that lie within 3 km of the other, so it stays fast: a scratch
    walk over the whole Austria–Italy box took 4 s): some national map draws each place, unless both footprints are shrunk or
    exact (`growKm <= 0`, both blank past their border), where a strip no wider than the larger shrink may go to the
    world map (Austria–Italy today);
  - each derived stack fits MapView's slots (`maxStackLength()`), and a frozen copy of today's `stackLayers` for every
    provider (step 1) matches until the migration is done.
    Places that pin a choice ("Courmayeur is IGMI's") stay in `basemaps.test.ts` as checks of the borders we chose; a
    new map does not have to add any.
- **I. Docs don't list maps.** `maps/README.md` is the guide ("Adding a map": the file, the order, the outline, the
  terms to read, the release note); `apps/app/README.md` says how Auto is put together and points there. The front
  README's table of data per country names a country's map when the country comes, as for every source: per country,
  not per map. The settings' credits already read `BASEMAPS`.
- **J. SCAN 25 as a map of its own** (`ign-scan25`), not a variant of `ign`: it has its own terms, key and
  packability, and a user may want either. In Auto it would lie above Plan IGN in France, where its relay answers.
- **K. Relay keys**: `RelayTiles.key = { secret, param }`; the secret's name must start `RELAY_` (`RELAY_IGN_KEY`), so
  the Worker reads only those for relays and a map file can't name the bucket's secrets.

## Steps

Each step leaves the app as it is to a user; the frozen copy of the stacks (step 1) proves it until step 5 changes
anything on purpose.

1. **Lock today's behaviour.** A test that writes every provider's `stackLayers` (ids, roles, saturation, bounds,
   footprint, fills) and checks them against a saved copy, as `footprints.test.ts` did for the sources. The contract
   test (H) over today's `BASEMAPS`, with the border walk generalised; the hand border boxes in `basemaps.test.ts`
   go. `directUrl` in core, used by `MapView.tsx`; `BASE_LAYERS` from `maxStackLength()`.
2. **Types and map files.** `maps/types.ts`, the nine files, `maps/index.ts`, `derive.ts` making the single maps'
   entries; `basemaps.ts` keeps the hand Auto stacks for now and takes the rest from `derive.ts`. The frozen copy
   matches. `TILE_KB` reads `packKb`.
3. **Derived Auto stacks and greys.** `derive.ts` makes `topo`, `grey`, `satellite` and the `*-grey` stacks from the
   order; the hand lists and the `ign-contours` entry go (its layer comes from the overlay, same id kept for the
   frozen copy). The frozen copy matches, apart from the stack notes.
4. **Outlines from the registry.** `countries.ts`; the outline script reads it (the fine tolerance for every
   footprint country), `shapes.ts` builds `OTHER_SHAPES` from it. Rerun for every country and check the output is
   the same as the committed `outlines.ts` (the script header says Norway's and Sweden's came from an older Natural
   Earth download: rerun only the others if theirs differ).
5. **Derived boxes and ids.** Coverage and bounds from the rings (E); the hand boxes go. The frozen copy changes here
   by the small differences between hand boxes and outlines (≤ 0.1°): reviewed, then saved anew. The two renames (G)
   with `RENAMED_BASEMAPS`; checked in the browser: a saved view on `kartverket-greyscale` opens on Kartverket grey.
6. **Docs.** `maps/README.md`; `apps/app/README.md` and `AGENTS.md`'s table point at it; `packages/adapters/README.md`
   links to it from "Adding a data source".
7. **Later, when IGN's terms are known: SCAN 25** (J, K): `key` on `RelayTiles`, the Worker reads it, the map file,
   `infra/README.md`.

Steps 1 to 6 done together (2026-12-20), not one by one. Step 7 waits for IGN's terms.

## Open questions

1. **Live checks.** A unit test can't fetch tiles. A script (`pnpm maps:check`) could fetch one tile per variant at
   a place in its country and check it is an image, and that a `direct` map sends a CORS header (the check that
   would have caught IGMI). Run by hand before a release, or on a schedule in CI (it would fail when a provider is
   down)?
2. **Keyed maps without their key.** Should the picker hide a relayed map whose key the Worker hasn't got (the Worker
   lists its live relays), or show it and let OpenTopoMap show through?
3. **Countries' order in `countryAt` and the registry's order** are separate lists, on purpose (sources vs maps). Fine
   to keep them apart?
4. **Sea and lakes.** Coverage from ring boxes still includes sea inside each box (the picker offers Kartverket over
   the North Sea near Norway, as today). Good enough?
