// Pure terrain analysis over an elevation raster. No map library, no DOM:
// the same code can later move to a shader or a native renderer.
import { ASPECTS, type Aspect, type AvalancheProblem, type ElevationBand } from './domain';

export type ElevationRaster = {
  width: number;
  height: number;
  /** Metres, row-major. */
  data: Float32Array;
  /** Ground distance per pixel, metres. */
  pixelSizeM: number;
};

export type TerrainCell = { slopeDeg: number; aspectDeg: number; elevation: number };

/** Slope and aspect per pixel (Horn's method, edges clamped). Aspect: 0 = north, clockwise. */
export function analyseTerrain(r: ElevationRaster): { slope: Float32Array; aspect: Float32Array } {
  const { width: w, height: h, data, pixelSizeM: s } = r;
  const slope = new Float32Array(w * h);
  const aspect = new Float32Array(w * h);
  const at = (x: number, y: number) => data[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = at(x - 1, y - 1),
        b = at(x, y - 1),
        c = at(x + 1, y - 1);
      const d = at(x - 1, y),
        f = at(x + 1, y);
      const g = at(x - 1, y + 1),
        hh = at(x, y + 1),
        i = at(x + 1, y + 1);
      const dzdx = (c + 2 * f + i - (a + 2 * d + g)) / (8 * s); // + east
      const dzdy = (g + 2 * hh + i - (a + 2 * b + c)) / (8 * s); // + south
      const k = y * w + x;
      slope[k] = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
      // Downslope direction: the side the slope faces.
      const deg = (Math.atan2(dzdx, -dzdy) * 180) / Math.PI; // 0 = north
      aspect[k] = (deg + 180 + 360) % 360;
    }
  }
  return { slope, aspect };
}

export function aspectSector(aspectDeg: number): Aspect {
  return ASPECTS[Math.round(aspectDeg / 45) % 8];
}

export function inBand(elevation: number, band: ElevationBand): boolean {
  switch (band.kind) {
    case 'all':
      return true;
    case 'above':
      return elevation >= band.m;
    case 'below':
      return elevation <= band.m;
    case 'between':
      return elevation >= band.lower && elevation <= band.upper;
    case 'outside':
      return elevation <= band.lower || elevation >= band.upper;
  }
}

/** Avalanche terrain starts around 30°. Returns matching problems for one cell. */
export function matchingProblems(cell: TerrainCell, problems: AvalancheProblem[], minSlope = 30) {
  if (cell.slopeDeg < minSlope) return [];
  const sector = aspectSector(cell.aspectDeg);
  return problems.filter((p) => p.aspects.includes(sector) && inBand(cell.elevation, p.elevation));
}

/** Classic slope-angle classes used on ski touring maps. */
export function slopeClass(slopeDeg: number): 0 | 1 | 2 | 3 | 4 {
  if (slopeDeg < 27) return 0;
  if (slopeDeg < 30) return 1;
  if (slopeDeg < 35) return 2;
  if (slopeDeg < 40) return 3;
  return 4;
}

// ---------- Terrain filter (docs/PLAN-terrain-filter.md) ----------

/**
 * One rule of the user's terrain filter: slopes from `slope[0]` to `slope[1]` degrees, facing one of `aspects` (empty:
 * any way), between `minM` and `maxM` metres (either end open). Its own name and colour (absent: "Rule n" and the n-th
 * of RULE_COLORS), and `off` to keep it without drawing it.
 */
export type TerrainRule = {
  slope: [number, number];
  aspects: Aspect[];
  minM?: number;
  maxM?: number;
  name?: string;
  color?: string;
  off?: boolean;
};

/** A rule's colour when it has none of its own, by its place in the filter: colours the map's scales don't use. */
export const RULE_COLORS = ['#d600d6', '#6d28d9', '#0e7490', '#111111'] as const;
export const ruleColor = (r: TerrainRule, i: number) => r.color ?? RULE_COLORS[i % RULE_COLORS.length];
export const ruleName = (r: TerrainRule, i: number) => r.name?.trim() || `Rule ${i + 1}`;

/** At most this many rules in a filter. */
export const MAX_TERRAIN_RULES = 4;

/** Below this steepness the way ground faces is noise: a rule with aspects never matches it. */
export const FILTER_FLAT_DEG = 5;

/** Does a cell match this rule? */
export function matchesRule(cell: TerrainCell, r: TerrainRule): boolean {
  if (cell.slopeDeg < r.slope[0] || cell.slopeDeg > r.slope[1]) return false;
  if (r.minM !== undefined && cell.elevation < r.minM) return false;
  if (r.maxM !== undefined && cell.elevation > r.maxM) return false;
  if (r.aspects.length && r.aspects.length < 8) {
    if (cell.slopeDeg < FILTER_FLAT_DEG) return false;
    if (!r.aspects.includes(aspectSector(cell.aspectDeg))) return false;
  }
  return true;
}

/**
 * The index of the first rule that is on and matches the cell, or −1. A filter highlights a cell when any of its rules
 * match, in the colour of the first (the order in the list decides where rules overlap).
 */
export const matchingRule = (cell: TerrainCell, rules: TerrainRule[]) =>
  rules.findIndex((r) => !r.off && matchesRule(cell, r));

/**
 * The forecast's problems as rules: each problem's aspects and height band, on slopes of 30–60° (avalanche terrain,
 * as the danger layer). A band outside two heights becomes two rules (below the lower, above the upper). Problems with
 * the same aspects and band are one rule; at most MAX_TERRAIN_RULES.
 */
export function rulesFromProblems(problems: AvalancheProblem[]): TerrainRule[] {
  const out: TerrainRule[] = [];
  const add = (r: TerrainRule) => {
    const same = out.find((o) => JSON.stringify({ ...o, name: '' }) === JSON.stringify({ ...r, name: '' }));
    if (same) {
      if (!same.name!.includes(r.name!)) same.name += `, ${r.name}`;
    } else out.push(r);
  };
  for (const p of problems) {
    const aspects = ASPECTS.filter((a) => p.aspects.includes(a)),
      base = { slope: [30, 60] as [number, number], aspects, name: p.label };
    const e = p.elevation;
    if (e.kind === 'all') add(base);
    else if (e.kind === 'above') add({ ...base, minM: e.m });
    else if (e.kind === 'below') add({ ...base, maxM: e.m });
    else if (e.kind === 'between') add({ ...base, minM: e.lower, maxM: e.upper });
    else {
      add({ ...base, maxM: e.lower });
      add({ ...base, minM: e.upper });
    }
  }
  return out.slice(0, MAX_TERRAIN_RULES);
}
