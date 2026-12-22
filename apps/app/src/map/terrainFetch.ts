// The heights of a terrain tile, from the sources used there (packages/core/src/terrains, docs/PLAN-terrain.md): one
// source's tile as it is, a quarter of a larger one, or two sources faded into each other along a border. Our tiles are
// 256 px and Terrarium-coded whatever the sources' are. Used by the map (terrainTiles.ts) and by packs being built.
import {
  TERRAIN_TILE as SIZE,
  terrainParts,
  TERRAINS,
  WEIGHT_GRID,
  type TerrainPart,
  type TerrainSource,
} from '@whitelark/core';
import { fetchTile } from './tileFetch';

/** A tile's heights: the picture file as a source sent it, or a picture made here. */
export type HeightTile = ArrayBuffer | ImageBitmap;

/** Fetches one of a source's own tiles; undefined where it has none. The map passes one that shares downloads. */
export type FetchSourceTile = (
  s: TerrainSource,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
) => Promise<ArrayBuffer | undefined>;

const fetchOwn: FetchSourceTile = (s, z, x, y, signal) => fetchTile(s.tiles, z, x, y, signal);

/** Heights are numbers, not colours: nothing may touch them on the way. */
const EXACT: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };

/** How many zooms coarser a tile may be enlarged from, where a source lacks the finer one (10 m terrain has no z14). */
const MAX_ENLARGE = 3;

/** The part of a source's tile that ours covers: a square of `size` px at `left`, `top`. */
type Cut = { bytes: ArrayBuffer; left: number; top: number; size: number };

async function cutFrom(
  s: TerrainSource,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
  get: FetchSourceTile,
): Promise<Cut | undefined> {
  const larger = Math.log2(s.tiles.tileSize / SIZE);
  const finest = Math.min(z - larger, s.tiles.maxzoom);
  for (let own = finest; own >= Math.max(s.tiles.minzoom ?? 0, finest - MAX_ENLARGE); own--) {
    const n = 2 ** (z - own);
    const bytes = await get(s, own, Math.floor(x / n), Math.floor(y / n), signal);
    const size = s.tiles.tileSize / n;
    if (bytes) return { bytes, left: (x % n) * size, top: (y % n) * size, size };
  }
  return undefined;
}

/** A cut's heights in metres at our size; between the pixels, when enlarged (stairs would be read as slopes). */
async function heights({ bytes, left, top, size }: Cut): Promise<Float32Array> {
  const bmp = await createImageBitmap(new Blob([bytes]), EXACT);
  // One pixel around the square, where the tile has it, to interpolate to.
  const x0 = Math.max(0, left - 1),
    y0 = Math.max(0, top - 1),
    w = Math.min(bmp.width, left + size + 1) - x0,
    h = Math.min(bmp.height, top + size + 1) - y0;
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, -x0, -y0);
  bmp.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  const own = (i: number, j: number) => {
    const k = 4 * (j * w + i);
    return px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
  };
  const out = new Float32Array(SIZE * SIZE),
    step = size / SIZE;
  for (let j = 0; j < SIZE; j++) {
    // Past the picture's last pixel the slope goes on (a fraction of a pixel): held level there, the next tile would
    // start with a step, and the slope layer draw a line.
    const v = top - y0 + (j + 0.5) * step - 0.5,
      j0 = Math.max(0, Math.min(h - 2, Math.floor(v))),
      j1 = j0 + 1,
      fv = v - j0;
    for (let i = 0; i < SIZE; i++) {
      const u = left - x0 + (i + 0.5) * step - 0.5,
        i0 = Math.max(0, Math.min(w - 2, Math.floor(u))),
        i1 = i0 + 1,
        fu = u - i0;
      out[j * SIZE + i] =
        (own(i0, j0) * (1 - fu) + own(i1, j0) * fu) * (1 - fv) + (own(i0, j1) * (1 - fu) + own(i1, j1) * fu) * fv;
    }
  }
  return out;
}

/** A part's weight at each pixel's middle, from its coarse grid. */
function weightAt(weights: Float32Array, i: number, j: number): number {
  const n = WEIGHT_GRID,
    u = ((i + 0.5) / SIZE) * (n - 1),
    v = ((j + 0.5) / SIZE) * (n - 1);
  const i0 = Math.floor(u),
    j0 = Math.floor(v),
    fu = u - i0,
    fv = v - j0;
  const w = (a: number, b: number) => weights[b * n + a];
  return (
    (w(i0, j0) * (1 - fu) + w(i0 + 1, j0) * fu) * (1 - fv) + (w(i0, j0 + 1) * (1 - fu) + w(i0 + 1, j0 + 1) * fu) * fv
  );
}

/** Heights as a Terrarium picture. */
function picture(h: Float32Array): Promise<ImageBitmap> {
  const px = new Uint8ClampedArray(4 * h.length);
  for (let k = 0; k < h.length; k++) {
    const v = Math.max(0, Math.min(0xffffff, Math.round((h[k] + 32768) * 256)));
    px[4 * k] = v >> 16;
    px[4 * k + 1] = (v >> 8) & 255;
    px[4 * k + 2] = v & 255;
    px[4 * k + 3] = 255;
  }
  return createImageBitmap(new ImageData(px, SIZE, SIZE), EXACT);
}

/**
 * A terrain tile (256 px); undefined where no source has one. A source that can't be reached is left out, and the next
 * one stands in: coarser terrain rather than none. Throws when none can be reached, or on abort.
 */
export async function terrainTile(
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
  get: FetchSourceTile = fetchOwn,
  sources: TerrainSource[] = TERRAINS,
): Promise<HeightTile | undefined> {
  let failed: unknown;
  const cut = async (p: TerrainPart) => {
    try {
      return await cutFrom(p.source, z, x, y, signal, get);
    } catch (e) {
      if (signal.aborted) throw e;
      failed = e;
      return undefined;
    }
  };
  const parts = terrainParts(z, x, y, sources);
  let got = (await Promise.all(parts.map(async (p) => ({ ...p, cut: await cut(p) })))).filter((p) => p.cut);
  // What should have filled the rest is missing (no tile, or no answer): the sources past it.
  if (!got.some((p) => !p.weights)) {
    const last = parts.at(-1)!.source;
    for (const p of terrainParts(z, x, y, sources.slice(sources.indexOf(last) + 1))) {
      const c = await cut(p);
      if (c) got.push({ ...p, cut: c });
      if (c && !p.weights) break;
    }
  }
  if (!got.length) {
    if (failed) throw failed;
    return undefined;
  }
  if (got.length === 1) got = [{ ...got[0], weights: undefined }];
  const only = got[0].cut!;
  if (got.length === 1 && only.size === SIZE) {
    if (got[0].source.tiles.tileSize === SIZE) return only.bytes;
    return createImageBitmap(new Blob([only.bytes]), only.left, only.top, SIZE, SIZE, EXACT);
  }
  const all = await Promise.all(got.map((p) => heights(p.cut!)));
  const out = all.at(-1)!;
  // From the coarsest up, each finer source over what is there by its weight.
  for (let n = got.length - 2; n >= 0; n--) {
    const { weights } = got[n];
    for (let j = 0, k = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++, k++) {
        const w = weights ? weightAt(weights, i, j) : 1;
        out[k] += (all[n][k] - out[k]) * w;
      }
  }
  return picture(out);
}
