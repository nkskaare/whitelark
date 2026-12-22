// The terrain sources, finest first, and which of them make a tile (docs/PLAN-terrain.md). To add one: its file here,
// its line in TERRAINS above the source it betters, and the outlines it is used in.
import { mercatorBox } from '../mapStack';
import type { BBox } from '../domain';
import { boxAgainstShape, boxInShape, inShape, kmToNearest, segmentsNear, growBox } from '../shapes';
import { AWS_TERRAIN } from './aws';
import { IGN_LIDAR, KARTVERKET_LIDAR } from './direct';
import { MAPTERHORN } from './mapterhorn';
import type { TerrainArea, TerrainSource } from './types';

export type { TerrainArea, TerrainSource } from './types';

/** Finest first; the last covers the whole world. */
export const TERRAINS: TerrainSource[] = [MAPTERHORN, AWS_TERRAIN];

/**
 * Other terrain to try on a development server (`?terrain=direct`, docs/PLAN-lidar.md): Norway's and France's LiDAR
 * straight from the agencies.
 */
export const TRIAL_TERRAINS: Record<string, TerrainSource[]> = {
  direct: [KARTVERKET_LIDAR, IGN_LIDAR, ...TERRAINS],
};

/** The app's terrain tiles are 256 px: `z`/`x`/`y` below are theirs, whatever size a source's own tiles are. */
export const TERRAIN_TILE = 256;
/** The finest zoom of the app's terrain tiles (256 px: about 3 m a pixel in the Alps). */
export const TERRAIN_MAX_ZOOM = 15;

/** Points of a tile's weights, along each side: corners included, bilinear between them. */
export const WEIGHT_GRID = 17;

export type TerrainPart = {
  source: TerrainSource;
  /** How much of the height is this source's, 0–1, at WEIGHT_GRID² points, north first; none: all of the rest. */
  weights?: Float32Array;
};

/** How much a source counts across a tile: 'all', 'none', or its weights. */
function shareOf(area: TerrainArea | undefined, z: number, x: number, y: number): 'all' | 'none' | Float32Array {
  if (!area) return 'all';
  const { outlines, fadeKm } = area;
  const box = mercatorBox(z, x, y);
  if (outlines.some((o) => boxInShape(o, box, 0))) return 'all';
  // Across an edge, or outside them all.
  const near = segmentsNear(outlines, growBox(box, fadeKm.to));
  const centre = { lat: (box.south + box.north) / 2, lon: (box.west + box.east) / 2 };
  if (!near.length) return outlines.some((o) => inShape(o, centre)) ? 'all' : 'none';
  const n = WEIGHT_GRID,
    out = new Float32Array(n * n);
  let least = 1,
    most = 0;
  for (let j = 0; j < n; j++) {
    const row = mercatorBox(z, x, y + j / (n - 1)).north;
    for (let i = 0; i < n; i++) {
      const p = { lat: row, lon: box.west + ((box.east - box.west) * i) / (n - 1) };
      const km = outlines.some((o) => inShape(o, p)) ? 0 : kmToNearest(near, p);
      const w = Math.max(0, Math.min(1, (fadeKm.to - km) / (fadeKm.to - fadeKm.from)));
      out[j * n + i] = w;
      least = Math.min(least, w);
      most = Math.max(most, w);
    }
  }
  return least === 1 ? 'all' : most === 0 ? 'none' : out;
}

/** The source's own zoom for our tile: a 512 px tile holds four of ours, one zoom finer. */
const reaches = (s: TerrainSource, z: number) =>
  z - Math.log2(s.tiles.tileSize / TERRAIN_TILE) >= (s.tiles.minzoom ?? 0);

/** The sources used in a box (whose credit is due), at a terrain tile's zoom; without working out how they fade. */
export function terrainSourcesIn(b: BBox, z: number, sources: TerrainSource[] = TERRAINS): TerrainSource[] {
  const out: TerrainSource[] = [];
  for (const s of sources) {
    if (!reaches(s, z)) continue;
    if (!s.area) return [...out, s];
    const { outlines, fadeKm } = s.area;
    if (outlines.every((o) => boxAgainstShape(o, b, fadeKm.to) === 'outside')) continue;
    out.push(s);
    if (outlines.some((o) => boxInShape(o, b, 0))) return out;
  }
  return out;
}

/**
 * The sources a terrain tile is made of, finest first: usually one; in the band along an area's edge, two that fade into
 * each other. The last part fills whatever the ones before it leave.
 */
export function terrainParts(z: number, x: number, y: number, sources: TerrainSource[] = TERRAINS): TerrainPart[] {
  const out: TerrainPart[] = [];
  for (const source of sources) {
    if (!reaches(source, z)) continue;
    const share = shareOf(source.area, z, x, y);
    if (share === 'none') continue;
    if (share === 'all') return [...out, { source }];
    out.push({ source, weights: share });
  }
  return out;
}
