// The base maps as the picker, the map and the packs read them: each map's editions and the Auto stacks ("Topo",
// "Topo grey", "Satellite": each country's own map where it has one, over a map for everywhere else), all made from
// the maps in maps/ (one file per map, docs/PLAN-maps.md). The picker shows the entries whose coverage meets the map
// view; the map engine reads `tiles`; a single map can still be picked by name.
import type { BBox } from './domain';
import { deriveBasemaps } from './maps/derive';
import { MAP_SOURCES } from './maps/index';
import type { MapSource } from './maps/types';
import type { TileSource } from './tileSources';

export type BasemapKind = 'topo' | 'grey' | 'winter' | 'satellite';

/** The picker's main choice, in its order; each kind's maps follow, by source (the first is the kind's default). */
export const BASEMAP_KINDS: { id: BasemapKind; name: string; note: string }[] = [
  { id: 'topo', name: 'Topo', note: 'A topographic map: the national map where there is one' },
  { id: 'grey', name: 'Grey', note: 'A topographic map in greyscale: weather colours stand out' },
  { id: 'winter', name: 'Winter', note: 'A winter map, with ski and snowshoe routes' },
  { id: 'satellite', name: 'Satellite', note: 'Imagery' },
];

export type BasemapProvider = {
  id: string;
  name: string;
  /** In the picker under its kind: the source's name ("Kartverket"), or "Auto" for a stack of national maps. */
  label: string;
  kind: BasemapKind;
  /** Where it has data. The picker hides providers that don't cover the area. */
  coverage: BBox[];
  /** Where the tiles exist: none are asked for outside it. */
  bounds?: BBox;
  /** None for a stack: its maps are in `under`. A provider's tiles, or one of our prebuilt sets (tileSources.ts). */
  tiles?: TileSource;
  attribution: string;
  /** Draw our hillshade on top (topo maps without their own relief). Off for imagery. */
  hillshade: boolean;
  /**
   * May go in an offline pack: its terms allow tiles kept on a device, and we may fetch a box of them
   * (docs/PLAN-packs.md, decision B). OpenTopoMap's terms forbid bulk downloads; Esri's imagery is for development
   * only. A stack (Auto) is packable when some of its maps are; a pack keeps only those.
   */
  packable: boolean;
  /** Where a pack reads the map's tiles, when not from `tiles`: swisstopo's own archive, as its terms ask. */
  packTiles?: TileSource;
  /**
   * Maps drawn underneath, bottom first, showing where the ones above are empty: Kartverket's tiles are empty outside
   * Norway, swisstopo's outside a box around Switzerland, so an open map fills the rest. `saturation` (−1 grey … 0 as
   * drawn) calms a map's colours to match the ones above.
   */
  under?: { id: string; saturation?: number }[];
  /** The shape (shapes.ts) whose whole land the map fills: a map underneath it is skipped there (no download). */
  fills?: string;
  /**
   * The map's footprint in a stack of national maps (Auto, as one of its `under`; docs/PLAN-footprints.md): it is
   * drawn inside this shape (a country, shapes.ts), grown by `growKm` (shrunk, when negative). Picked by name, a map is drawn wherever it has tiles. Where two
   * countries meet, the favoured map lies above and is grown past its border, the other below it, so no place between
   * them is left to neither (a test in basemaps.test.ts walks the border). A map whose tiles are blank past its border
   * is shrunk. Shrink less than MapView's FILL_MARGIN_KM (3 km), or a map underneath is skipped where this one isn't.
   */
  footprint?: { shape: string; growKm: number };
  /** Only a layer of other maps (IGN's contour lines over Plan IGN): not offered on its own in the picker. */
  layerOnly?: boolean;
  /** Transparent layers drawn on top, in order: route networks (the winter map's ski and snowshoe routes). */
  over?: { name: string; tiles: TileSource }[];
  note?: string;
  /** Pack bytes per tile, KB at zoom 12 and coarser, 13, 14, 15 and finer (packs.ts). */
  packKb?: [number, number, number, number];
  /** The map this is an edition of; none for an Auto stack. */
  map?: MapSource;
};

/** The picker's entries, made from the maps (maps/index.ts): one file per map, nothing here per map. */
export const BASEMAPS: BasemapProvider[] = deriveBasemaps(MAP_SOURCES);

export const DEFAULT_BASEMAP = 'topo';

/**
 * Ids saved by older versions. Kartverket's map was "Topo" ("kartverket-topo"), now the national maps everywhere.
 * Kartverket's grey was "kartverket-greyscale" and basemap.at's orthophoto "basemap-ortho", before every edition's id
 * followed its map's (maps/derive.ts). The oldest "kartverket-grey" (then Topo grey) is Kartverket's grey again.
 */
export const RENAMED_BASEMAPS: Record<string, string> = {
  'kartverket-topo': 'topo',
  'kartverket-greyscale': 'kartverket-grey',
  'basemap-ortho': 'basemap-at-ortho',
};

/** The most layers any base map draws under and over its own: MapView makes that many. */
export const MAX_UNDER = Math.max(...BASEMAPS.map((p) => p.under?.length ?? 0));
export const MAX_OVER = Math.max(...BASEMAPS.map((p) => p.over?.length ?? 0));

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/** Providers usable for an area: covering it, and not waiting for a key. */
export const basemapsFor = (area: BBox) =>
  BASEMAPS.filter((p) => !p.layerOnly && p.coverage.some((c) => meets(c, area)));

export const basemap = (id: string) =>
  BASEMAPS.find((p) => p.id === (RENAMED_BASEMAPS[id] ?? id)) ?? BASEMAPS.find((p) => p.id === DEFAULT_BASEMAP)!;
