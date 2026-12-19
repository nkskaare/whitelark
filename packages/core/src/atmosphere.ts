// The air above a place, from a model's pressure levels: the freezing level and the lowest cloud layer. Pure; the
// weather adapters feed it columns of (height, value) pairs at one place and hour.
//
// A level is a pressure level (1000, 925, 850, 700, 600, 500 hPa) at its geopotential height in metres. The column
// is the model's, often coarser than the ground point under it (MET Nordic's 1 km cells take theirs from ECMWF,
// 25 km): the ground point is the fine part, the levels the coarse part.

/** Temperature falls this much per metre in the free air, for a column warmer than 0 °C all the way up. */
const LAPSE = 0.0065;

/** [height in m, value] */
export type Level = [number, number];

/** Where a column goes from above 0 °C (below) to 0 °C or colder (above): the highest such height, or undefined. */
function highestCrossing(col: Level[]): number | undefined {
  for (let k = col.length - 1; k > 0; k--) {
    const [z0, t0] = col[k - 1],
      [z1, t1] = col[k];
    if (t0 > 0 && t1 <= 0) return Math.round(z0 + ((z1 - z0) * t0) / (t0 - t1));
  }
  return undefined;
}

/**
 * The freezing level over a place: its 2 m temperature at its ground height, then the column's levels above that
 * ground; the highest height where it goes from above 0 °C to 0 °C or colder. When there is none above the ground
 * (the ground is frozen too), the level lies under this ground: taken from the column's own levels below it, so the
 * same air gives a plateau the same level as the valley next to it (not 0 m beside 640 m). Under all levels too:
 * 0 m (sea level). Never extrapolated down from the ground point: that made the level follow each point's own height.
 */
export function freezingLevel(ground: number, t2: number, levels: Level[]): number {
  const sorted = levels.filter(([z, t]) => Number.isFinite(z) && Number.isFinite(t)).sort((a, b) => a[0] - b[0]);
  const above = sorted.filter(([z]) => z > ground + 2);
  const col: Level[] = [[ground + 2, t2], ...above];
  const crossing = highestCrossing(col);
  if (crossing !== undefined) return crossing;
  if (t2 <= 0) return Math.min(ground, highestCrossing(sorted.filter(([z]) => z <= ground + 2)) ?? 0);
  // The whole column above 0 °C (not in Norway in winter): up from the top level at the free-air rate.
  const [zt, tt] = col[col.length - 1];
  return Math.round(zt + tt / LAPSE);
}

/** Cloud cover (%) at or above this counts as cloud. */
const CLOUDY = 50;

/**
 * The lowest cloud layer from cloud cover on the levels: base and top where the cover crosses 50 % (straight between
 * levels), or undefined without cloud. Levels under the place's ground are kept: they stand for the air over lower
 * ground nearby (the valleys), where a sea of fog sits. Coarse: levels are 500–1500 m apart.
 */
export function cloudLayer(levels: Level[]): [number, number] | undefined {
  const col = levels.filter(([z, c]) => Number.isFinite(z) && Number.isFinite(c)).sort((a, b) => a[0] - b[0]);
  const cross = (k: number) => {
    const [z0, c0] = col[k - 1],
      [z1, c1] = col[k];
    return Math.round(z0 + ((z1 - z0) * (CLOUDY - c0)) / (c1 - c0));
  };
  const first = col.findIndex(([, c]) => c >= CLOUDY);
  if (first < 0) return undefined;
  const base = Math.max(0, first === 0 ? col[0][0] : cross(first));
  let k = first + 1;
  while (k < col.length && col[k][1] >= CLOUDY) k++;
  const top = k === col.length ? col[col.length - 1][0] : cross(k);
  return [base, Math.max(base, top)];
}

/**
 * A value between four grid points (bilinear), with x and y from 0 to 1 across the cell. Where some are missing:
 * the nearest one there is.
 */
export function bilinear(v00: number, v10: number, v01: number, v11: number, x: number, y: number): number {
  if ([v00, v10, v01, v11].every(Number.isFinite))
    return v00 * (1 - x) * (1 - y) + v10 * x * (1 - y) + v01 * (1 - x) * y + v11 * x * y;
  const near = [
    [v00, x + y],
    [v10, 1 - x + y],
    [v01, x + 1 - y],
    [v11, 2 - x - y],
  ]
    .filter(([v]) => Number.isFinite(v))
    .sort((a, b) => a[1] - b[1]);
  return near.length ? near[0][0] : NaN;
}
