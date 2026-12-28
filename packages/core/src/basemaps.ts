// The base maps as the picker, the map and the packs read them: each map's editions and the Auto stacks ("Topo",
// "Topo grey", "Satellite": each country's own map where it has one, over a map for everywhere else), all made from
// the maps in maps/ (one file per map, docs/PLAN-maps.md). The picker shows the entries whose coverage meets the map
// view; the map engine reads `tiles`; a single map can still be picked by name.
import type { BBox } from './domain';
import { deriveBasemaps, PAPER_TOPO } from './maps/derive';
import { MAPS } from './maps/index';
import type { MapSource } from './maps/types';
import type { TileSource } from './tileSources';

export type BasemapKind = 'topo' | 'grey' | 'winter' | 'satellite';

/** The maps to choose from: each an Auto stack, by its id. A single map can't be picked for now (docs/PLAN-one-menu.md). */
export const BASEMAP_KINDS: { id: 'topo' | 'satellite'; name: string; note: string }[] = [
  { id: 'topo', name: 'Topo', note: 'A topographic map: the national map where there is one' },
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
   * drawn) calms a map's colours to match the ones above. `everyZoom`: its `drawnTo` (tileSources.ts) doesn't count.
   */
  under?: { id: string; saturation?: number; everyZoom?: true }[];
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
  /** Transparent layers drawn on top, in order: route networks (the winter map's ski and snowshoe routes). */
  over?: { name: string; tiles: TileSource }[];
  note?: string;
  /** Pack bytes per tile, KB at zoom 12 and coarser, 13, 14, 15 and finer (packs.ts). */
  packKb?: [number, number, number, number];
  /** The map this is an edition of; none for an Auto stack. */
  map?: MapSource;
};

/** The picker's entries, made from the maps (maps/index.ts): one file per map, nothing here per map. */
export const BASEMAPS: BasemapProvider[] = deriveBasemaps(MAPS);

export const DEFAULT_BASEMAP = 'topo';

/** The map a view shows: its base map, as the paper maps where the view prefers those. */
export const preferred = (id: string, paper: boolean) => (paper && id === 'topo' ? PAPER_TOPO : id);

/**
 * Ids saved by older versions. Kartverket's map was "Topo" ("kartverket-topo"), now the national maps everywhere.
 * Kartverket's grey was "kartverket-greyscale" and basemap.at's orthophoto "basemap-ortho", before every edition's id
 * followed its map's (maps/derive.ts). France's was Plan IGN ("ign"), now our own drawing. The oldest "kartverket-grey"
 * (then Topo grey) is Kartverket's grey again.
 */
export const RENAMED_BASEMAPS: Record<string, string> = {
  'kartverket-topo': 'topo',
  'kartverket-greyscale': 'kartverket-grey',
  'basemap-ortho': 'basemap-at-ortho',
  ign: 'ign-topo',
  'ign-grey': 'ign-topo-grey',
};

/** The most layers any base map draws under and over its own: MapView makes that many. */
export const MAX_UNDER = Math.max(...BASEMAPS.map((p) => p.under?.length ?? 0));
export const MAX_OVER = Math.max(...BASEMAPS.map((p) => p.over?.length ?? 0));

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/** Providers usable for an area: covering it, and not waiting for a key. */
export const basemapsFor = (area: BBox) => BASEMAPS.filter((p) => p.coverage.some((c) => meets(c, area)));

export const basemap = (id: string) =>
  BASEMAPS.find((p) => p.id === (RENAMED_BASEMAPS[id] ?? id)) ?? BASEMAPS.find((p) => p.id === DEFAULT_BASEMAP)!;
