// Wind aloft: the wind profile in every grid cell, read at fixed altitudes for the 3D wind view. Between pressure
// levels the wind is interpolated by its east and north parts (so it turns smoothly instead of through the long way
// round); near the ground the 10 m wind sits at the cell's terrain height. Nothing below the ground.
import { ALOFT_LEVELS, aloftVar, type WeatherGrid, type WindAloft } from './domain';
import { gridCellCoord } from './grid';
import { timeIndex } from './conditions';

export type AloftArrow = { lat: number; lon: number; z: number; speed: number; fromDeg: number };

const R = Math.PI / 180;

/**
 * The wind at each altitude (m above sea level) over each grid cell at time t, where that altitude is above the
 * cell's ground (`groundAt`, m) plus `clearance`. Empty when the grid has no wind aloft or t is outside it.
 */
export function windAloftAt(
  g: WeatherGrid,
  t: number,
  altitudes: number[],
  groundAt: (lat: number, lon: number) => number,
  clearance = 100,
): AloftArrow[] {
  const a = g.aloft;
  const ti = timeIndex(g.times, t);
  if (!a || ti < 0) return [];
  const out: AloftArrow[] = [];
  const s10 = g.values.windSpeed?.[ti],
    d10 = g.values.windDirection?.[ti];
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const c = j * g.nx + i,
        { lat, lon } = gridCellCoord(g, i, j);
      const ground = groundAt(lat, lon);
      if (!Number.isFinite(ground)) continue;
      // The column: the 10 m wind at the ground, then the levels above it.
      const col: { z: number; e: number; n: number }[] = [];
      const add = (z: number, s: number | null | undefined, d: number | null | undefined) => {
        if (s == null || d == null || !Number.isFinite(s) || !Number.isFinite(d) || !Number.isFinite(z)) return;
        col.push({ z, e: -s * Math.sin(d * R), n: -s * Math.cos(d * R) });
      };
      add(ground + 10, s10?.[c], d10?.[c]);
      a.levels.forEach((_, l) => {
        const h = a.heightCell?.[l]?.[ti]?.[c] ?? a.height[l][ti];
        if (h > ground + 10) add(h, a.speed[l][ti]?.[c], a.fromDeg[l][ti]?.[c]);
      });
      col.sort((p, q) => p.z - q.z);
      if (!col.length) continue;
      for (const z of altitudes) {
        if (z < ground + clearance || z > col[col.length - 1].z + 500) continue;
        let k = 0;
        while (k < col.length - 1 && col[k + 1].z < z) k++;
        const p = col[k],
          q = col[Math.min(k + 1, col.length - 1)];
        const f = q.z > p.z ? Math.min(1, Math.max(0, (z - p.z) / (q.z - p.z))) : 0;
        const e = p.e + (q.e - p.e) * f,
          n = p.n + (q.n - p.n) * f;
        out.push({ lat, lon, z, speed: Math.hypot(e, n), fromDeg: (Math.atan2(-e, -n) / R + 360) % 360 });
      }
    }
  return out;
}

/**
 * Wind aloft from the weather tiles' values (east and north parts and heights per level, see AloftVariable), in the
 * form the 3D view reads: speed and direction per level, time and cell, heights per cell and their mean. Undefined
 * when the grid has none.
 */
export function aloftFromValues(g: {
  times: string[];
  values: Partial<Record<string, ArrayLike<number>[]>>;
}): WindAloft | undefined {
  const levels = ALOFT_LEVELS.filter(
    (l) => g.values[aloftVar('U', l)] && g.values[aloftVar('V', l)] && g.values[aloftVar('Z', l)],
  );
  if (!levels.length) return undefined;
  const speed: number[][][] = [],
    fromDeg: number[][][] = [],
    height: number[][] = [],
    heightCell: ArrayLike<number>[][] = [];
  for (const l of levels) {
    const U = g.values[aloftVar('U', l)]!,
      V = g.values[aloftVar('V', l)]!,
      Z = g.values[aloftVar('Z', l)]!;
    speed.push(g.times.map((_, t) => Array.from(U[t], (u, c) => Math.hypot(u, V[t][c]))));
    fromDeg.push(g.times.map((_, t) => Array.from(U[t], (u, c) => (Math.atan2(-u, -V[t][c]) / R + 360) % 360)));
    heightCell.push(g.times.map((_, t) => Z[t]));
    height.push(
      g.times.map((_, t) => {
        let sum = 0,
          n = 0;
        for (let c = 0; c < Z[t].length; c++)
          if (Number.isFinite(Z[t][c])) {
            sum += Z[t][c];
            n++;
          }
        return n ? sum / n : NaN;
      }),
    );
  }
  return { levels: [...levels], height, heightCell, speed, fromDeg };
}
