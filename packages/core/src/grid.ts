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
export function sampleField(g: GridGeometry, field: ArrayLike<number | null> | undefined, lat: number, lon: number): number {
  if (!field) return NaN;
  const fx = ((lon - g.bbox.west) / (g.bbox.east - g.bbox.west)) * (g.nx - 1);
  const fy = ((lat - g.bbox.south) / (g.bbox.north - g.bbox.south)) * (g.ny - 1);
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return NaN;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, g.nx - 1), y1 = Math.min(y0 + 1, g.ny - 1);
  const tx = fx - x0, ty = fy - y0;
  const q = (x: number, y: number) => field[y * g.nx + x] ?? NaN;
  return (
    q(x0, y0) * (1 - tx) * (1 - ty) + q(x1, y0) * tx * (1 - ty) +
    q(x0, y1) * (1 - tx) * ty + q(x1, y1) * tx * ty
  );
}

/** Ray casting: is (lon, lat) inside a closed ring of [lon, lat] points? */
export function pointInRing(lon: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
