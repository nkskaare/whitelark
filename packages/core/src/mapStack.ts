// A base map as the layers it is drawn from, and which of them draw a given map tile (docs/PLAN-packs.md). One rule for
// the map online (apps/app/src/map/MapView.tsx asks it for each tile it loads) and for offline packs (packs.ts: the
// tiles a pack keeps are the tiles the map shows). It knows nothing of providers: each layer is a TileSource, and the
// code that fetches tiles (apps/app/src/map/tileFetch.ts) knows where each kind comes from.
import { basemap, type BasemapProvider } from './basemaps';
import type { BBox } from './domain';
import { boxAgainstShape, boxInShape, shape, type Shape } from './shapes';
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
  /** Our own vector maps above it that draw all of a tile: it need not be fetched where they can be reached. */
  drawnBy?: (b: BBox, z: number) => TilesetTiles[];
  /** Where it is in the stack: underneath (its index in `under`), the map itself, or a layer on top. */
  role: { under: number } | 'own' | { over: number };
};

/** A tile's place in a layer: not drawn (outside, filled by a map above, or off its zooms), drawn whole, or clipped. */
export type TilePlace = 'skip' | 'whole' | 'clip';

/**
 * How much a map that fills its country must lie inside its outline before the maps under it are skipped: covers the
 * outline's coarseness. Shrink a footprint less than this, or a map underneath is skipped where the one above isn't.
 */
export const FILL_MARGIN_KM = 3;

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
 * map under them must show. Nor do
 * transparent overlays (`layerOnly`: IGN's contour lines).
 */
function fillTest(above: BasemapProvider[]): ((b: BBox, z: number) => boolean) | undefined {
  const tests = above
    .filter((p) => p.tiles && !fromOurApi(p.tiles) && !p.layerOnly)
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

/** Our own vector maps above a layer that hold a tile wholly inside their country. Not a fill: a pack has none of them,
 *  and online they can be out of reach, so whoever fetches asks first whether they answer. `size`: the layer's tiles in
 *  pixels, which says at what map zoom they show. */
function drawnTest(above: BasemapProvider[], picked: BasemapProvider, size: number): StackLayer['drawnBy'] {
  const ours = above.flatMap((p) => {
    const { tiles, footprint } = p;
    if (!tiles || !isTileset(tiles) || !tiles.vector || !footprint) return [];
    // A picture's tiles of zoom z show from half a zoom before their own size: the last ones only shown under the drawing.
    const to = p === picked ? undefined : tiles.drawnTo;
    const last = to === undefined ? Infinity : Math.round(to + Math.log2(512 / size)) - 1;
    return [{ tiles, country: shape(footprint.shape), last }];
  });
  return ours.length
    ? (b, z) =>
        ours
          .filter((o) => z >= (o.tiles.minzoom ?? 0) && z <= o.last && boxInShape(o.country, b, FILL_MARGIN_KM))
          .map((o) => o.tiles)
    : undefined;
}

/** Where a map with its own relief shows in place of our drawing of the same country above it. */
function reliefFrom(p: BasemapProvider, above: BasemapProvider[]): number | undefined {
  if (p.hillshade || !p.footprint) return undefined;
  for (const { tiles, footprint } of above)
    if (tiles && isTileset(tiles) && tiles.drawnTo && footprint?.shape === p.footprint.shape) return tiles.drawnTo;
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
    drawnBy: drawnTest(above, provider, tiles.tileSize),
    role,
  });
  const under = provider.under?.map((u) => ({ p: basemap(u.id), saturation: u.saturation ?? 0 })) ?? [];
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

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/**
 * Does a layer draw this tile, and how? Skipped outside its zooms or bounds, outside its footprint, or where the maps
 * above fill the tile; clipped across its footprint's edge; whole otherwise. (Online, MapLibre already keeps to a
 * source's zooms and bounds, and overzooms past its maxzoom: `zooms: false` leaves those to it.)
 */
export function tilePlace(l: StackLayer, z: number, x: number, y: number, zooms = true): TilePlace {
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
