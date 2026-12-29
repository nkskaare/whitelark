// Helpers for regular lat/lon grids: cell positions and sampling. Pure, renderer-agnostic.
import type { BBox, WeatherGrid, WeatherVariable } from './domain';

/** Any regular lat/lon grid (WeatherGrid, DailyGrid). */
export type GridGeometry = { bbox: BBox; nx: number; ny: number };

export function gridCellCoord(g: GridGeometry, i: number, j: number) {
  const dLon = g.nx > 1 ? (g.bbox.east - g.bbox.west) / (g.nx - 1) : 0;
  const dLat = g.ny > 1 ? (g.bbox.north - g.bbox.south) / (g.ny - 1) : 0;
  return { lat: g.bbox.south + j * dLat, lon: g.bbox.west + i * dLon };
}

/** Bilinear sample at a position. Returns NaN outside the grid. */
export function sampleGrid(g: WeatherGrid, v: WeatherVariable, t: number, lat: number, lon: number): number {
  return sampleField(g, g.values[v]?.[t], lat, lon);
}

/** Bilinear sample of one field (values[j * nx + i]). NaN outside the grid or where missing. */
export function sampleField(
  g: GridGeometry,
  field: ArrayLike<number | null> | undefined,
  lat: number,
  lon: number,
): number {
  if (!field) return NaN;
  const fx = ((lon - g.bbox.west) / (g.bbox.east - g.bbox.west)) * (g.nx - 1);
  const fy = ((lat - g.bbox.south) / (g.bbox.north - g.bbox.south)) * (g.ny - 1);
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return NaN;
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, g.nx - 1),
    y1 = Math.min(y0 + 1, g.ny - 1);
  const tx = fx - x0,
    ty = fy - y0;
  const q = (x: number, y: number) => field[y * g.nx + x] ?? NaN;
  return q(x0, y0) * (1 - tx) * (1 - ty) + q(x1, y0) * tx * (1 - ty) + q(x0, y1) * (1 - tx) * ty + q(x1, y1) * tx * ty;
}

/** Catmull-Rom weights for the four nodes around t ∈ [0, 1]. */
function cubicWeights(t: number): [number, number, number, number] {
  const t2 = t * t,
    t3 = t2 * t;
  return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
}

/**
 * Bicubic sample of one field: a cubic through the 4 × 4 nodes around the position, so a coarse grid curves smoothly
 * between its nodes instead of showing straight ramps. Where one of those nodes is missing (the coast, the border),
 * it falls back to bilinear. NaN outside the grid.
 */
export function sampleFieldCubic(
  g: GridGeometry,
  field: ArrayLike<number | null> | undefined,
  lat: number,
  lon: number,
): number {
  if (!field) return NaN;
  const fx = ((lon - g.bbox.west) / (g.bbox.east - g.bbox.west)) * (g.nx - 1);
  const fy = ((lat - g.bbox.south) / (g.bbox.north - g.bbox.south)) * (g.ny - 1);
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return NaN;
  const x0 = Math.min(Math.floor(fx), g.nx - 2),
    y0 = Math.min(Math.floor(fy), g.ny - 2);
  if (x0 < 0 || y0 < 0) return sampleField(g, field, lat, lon);
  const wx = cubicWeights(fx - x0),
    wy = cubicWeights(fy - y0);
  let sum = 0;
  for (let r = 0; r < 4; r++) {
    const y = Math.max(0, Math.min(g.ny - 1, y0 - 1 + r));
    let row = 0;
    for (let c = 0; c < 4; c++) {
      const x = Math.max(0, Math.min(g.nx - 1, x0 - 1 + c));
      const v = field[y * g.nx + x];
      if (v == null || Number.isNaN(v)) return sampleField(g, field, lat, lon);
      row += v * wx[c];
    }
    sum += row * wy[r];
  }
  return sum;
}

/**
 * A layer of air (base and top per cell, NaN where there is none) at a position, fading out towards cells without
 * it instead of stopping at the cell edge: the base is interpolated over the cells that have the layer, the thickness
 * over all cells with 0 where there is none. Returns [base, top], or NaNs where no corner has the layer.
 */
export function sampleLayer(
  g: GridGeometry,
  base: ArrayLike<number | null>,
  top: ArrayLike<number | null>,
  lat: number,
  lon: number,
): [number, number] {
  const fx = ((lon - g.bbox.west) / (g.bbox.east - g.bbox.west)) * (g.nx - 1);
  const fy = ((lat - g.bbox.south) / (g.bbox.north - g.bbox.south)) * (g.ny - 1);
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return [NaN, NaN];
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, g.nx - 1),
    y1 = Math.min(y0 + 1, g.ny - 1);
  const tx = fx - x0,
    ty = fy - y0;
  let b = 0,
    wb = 0,
    thick = 0;
  for (const [x, y, w] of [
    [x0, y0, (1 - tx) * (1 - ty)],
    [x1, y0, tx * (1 - ty)],
    [x0, y1, (1 - tx) * ty],
    [x1, y1, tx * ty],
  ]) {
    const k = y * g.nx + x,
      lo = base[k] ?? NaN,
      hi = top[k] ?? NaN;
    if (Number.isNaN(lo) || Number.isNaN(hi)) continue;
    b += lo * w;
    wb += w;
    thick += (hi - lo) * w;
  }
  if (wb === 0) return [NaN, NaN];
  const lo = b / wb;
  return [lo, lo + thick];
}

/** Ray casting: is (lon, lat) inside a closed ring of [lon, lat] points? */
export function pointInRing(lon: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  let b = ring[ring.length - 1];
  for (const a of ring) {
    // No destructuring: a pack's plan asks this for thousands of tiles against outlines of thousands of points.
    if (a[1] > lat !== b[1] > lat && lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    b = a;
  }
  return inside;
}

/**
 * A value at a place and an instant: bilinear in space, linear in time between the two forecast steps around t.
 * Amounts (snow, rain) are per step, so they're returned as a rate per hour of the step that contains t.
 * NaN outside the forecast.
 */
export function sampleAt(
  g: WeatherGrid,
  v: WeatherVariable,
  t: number,
  lat: number,
  lon: number,
  amount = false,
): number {
  const ts = g.times;
  const first = Date.parse(ts[0]),
    last = Date.parse(ts[ts.length - 1]);
  if (t < first - 3600e3 || t > last) return NaN;
  let i = 0;
  while (i < ts.length - 1 && Date.parse(ts[i]) < t) i++; // first step at or after t
  if (amount) {
    const step = i === 0 ? 3600e3 : Date.parse(ts[i]) - Date.parse(ts[i - 1]);
    return sampleGrid(g, v, i, lat, lon) / (step / 3600e3);
  }
  if (i === 0) return sampleGrid(g, v, 0, lat, lon);
  const t0 = Date.parse(ts[i - 1]),
    t1 = Date.parse(ts[i]);
  const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  const a = sampleGrid(g, v, i - 1, lat, lon),
    b = sampleGrid(g, v, i, lat, lon);
  if (v === 'windDirection') {
    const d = ((((b - a) % 360) + 540) % 360) - 180; // shortest way round
    return (a + d * f + 360) % 360;
  }
  return a + (b - a) * f;
}
