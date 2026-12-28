// A base map as the layers it is drawn from, and which of them draw a given map tile (docs/PLAN-packs.md). One rule for
// the map online (apps/app/src/map/MapView.tsx asks it for each tile it loads) and for offline packs (packs.ts: the
// tiles a pack keeps are the tiles the map shows). It knows nothing of providers: each layer is a TileSource, and the
// code that fetches tiles (apps/app/src/map/tileFetch.ts) knows where each kind comes from.
import { BASEMAPS, basemap, type BasemapProvider } from './basemaps';
import type { BBox } from './domain';
import { boxAgainstShape, boxInShape, shape, shapeBox, type Shape } from './shapes';
import { fromOurApi, isTileset, type TilesetTiles, type TileSource } from './tileSources';

/** A map kept to its footprint: drawn inside the shape grown by `growKm` (shrunk, when negative). */
export type TileArea = { shape: Shape; growKm: number };

export type StackLayer = {
  /** The map the layer draws. */
  map: BasemapProvider;
  tiles: TileSource;
  /** The map's own calming in the stack (−1 grey … 0 as drawn). */
  saturation: number;
  /** Where its tiles exist: its bounds, else the box around its coverage; none for a map of the whole world. */
  bounds?: BBox;
  /** Kept to its footprint (one of a stack's maps underneath, in Auto); none: drawn wherever it has tiles. */
  area?: TileArea;
  /** Is a tile wholly covered by the maps above it (so it need not be fetched)? */
  filled?: (b: BBox, z: number) => boolean;
  /** The map zoom its drawing ends at, for the map under it (`TilesetTiles.drawnTo`). */
  drawnTo?: number;
  /** The map zoom it takes over at from our drawing above it, if it has relief of its own: from there it goes over our
   *  hillshade, which would darken it twice, and over its neighbours, so its outline must be exact. */
  ownReliefFrom?: number;
  /** Our own tile sets above it that cover a tile's ground, or part of it: it isn't shown there (`tileUnder`). */
  drawnBy?: (b: BBox, z: number) => Drawn[];
  /** The world map only: the map zoom our drawings above it start at. Further out it is all there is, and shows whole. */
  drawnFrom?: number;
  /** Where it is in the stack: underneath (its index in `under`), the map itself, or a layer on top. */
  role: { under: number } | 'own' | { over: number };
};

/** A layer as its tiles are placed and fetched, whatever stack it is in. */
export type TileLayer = Omit<StackLayer, 'role'>;

/** One of our tile sets over a tile: its country, shrunk so that no gap shows along the border, and whether that holds
 *  the whole tile. */
export type Drawn = { tiles: TilesetTiles; area: TileArea; whole: boolean };

/** A tile's place in a layer: not drawn (outside, filled by a map above, or off its zooms), drawn whole, or clipped. */
export type TilePlace = 'skip' | 'whole' | 'clip';

/**
 * How much a map that fills its country must lie inside its outline before the maps under it are skipped: covers the
 * outline's coarseness. Shrink a footprint less than this, or a map underneath is skipped where the one above isn't.
 */
export const FILL_MARGIN_KM = 3;
/** Where two maps are cut at the same line: a little of the lower one goes under the upper, so no light line shows. */
const OVERLAP_KM = 0.1;

/** A web map tile's box in degrees. */
export function mercatorBox(z: number, x: number, y: number): BBox {
  const n = 2 ** z,
    lat = (t: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * t) / n))) * 180) / Math.PI;
  return { west: (x / n) * 360 - 180, east: ((x + 1) / n) * 360 - 180, north: lat(y), south: lat(y + 1) };
}

/** The web map tiles that meet a box at a zoom, as ranges of x and y. */
export function mercatorRange(b: BBox, z: number): { x0: number; x1: number; y0: number; y1: number } {
  const n = 2 ** z,
    clamp = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v)));
  const tx = (lon: number) => clamp(((lon + 180) / 360) * n);
  const ty = (lat: number) => {
    const r = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
    return clamp(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
  };
  return { x0: tx(b.west), x1: tx(b.east - 1e-9), y0: ty(b.north), y1: ty(b.south + 1e-9) };
}

/** The box around a map's coverage; none when it reaches round the world. */
function coverageBox(c: BBox[]): BBox | undefined {
  const b = {
    south: Math.min(...c.map((x) => x.south)),
    north: Math.max(...c.map((x) => x.north)),
    west: Math.min(...c.map((x) => x.west)),
    east: Math.max(...c.map((x) => x.east)),
  };
  return b.east - b.west >= 359 ? undefined : b;
}

/** A map's footprint as tiles are kept to it; none for a map drawn wherever it has tiles. */
export function tileArea(p: BasemapProvider): TileArea | undefined {
  return p.footprint && { shape: shape(p.footprint.shape), growKm: p.footprint.growKm };
}

/**
 * Is a tile wholly covered by these maps (the ones above a layer)? Kartverket's map fills Norway's land (its outline,
 * with a margin), swisstopo's Switzerland's; a map kept to its footprint fills nothing outside it. A map fills only from
 * its minzoom. Maps from our own API (prebuilt tile sets, relayed providers) never count: where it can't be reached, the
 * map under them must show.
 */
function fillTest(above: BasemapProvider[]): ((b: BBox, z: number) => boolean) | undefined {
  const tests = above
    .filter((p) => p.tiles && !fromOurApi(p.tiles))
    .flatMap((p): ((b: BBox, z: number) => boolean)[] => {
      const minzoom = p.tiles!.minzoom ?? 0;
      const fills = p.fills ? shape(p.fills) : undefined;
      if (fills) return [(b, z) => z >= minzoom && boxInShape(fills, b, FILL_MARGIN_KM)];
      const o = p.bounds,
        area = tileArea(p);
      return o
        ? [
            (b, z) =>
              z >= minzoom &&
              b.west >= o.west &&
              b.east <= o.east &&
              b.south >= o.south &&
              b.north <= o.north &&
              (!area || boxInShape(area.shape, b, FILL_MARGIN_KM)),
          ]
        : [];
    });
  return tests.length ? (b, z) => tests.some((t) => t(b, z)) : undefined;
}

/** How far inside a country's outline the maps under our set `p` still show: as far as our ground may end short of the
 *  outline. (IGMI's map, between ours and OpenTopoMap, is no help there: it is see-through past the true border.) */
function gapKm(p: BasemapProvider): number {
  const o = p.map?.outline;
  return o?.fromMapData ? Math.max(OVERLAP_KM, o.tolerance * 111 * 1.1) : FILL_MARGIN_KM;
}

/** Two maps of one country, whose outlines may differ (Italy's from Natural Earth and from our tiles). */
const sameCountry = (a: BasemapProvider, b: BasemapProvider) =>
  !!a.map?.outline && a.map.outline.name === b.map?.outline?.name;

/**
 * Our own tile sets above a layer, over the tiles that meet their countries. Not a fill: a pack has no vector tiles, and
 * a self-hosted stack may not have the set, so whoever fetches asks for that first (`tileUnder`). The world map gives way
 * to every set of ours; another map of a country only to our drawing of that country (outlines of two countries overlap
 * by up to 3 km), and not to our pictures, as it is what shows if they fail.
 */
function drawnTest(
  layer: BasemapProvider,
  above: BasemapProvider[],
  picked: BasemapProvider,
  size: number,
): Pick<StackLayer, 'drawnBy' | 'drawnFrom'> {
  const world = !layer.footprint;
  const sets = above.flatMap((p) => {
    const { tiles, footprint } = p;
    if (!tiles || !isTileset(tiles) || !footprint) return [];
    if (!world && !(tiles.vector && sameCountry(p, layer))) return [];
    return [{ p, tiles, shape: shape(footprint.shape) }];
  });
  if (!sets.length) return {};
  const starts = sets.flatMap(({ tiles }) => (tiles.vector ? [tiles.minzoom ?? 0] : [])),
    from = world && starts.length ? Math.min(...starts) : undefined;
  const ours = sets.map(({ p, tiles, shape }) => {
    // The layer's tile zooms that show with the set's: its first (all of them from `drawnFrom`), and the last ones only
    // shown under the drawing. A picture's tiles of zoom z show from half a zoom before their own size.
    const minzoom = tiles.minzoom ?? 0,
      to = p === picked ? undefined : tiles.drawnTo;
    return {
      tiles,
      area: { shape, growKm: -gapKm(p) },
      first: minzoom === from ? 0 : minzoom + Math.log2(tiles.tileSize / size),
      last: to === undefined ? Infinity : Math.round(to + Math.log2(512 / size)) - 1,
    };
  });
  return {
    drawnFrom: from,
    drawnBy: (b, z) =>
      ours.flatMap(({ tiles, area, first, last }): Drawn[] => {
        if (z < first || z > last) return [];
        // Not boxAgainstShape with the gap: a small tile inside the outline but wholly in the gap is no "inside" here.
        if (boxInShape(area.shape, b, -area.growKm)) return [{ tiles, area, whole: true }];
        return boxAgainstShape(area.shape, b, 0) === 'outside' ? [] : [{ tiles, area, whole: false }];
      }),
  };
}

/** Our tile sets the app asks about once each, before a layer under them is left out: the coarsest tile over the middle
 *  of the country's largest part. A set holds all of its country, so without that tile there is no set. */
export function probeTile({ tiles, area }: Drawn): { z: number; x: number; y: number } {
  const ring = area.shape.rings.reduce((a, b) => (b.length > a.length ? b : a)),
    b = shapeBox({ ...area.shape, rings: [ring] }),
    lon = (b.west + b.east) / 2,
    lat = (b.south + b.north) / 2,
    z = tiles.minzoom ?? 0;
  const { x0: x, y0: y } = mercatorRange({ west: lon, east: lon + 1e-6, south: lat - 1e-6, north: lat }, z);
  return { z, x, y };
}

/**
 * What is left of a layer's tile under our own tile sets: nothing (`skip`: not fetched), or all but the countries they
 * draw (`cut`). Only a set known to be missing (`missing`: never uploaded, on a self-hosted stack) leaves its country
 * to the layer; one that is still loading, or failed for a moment, does not.
 */
export function tileUnder(
  l: TileLayer,
  b: BBox,
  z: number,
  missing: (s: TilesetTiles) => boolean,
): { skip: boolean; cut: TileArea[] } {
  const drawn = (l.drawnBy?.(b, z) ?? []).filter((d) => !missing(d.tiles));
  if (drawn.some((d) => d.whole)) return { skip: true, cut: [] };
  // Austria has two sets, cut at the same line: once is enough.
  const same = (a: TileArea, b: TileArea) => a.shape === b.shape && a.growKm === b.growKm;
  const areas = drawn.map((d) => d.area);
  return { skip: false, cut: areas.filter((a, i) => areas.findIndex((o) => same(o, a)) === i) };
}

/** Where a map with its own relief shows in place of our drawing of the same country above it. */
function reliefFrom(p: BasemapProvider, above: BasemapProvider[]): number | undefined {
  if (p.hillshade || !p.footprint) return undefined;
  for (const a of above)
    if (a.tiles && isTileset(a.tiles) && a.tiles.drawnTo && sameCountry(a, p)) return a.tiles.drawnTo;
  return undefined;
}

const stacks = new Map<string, StackLayer[]>();

/**
 * A base map's layers, bottom first: the maps underneath (`under`; each kept to its footprint, and skipped where the
 * maps above fill a tile), the map's own tiles, then the layers on top (`over`: route networks).
 */
export function stackLayers(provider: BasemapProvider): StackLayer[] {
  const known = stacks.get(provider.id);
  if (known) return known;
  const layer = (
    p: BasemapProvider,
    tiles: TileSource,
    role: StackLayer['role'],
    above: BasemapProvider[] = [],
    saturation = 0,
  ): StackLayer => ({
    map: p,
    tiles,
    saturation,
    bounds: p.bounds ?? coverageBox(p.coverage),
    area: typeof role === 'object' && 'under' in role ? tileArea(p) : undefined,
    filled: fillTest(above),
    drawnTo: role !== 'own' && isTileset(tiles) ? tiles.drawnTo : undefined,
    ownReliefFrom: reliefFrom(
      p,
      above.filter((a) => a !== provider),
    ),
    ...drawnTest(p, above, provider, tiles.tileSize),
    role,
  });
  const under =
    provider.under?.map((u) => {
      const p = basemap(u.id),
        whole = u.everyZoom && p.tiles && isTileset(p.tiles);
      return {
        p: whole ? { ...p, tiles: { ...(p.tiles as TilesetTiles), drawnTo: undefined } } : p,
        saturation: u.saturation ?? 0,
      };
    }) ?? [];
  const out: StackLayer[] = [];
  under.forEach(({ p, saturation }, i) => {
    if (p.tiles)
      out.push(layer(p, p.tiles, { under: i }, [...under.slice(i + 1).map((u) => u.p), provider], saturation));
  });
  if (provider.tiles) out.push(layer(provider, provider.tiles, 'own'));
  provider.over?.forEach((o, i) => out.push(layer(provider, o.tiles, { over: i })));
  stacks.set(provider.id, out);
  return out;
}

/**
 * The names, heights and signs of the maps we draw ourselves, to lie over imagery: one layer per vector tile set, kept
 * to its country, at every zoom it has. Nothing is under them that they fill or cut.
 */
export const NAME_LAYERS: TileLayer[] = BASEMAPS.flatMap((map) =>
  map.tiles && isTileset(map.tiles) && map.tiles.vector && map.map?.auto !== false ? [{ map, tiles: map.tiles }] : [],
).map(({ map, tiles }) => ({
  map,
  tiles,
  saturation: 0,
  bounds: map.bounds,
  area: tileArea(map),
}));

/** The maps whose names can lie over imagery somewhere in an area. */
export const namesFor = (area: BBox): BasemapProvider[] =>
  NAME_LAYERS.filter((l) => !l.area || boxAgainstShape(l.area.shape, area, 0) !== 'outside').map((l) => l.map);

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/**
 * Does a layer draw this tile, and how? Skipped outside its zooms or bounds, outside its footprint, or where the maps
 * above fill the tile; clipped across its footprint's edge; whole otherwise. (Online, MapLibre already keeps to a
 * source's zooms and bounds, and overzooms past its maxzoom: `zooms: false` leaves those to it.)
 */
export function tilePlace(l: TileLayer, z: number, x: number, y: number, zooms = true): TilePlace {
  const b = mercatorBox(z, x, y);
  if (zooms && (z < (l.tiles.minzoom ?? 0) || z > l.tiles.maxzoom || (l.bounds && !meets(l.bounds, b)))) return 'skip';
  const place = l.area ? boxAgainstShape(l.area.shape, b, l.area.growKm) : 'inside';
  if (place === 'outside' || l.filled?.(b, z)) return 'skip';
  return place === 'edge' ? 'clip' : 'whole';
}

/** The layers that draw a tile, bottom first, each whole or clipped: the tile as the map shows it. */
export const tileLayers = (provider: BasemapProvider, z: number, x: number, y: number) =>
  stackLayers(provider)
    .map((layer) => ({ layer, place: tilePlace(layer, z, x, y) }))
    .filter((t): t is { layer: StackLayer; place: 'whole' | 'clip' } => t.place !== 'skip');

/**
 * Does the drawn rock (rock.ts) go with this map? Only with the topo maps we draw ourselves, alone or in Auto: the
 * agencies' own maps have their rock, and over imagery the rock itself shows.
 */
export const takesRock = (map: BasemapProvider): boolean =>
  (map.kind === 'topo' || map.kind === 'grey') &&
  [map, ...(map.under ?? []).map((u) => basemap(u.id))].some((p) => p.tiles && isTileset(p.tiles) && p.tiles.vector);
