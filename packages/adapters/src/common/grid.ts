// Shared helpers for adapters that sample a regular lat/lon grid point by point.
import type { BBox } from '@whitelark/core';

export type GridPoints = { nx: number; ny: number; points: { lat: number; lon: number }[]; bbox: BBox };

/** Grid points row by row from the south-west corner. bbox is the grid's real extent. */
export function gridPoints(bbox: BBox, dLat: number, dLon: number): GridPoints {
  const nx = Math.round((bbox.east - bbox.west) / dLon) + 1;
  const ny = Math.round((bbox.north - bbox.south) / dLat) + 1;
  const points: { lat: number; lon: number }[] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      points.push({ lat: +(bbox.south + j * dLat).toFixed(4), lon: +(bbox.west + i * dLon).toFixed(4) });
  // The last row/column may stop short of the requested bbox.
  return { nx, ny, points, bbox: { ...bbox, east: points[nx - 1].lon, north: points[points.length - 1].lat } };
}

/** Run fn over items with at most `limit` in flight, keeping order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400e3);

/** WGS84/ETRS89 lon/lat → UTM zone 33N (EPSG:25833), metres. Standard series, mm-level accurate in Norway. */
export function toUtm33(lon: number, lat: number): [number, number] {
  const a = 6378137,
    f = 1 / 298.257222101,
    k0 = 0.9996,
    lon0 = (15 * Math.PI) / 180;
  const e2 = f * (2 - f),
    ep2 = e2 / (1 - e2);
  const φ = (lat * Math.PI) / 180,
    λ = (lon * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(φ) ** 2);
  const T = Math.tan(φ) ** 2,
    C = ep2 * Math.cos(φ) ** 2,
    A = Math.cos(φ) * (λ - lon0);
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * φ -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * φ) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * φ) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * φ));
  const x =
    k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000;
  const y =
    k0 *
    (M +
      N *
        Math.tan(φ) *
        (A ** 2 / 2 +
          ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 +
          ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720));
  return [x, y];
}
