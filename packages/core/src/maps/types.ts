// A base map, as one file defines it (docs/PLAN-maps.md): who makes it, its terms, the country it maps and how its
// tiles are reached, with its editions (topo, grey, satellite, winter) as parts of the one map. derive.ts makes the
// picker's entries and the Auto stacks from the registry (index.ts); nothing else needs to know a map by name.
import type { BasemapKind } from '../basemaps';
import type { TileSource } from '../tileSources';
import type { Outline } from './outline';

/**
 * Keys a map may need, by name, from the server's secrets: the Worker passes its `MAP_KEY_<NAME>` secrets as
 * `{ <name>: value }` (lower case). The app has none: a keyed map reaches its tiles through the Worker (`relay`).
 */
export type MapKeys = Readonly<Record<string, string | undefined>>;

export type Provider = {
  /** Who makes the map: "IGMI (Istituto Geografico Militare)". */
  name: string;
  url: string;
};

export type Licence = {
  /** As the provider names it: "CC BY 4.0", "Licence Ouverte (Etalab 2.0)". */
  name: string;
  url?: string;
};

export type Terms = {
  licence: Licence;
  /** Where the terms were read, so the next person can read them again. */
  source: string;
  /** May its tiles be kept on a device in an offline pack (docs/PLAN-packs.md, decision B)? */
  packable: boolean;
  /** What else a maintainer must know: "light use, no bulk downloads", "development only". */
  note?: string;
};

/** A transparent layer over one edition: IGN's contour lines, swisstopo's ski routes. */
export type Overlay = {
  /** Its part of the map's id (`ign` + `contours` → `ign-contours`); needed when drawn in Auto. */
  id?: string;
  name: string;
  tiles: TileSource;
  attribution?: string;
  /** Drawn in Auto too, right over its map and kept to the same footprint; else only with the map picked by name. */
  inAuto?: boolean;
};

/** One edition of a map: its topo, grey, satellite or winter map. */
export type Variant = {
  tiles: TileSource;
  /** Where a pack reads the tiles instead (swisstopo's own archive, as its terms ask). */
  packTiles?: TileSource;
  /** In the picker; default: the map's name and the kind ("IGN grey", "IGN orthophoto"). */
  name?: string;
  note?: string;
  attribution?: string;
  /** Draw our hillshade over it; default: the map's (never over imagery). */
  hillshade?: boolean;
  /** In offline packs, when it differs from the map's terms (swisstopo's winter map: web tiles only). */
  packable?: boolean;
  /** Pack bytes per tile, KB at zoom 12 and coarser, 13, 14, 15 and finer (packs.ts); default 30. */
  packKb?: [number, number, number, number];
  over?: Overlay[];
  /** `false`: drawn wherever it has tiles, in Auto too (basemap.at's orthophoto, 404 past Austria). */
  cut?: false;
};

/** A grey edition without tiles of its own: the topo map drawn at saturation −1 (BEV, IGN, IGMI). */
export type Desaturated = { desaturate: true; note?: string };

export interface MapSource {
  /** Its topo edition's id (or its only edition's); the others get `-grey`, `-ortho`, `-winter`. Saved in views. */
  readonly id: string;
  /** In the picker, under each kind: the source's name. */
  readonly name: string;
  readonly provider: Provider;
  /** Credit, on the map and in the settings. */
  readonly attribution: string;
  readonly terms: Terms;
  /** The country it maps; none for a map of the whole world. Coverage, bounds and the footprint come from it. */
  readonly outline?: Outline;
  /**
   * In Auto, drawn inside its outline grown by this many km (shrunk, when negative); where two maps meet, the one
   * higher in the registry is on top. None: drawn wherever it has tiles (Kartverket's are empty past Norway).
   */
  readonly growKm?: number;
  /** The kinds whose Auto stack lies on this world map (OpenTopoMap under the topo maps, Esri under the imagery). */
  readonly baseFor?: BasemapKind[];
  /** Draw our hillshade over its editions (maps without relief of their own). */
  readonly hillshade: boolean;
  /** Its editions. A national map without a grey one gets its topo desaturated. */
  readonly variants: {
    topo?: Variant;
    grey?: Variant | Desaturated;
    satellite?: Variant;
    winter?: Variant;
  };
  /** Other maps of its country drawn under it where it has no tiles (BEV: basemap.at, which has every zoom). */
  readonly under?: string[];
  /** What it is, in a line: the picker's tooltip. */
  readonly note: string;
}

/** A map file's export: made with the server's keys (the app passes none). */
export type MapSourceClass = new (keys: MapKeys) => MapSource;
