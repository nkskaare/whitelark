// Weather tiles at six levels of detail, 0 (finest) to 5 (coarsest). One fixed lattice over the whole globe, from its
// south-west corner (90 °S, 180 °W): level 0 cells are 0.01° × 0.01875° (about 1.1 km), each level up doubles the cell
// (2.2, 4.4, 9, 18, 36 km), and every tile is 16 × 16 cells at any level. Level 3 (9 km) is the finest every model
// has; the 1 km models go down to 0. So a screen needs about the same number of tiles whether it shows a valley or the
// whole country: zoomed out, the app asks for a coarser level, and the amount of data stays about the same. All of
// Norway at level 5 is 3 × 3 tiles, about 40 × 45 cells over land.
//
// A cell's value stands for the cell's centre, so a set of tiles at one level is a regular grid of cell centres, and
// tiles stitch into one WeatherGrid (mergeGrids) that the renderers use as before.
import {
  ALOFT_VARIABLES,
  type AloftVariable,
  type BBox,
  type DailyGrid,
  type DailyVariable,
  type WeatherGrid,
  type WeatherModel,
  type WeatherVariable,
} from './domain';
import { growBox } from './shapes';

/** Anything a tile holds: hourly weather, wind aloft, or daily values (history and the snow model). */
export type TileVariable = WeatherVariable | DailyVariable | AloftVariable;
/**
 * The grid a tile file holds. Hourly weather is a WeatherGrid; a daily product travels the same way, with its days as
 * `times` (YYYY-MM-DD) and the product as `model` (see dailyFromTiles).
 */
export type TileGrid = Omit<WeatherGrid, 'values'> & { values: Partial<Record<TileVariable, number[][]>> };

/**
 * South-west corner of the lattice: the globe's (since 2026-12-14; before, 57.6 °N, 4.2 °E, a little outside Norway).
 * Tile x and y are never negative. The old corner is a whole number of level 0 cells from this one (14 760 × 9 824),
 * so cells up to level 3 sit where they did; tiles and the coarser cells moved (TILE_FORMAT 'json-global').
 */
// Level 0's cell, written as level 3's (9 km) over 8: the same numbers to the last bit as when the 9 km level was 0.
export const LATTICE = { lat0: -90, lon0: -180, dLat: 0.08 / 8, dLon: 0.15 / 8 } as const;
/** Mainland Norway's extent (Svalbard is outside the lattice's useful range but the lattice extends to it). */
export const NORWAY: BBox = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };
/** Cells per tile side, at every level. */
export const TILE_CELLS = 16;
/** The coarsest level: 36 km cells. */
export const MAX_LEVEL = 5;
/** The finest level: about 1.1 km cells (0.01° × 0.01875°). */
export const MIN_LEVEL = 0;
/**
 * Level 3, about 9 km: the finest every model has (the global models are 7–25 km), the level daily products are made
 * at, and the finest the public API's call limits allow.
 */
export const BASE_LEVEL = 3;
/** A cell's north–south size at a level, in km. */
export const cellKm = (level: number) => LATTICE.dLat * 2 ** level * 111.2;
/**
 * The finest level worth having for a model of this grid size: the finest whose cells are no smaller than the model's
 * own (a 1 km model: level 0; 7 km: level 3). Never coarser than BASE_LEVEL, which every model has.
 */
export function finestLevel(resolutionKm?: number): number {
  if (!resolutionKm) return BASE_LEVEL;
  for (let l = MIN_LEVEL; l < BASE_LEVEL; l++) if (cellKm(l) >= resolutionKm * 0.9) return l;
  return BASE_LEVEL;
}

export type TileId = { level: number; x: number; y: number };

export const tileKey = (t: TileId) => `${t.level}/${t.x}/${t.y}`;

/**
 * What one tile file holds: the variables one map layer needs, fetched and sent together. The app only downloads the
 * group of the layer it shows.
 */
export type TileGroup = 'temperature' | 'wind' | 'precipitation' | 'cloud' | 'freezingLevel' | 'aloft';
export const TILE_GROUPS: Record<TileGroup, TileVariable[]> = {
  temperature: ['temperature'],
  wind: ['windSpeed', 'windDirection', 'windGust'],
  precipitation: ['precipitation', 'rain', 'snowfall'],
  cloud: ['cloudCover', 'cloudBase', 'cloudTop'],
  freezingLevel: ['freezingLevel'],
  /**
   * Wind aloft for the 3D wind view: five times the wind group, so built coarser and shorter (ALOFT_LEVEL,
   * ALOFT_HOURS), and only for the models with pressure levels of their own.
   */
  aloft: ALOFT_VARIABLES,
};
/** Groups the builder makes at every level, for every model. */
export const PREBUILT_GROUPS: TileGroup[] = ['temperature', 'wind', 'precipitation', 'cloud', 'freezingLevel'];
/** Wind aloft is built at level 3 (9 km) and fitted to level 4 (18 km): the levels the 3D wind view shows. */
export const ALOFT_LEVEL = BASE_LEVEL,
  ALOFT_TOP = BASE_LEVEL + 1;
/** Hours of wind aloft built ahead: the next two days. */
export const ALOFT_HOURS = 48;
export const groupOf = (v: WeatherVariable) =>
  (Object.keys(TILE_GROUPS) as TileGroup[]).find((g) => TILE_GROUPS[g].includes(v))!;

/** Cell size at a level, in degrees. */
export const cellSize = (level: number) => ({ dLat: LATTICE.dLat * 2 ** level, dLon: LATTICE.dLon * 2 ** level });

/** The level-`level` cell containing a position (column i from the west, row j from the south). */
export function cellOf(lat: number, lon: number, level: number) {
  const { dLat, dLon } = cellSize(level);
  return { i: Math.floor((lon - LATTICE.lon0) / dLon), j: Math.floor((lat - LATTICE.lat0) / dLat) };
}

/** Centre of a cell. */
export function cellCentre(i: number, j: number, level: number) {
  const { dLat, dLon } = cellSize(level);
  return { lat: LATTICE.lat0 + (j + 0.5) * dLat, lon: LATTICE.lon0 + (i + 0.5) * dLon };
}

export function tileOf(lat: number, lon: number, level: number): TileId {
  const { i, j } = cellOf(lat, lon, level);
  return { level, x: Math.floor(i / TILE_CELLS), y: Math.floor(j / TILE_CELLS) };
}

/** The area a tile covers (its cells' outer edges). */
export function tileBBox(t: TileId): BBox {
  const { dLat, dLon } = cellSize(t.level);
  const south = LATTICE.lat0 + t.y * TILE_CELLS * dLat,
    west = LATTICE.lon0 + t.x * TILE_CELLS * dLon;
  return { south, west, north: south + TILE_CELLS * dLat, east: west + TILE_CELLS * dLon };
}

/** The tiles at a level that touch a box, row by row from the south-west. */
export function tilesFor(b: BBox, level: number): TileId[] {
  const sw = tileOf(b.south, b.west, level),
    ne = tileOf(b.north, b.east, level);
  const out: TileId[] = [];
  for (let y = sw.y; y <= ne.y; y++) for (let x = sw.x; x <= ne.x; x++) out.push({ level, x, y });
  return out;
}

/**
 * The finest level, from `finest` up, at which a box needs at most `maxTiles` tiles (the device preset's budget);
 * else the coarsest.
 */
export function levelFor(b: BBox, maxTiles = 16, finest = BASE_LEVEL): number {
  for (let level = finest; level < MAX_LEVEL; level++) if (tilesFor(b, level).length <= maxTiles) return level;
  return MAX_LEVEL;
}

/** Cell centres of a tile, row by row from the south-west: the points to fetch for it. */
export function tilePoints(t: TileId): { lat: number; lon: number }[] {
  const out: { lat: number; lon: number }[] = [];
  for (let r = 0; r < TILE_CELLS; r++) {
    for (let c = 0; c < TILE_CELLS; c++) out.push(cellCentre(t.x * TILE_CELLS + c, t.y * TILE_CELLS + r, t.level));
  }
  return out;
}

/** A tile's cell centres as a grid geometry (bbox from the first to the last centre). */
export function tileGeometry(t: TileId) {
  const first = cellCentre(t.x * TILE_CELLS, t.y * TILE_CELLS, t.level);
  const last = cellCentre((t.x + 1) * TILE_CELLS - 1, (t.y + 1) * TILE_CELLS - 1, t.level);
  return {
    bbox: { south: first.lat, west: first.lon, north: last.lat, east: last.lon },
    nx: TILE_CELLS,
    ny: TILE_CELLS,
  };
}

// ---------- Coarser levels from finer ones ----------
//
// A coarse cell's value is not the plain mean of the four finer cells under it. The server fits a smooth surface (a
// quadratic in x and y, by least squares) through the 4 × 4 finer cells around it, its own four and a ring of
// neighbours, and takes the surface's value at the cell centre. That keeps gradients and peaks that a box average
// flattens, and the neighbours keep it continuous from one coarse cell to the next. Gusts keep the strongest of the
// four; wind is fitted as its east and north parts (a vector), so 350° and 10° give north, not south.

export const AGGREGATION: Record<TileVariable, 'smooth' | 'max' | 'vector'> = {
  temperature: 'smooth',
  windSpeed: 'vector',
  windDirection: 'vector',
  windGust: 'max',
  precipitation: 'smooth',
  rain: 'smooth',
  snowfall: 'smooth',
  cloudCover: 'smooth',
  freezingLevel: 'smooth',
  cloudBase: 'smooth',
  cloudTop: 'smooth',
  snowfallSum: 'smooth',
  rainSum: 'smooth',
  windSpeedMax: 'vector',
  windDirectionDominant: 'vector',
  windGustMax: 'max',
  temperatureMax: 'smooth',
  temperatureMin: 'smooth',
  snowDepth: 'smooth',
  newSnowDepth: 'smooth',
  snowWetness: 'smooth',
  driftIndex: 'smooth',
  uvIndexMax: 'smooth',
  // Wind aloft as east and north parts: a smooth fit of each is a fit of the vector.
  ...(Object.fromEntries(ALOFT_VARIABLES.map((v) => [v, 'smooth'])) as Record<AloftVariable, 'smooth'>),
};

/** Speed and direction pairs fitted together as a vector. */
const VECTORS: [TileVariable, TileVariable][] = [
  ['windSpeed', 'windDirection'],
  ['windSpeedMax', 'windDirectionDominant'],
];

/** A fit may overshoot near a sharp edge: clamp to what the variable can be. */
const BOUNDS: Partial<Record<TileVariable, [number, number]>> = {
  precipitation: [0, Infinity],
  rain: [0, Infinity],
  snowfall: [0, Infinity],
  cloudCover: [0, 100],
  freezingLevel: [0, Infinity],
  cloudBase: [0, Infinity],
  cloudTop: [0, Infinity],
  snowfallSum: [0, Infinity],
  rainSum: [0, Infinity],
  snowDepth: [0, Infinity],
  newSnowDepth: [0, Infinity],
  snowWetness: [0, 100],
  driftIndex: [0, Infinity],
  uvIndexMax: [0, Infinity],
};

type Sample = { x: number; y: number; z: number };

/** Solve a small linear system (Gaussian elimination, partial pivoting). Undefined when singular. */
function solve(A: number[][], b: number[]): number[] | undefined {
  const n = b.length,
    M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return undefined;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n);
  for (let r = n - 1; r >= 0; r--) {
    let v = M[r][n];
    for (let k = r + 1; k < n; k++) v -= M[r][k] * x[k];
    x[r] = v / M[r][r];
  }
  return x;
}

/**
 * The value at (0, 0) of the quadratic surface z = a + bx + cy + dx² + exy + fy² that best fits the samples. With too
 * few samples for a surface (or ones on a line), the mean of the samples inside the cell (|x|, |y| < 1), else of all.
 */
export function fitCentre(samples: Sample[]): number {
  const ok = samples.filter((s) => Number.isFinite(s.z));
  if (!ok.length) return NaN;
  const inner = ok.filter((s) => Math.abs(s.x) < 1 && Math.abs(s.y) < 1);
  const mean = (xs: Sample[]) => xs.reduce((a, s) => a + s.z, 0) / xs.length;
  const fallback = inner.length ? mean(inner) : mean(ok);
  if (ok.length < 8 || inner.length < 2) return fallback;
  const A = Array.from({ length: 6 }, () => new Array<number>(6).fill(0)),
    b = new Array<number>(6).fill(0);
  for (const { x, y, z } of ok) {
    const f = [1, x, y, x * x, x * y, y * y];
    for (let i = 0; i < 6; i++) {
      b[i] += f[i] * z;
      for (let j = 0; j < 6; j++) A[i][j] += f[i] * f[j];
    }
  }
  return solve(A, b)?.[0] ?? fallback;
}

/** The four tiles one level down that make up a tile. */
export const childrenOf = (t: TileId): TileId[] =>
  [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([dx, dy]) => ({ level: t.level - 1, x: 2 * t.x + dx, y: 2 * t.y + dy }));

export const parentOf = (t: TileId): TileId => ({ level: t.level + 1, x: Math.floor(t.x / 2), y: Math.floor(t.y / 2) });

/** Offsets of the 4 × 4 finer cells around a coarse cell, in finer cells from its first (south-west) finer cell. */
const WINDOW: [number, number][] = [];
for (let dj = -1; dj <= 2; dj++) for (let di = -1; di <= 2; di++) WINDOW.push([di, dj]);
/** The four finer cells under the coarse cell, as indexes into WINDOW. */
const INNER = WINDOW.flatMap(([di, dj], k) => (di >= 0 && di <= 1 && dj >= 0 && dj <= 1 ? [k] : []));
/**
 * With all 16 finer cells there, the fitted surface's centre value is a fixed weighted sum of them (least squares is
 * linear in the values): the weights, worked out once from fitCentre itself.
 */
const FULL_WEIGHTS = WINDOW.map((_, k) =>
  fitCentre(WINDOW.map(([di, dj], m) => ({ x: di - 0.5, y: dj - 0.5, z: m === k ? 1 : 0 }))),
);
/** The centre value from the 16 finer values: the weighted sum when all are there, else the full fit. */
function fitWindow(zs: number[]): number {
  let sum = 0;
  for (let m = 0; m < zs.length; m++) {
    if (!Number.isFinite(zs[m]))
      return fitCentre(WINDOW.map(([di, dj], n) => ({ x: di - 0.5, y: dj - 0.5, z: zs[n] })));
    sum += FULL_WEIGHTS[m] * zs[m];
  }
  return sum;
}

/**
 * A tile one level up, from the finer tiles under and around it (`get` returns a finer tile, or undefined where there
 * is none). Finer tiles with other times than the first one found are left out.
 */
export function aggregateTile<G extends TileGrid>(parent: TileId, get: (t: TileId) => G | undefined): G {
  const any = childrenOf(parent)
    .map(get)
    .find((g) => g);
  if (!any) throw new Error('aggregateTile: no finer tiles');
  const N = TILE_CELLS,
    level = parent.level - 1,
    run = any.times.join();
  const tiles = new Map<string, G | undefined>();
  const tile = (t: TileId) => {
    const k = tileKey(t);
    if (!tiles.has(k)) {
      const g = get(t);
      tiles.set(k, g && g.times.join() === run ? g : undefined);
    }
    return tiles.get(k);
  };
  const vars = Object.keys(any.values) as TileVariable[];
  const values: TileGrid['values'] = {};
  for (const v of vars) values[v] = any.times.map(() => new Array<number>(N * N).fill(NaN));
  const pairs = VECTORS.filter(([s, d]) => values[s] && values[d]);
  // Where each coarse cell's 16 finer cells are (their tile and index), found once for all hours and variables.
  const refs = Array.from({ length: N * N }, (_, k) => {
    const fi0 = 2 * (parent.x * N + (k % N)),
      fj0 = 2 * (parent.y * N + Math.floor(k / N));
    return WINDOW.map(([di, dj]) => {
      const fi = fi0 + di,
        fj = fj0 + dj,
        id = { level, x: Math.floor(fi / N), y: Math.floor(fj / N) };
      return { g: tile(id), i: (fj - id.y * N) * N + (fi - id.x * N) };
    });
  });
  const zs = new Array<number>(WINDOW.length),
    us = new Array<number>(WINDOW.length),
    ws = new Array<number>(WINDOW.length);
  for (let t = 0; t < any.times.length; t++) {
    for (let k = 0; k < N * N; k++) {
      const ref = refs[k];
      for (const v of vars) {
        const rule = AGGREGATION[v];
        if (rule === 'vector') continue;
        for (let m = 0; m < ref.length; m++) zs[m] = ref[m].g?.values[v]?.[t]?.[ref[m].i] ?? NaN;
        let x: number;
        if (rule === 'max') {
          const xs = INNER.map((m) => zs[m]).filter(Number.isFinite);
          x = xs.length ? Math.max(...xs) : NaN;
        } else {
          x = fitWindow(zs);
          const lim = BOUNDS[v];
          if (lim && Number.isFinite(x)) x = Math.min(lim[1], Math.max(lim[0], x));
        }
        values[v]![t][k] = x;
      }
      for (const [sv, dv] of pairs) {
        // Wind blows towards -(sin, cos) of where it comes from; fit east and north parts, then back.
        for (let m = 0; m < ref.length; m++) {
          const g = ref[m].g,
            sp = g?.values[sv]?.[t]?.[ref[m].i] ?? NaN,
            dir = ((g?.values[dv]?.[t]?.[ref[m].i] ?? NaN) * Math.PI) / 180;
          us[m] = -sp * Math.sin(dir);
          ws[m] = -sp * Math.cos(dir);
        }
        const u = fitWindow(us),
          w = fitWindow(ws);
        values[sv]![t][k] = Math.hypot(u, w);
        values[dv]![t][k] = ((Math.atan2(-u, -w) * 180) / Math.PI + 360) % 360;
      }
    }
  }
  const { bbox, nx, ny } = tileGeometry(parent);
  return { ...any, bbox, nx, ny, values, aloft: undefined } as G;
}

// ---------- Stitching ----------

/**
 * Tiles of one model, level and run as one grid over the rectangle they span. Cells no tile covers are NaN (the
 * renderers and samplers treat NaN as missing). Wind aloft is dropped: it comes per point, not per tile.
 */
export function mergeGrids<G extends TileGrid>(tiles: { id: TileId; grid: G }[]): G | undefined {
  if (!tiles.length) return undefined;
  const level = tiles[0].id.level;
  if (tiles.some((t) => t.id.level !== level)) throw new Error('mergeGrids: tiles from different levels');
  const x0 = Math.min(...tiles.map((t) => t.id.x)),
    x1 = Math.max(...tiles.map((t) => t.id.x));
  const y0 = Math.min(...tiles.map((t) => t.id.y)),
    y1 = Math.max(...tiles.map((t) => t.id.y));
  const N = TILE_CELLS,
    nx = (x1 - x0 + 1) * N,
    ny = (y1 - y0 + 1) * N;
  // Empty tiles (sea, abroad) have no times: the times come from one that has them.
  const base = tiles.find((t) => t.grid.times.length)?.grid ?? tiles[0].grid;
  const vars = [...new Set(tiles.flatMap((t) => Object.keys(t.grid.values)))] as TileVariable[];
  const values: TileGrid['values'] = {};
  for (const v of vars) values[v] = base.times.map(() => new Float32Array(nx * ny).fill(NaN) as unknown as number[]);
  for (const { id, grid } of tiles) {
    const ox = (id.x - x0) * N,
      oy = (id.y - y0) * N;
    for (const v of vars) {
      const src = grid.values[v];
      if (!src) continue;
      for (let t = 0; t < base.times.length; t++) {
        const from = src[t],
          to = values[v]![t];
        if (!to) continue;
        if (!from) continue;
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) to[(oy + r) * nx + ox + c] = from[r * N + c] ?? NaN;
      }
    }
  }
  const sw = tileGeometry({ level, x: x0, y: y0 }).bbox,
    ne = tileGeometry({ level, x: x1, y: y1 }).bbox;
  return {
    ...base,
    bbox: { south: sw.south, west: sw.west, north: ne.north, east: ne.east },
    nx,
    ny,
    values,
    aloft: undefined,
  } as G;
}

// ---------- The tile file: JSON ----------
//
// One JSON object: the header fields (tile, model, source, times, vars, …) and `values`, each variable as one array per
// time of the tile's 16 × 16 cells, row by row from the south-west, null where missing. Each number is rounded to its
// variable's step (TILE_STEP), so a file holds no false precision and compresses well. Compressed when stored and sent
// (compression.ts: gzip today), readable with any JSON tool once unpacked.

/**
 * Resolution of each variable in the tile file: what the sources give (Open-Meteo rounds to 0.1), no finer, so the
 * fitted coarse levels compress as well as the fetched ones.
 */
export const TILE_STEP: Record<TileVariable, number> = {
  temperature: 0.1, // °C
  windSpeed: 0.1, // m/s
  windGust: 0.1,
  windDirection: 1, // °
  precipitation: 0.1, // mm
  rain: 0.1,
  snowfall: 0.1, // cm
  cloudCover: 1, // %
  freezingLevel: 1, // m
  cloudBase: 1,
  cloudTop: 1,
  snowfallSum: 0.1, // cm
  rainSum: 0.1, // mm
  windSpeedMax: 0.1,
  windGustMax: 0.1,
  windDirectionDominant: 1,
  temperatureMax: 0.1,
  temperatureMin: 0.1,
  snowDepth: 0.1, // cm
  newSnowDepth: 0.1,
  snowWetness: 0.1, // %
  driftIndex: 0.1,
  uvIndexMax: 0.1,
  // Wind aloft: 0.1 m/s; level heights to the metre.
  ...(Object.fromEntries(ALOFT_VARIABLES.map((v) => [v, v.startsWith('aloftZ') ? 1 : 0.1])) as Record<
    AloftVariable,
    number
  >),
};

/**
 * The tile file's format and lattice, kept in the manifest per model and product: a build in another format is built
 * again. 'json': JSON on the lattice from 57.6 °N, 4.2 °E; 'json-global': the same JSON on the global lattice.
 */
export const TILE_FORMAT = 'json-global';

export type TileHeader = {
  tile: TileId;
  model: WeatherModel;
  source: string;
  fetchedAt: string;
  /** When the model run that made these values started (ISO UTC), if known. */
  run?: string;
  times: string[];
  vars: TileVariable[];
};

/** A tile file as it is stored (before compression). */
export type TileFile = TileHeader & { values: Partial<Record<TileVariable, (number | null)[][]>> };

/** A tile as a file (UTF-8 JSON): all its variables, or only `only` (the ones a map layer needs). */
export function encodeTile(id: TileId, g: TileGrid, opts: { run?: string; only?: TileVariable[] } = {}): Uint8Array {
  const vars = (Object.keys(g.values) as TileVariable[]).filter(
    (v) => g.values[v] && (!opts.only || opts.only.includes(v)),
  );
  const cells = TILE_CELLS * TILE_CELLS;
  const values: TileFile['values'] = {};
  for (const v of vars) {
    const per = Math.round(1 / TILE_STEP[v]); // 10 for a step of 0.1: x rounds to Math.round(x * 10) / 10
    values[v] = g.times.map((_, t) => {
      const row = g.values[v]![t];
      return Array.from({ length: cells }, (_, k) => {
        const x = row?.[k];
        return x == null || !Number.isFinite(x) ? null : Math.round(x * per) / per;
      });
    });
  }
  const file: TileFile = {
    tile: id,
    model: g.model,
    source: g.source,
    fetchedAt: g.fetchedAt,
    run: opts.run,
    times: g.times,
    vars,
    values,
  };
  return new TextEncoder().encode(JSON.stringify(file));
}

/**
 * Read a tile file (unpacked). `compact` keeps each time step as a Float32Array (half the memory of plain numbers; the
 * app keeps many tiles), typed as number[] like the rest of WeatherGrid: only read by index and length. Missing values
 * (null in the file) become NaN.
 */
export function decodeTile<G extends TileGrid = WeatherGrid>(
  bytes: Uint8Array | string,
  opts: { compact?: boolean } = {},
): { header: TileHeader; grid: G } {
  const file = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes)) as TileFile;
  const { values: raw, ...header } = file;
  const values: TileGrid['values'] = {};
  for (const v of header.vars) {
    values[v] = (raw[v] ?? []).map((row) => {
      const out = opts.compact ? (new Float32Array(row.length) as unknown as number[]) : new Array<number>(row.length);
      for (let k = 0; k < row.length; k++) out[k] = row[k] ?? NaN;
      return out;
    });
  }
  const { bbox, nx, ny } = tileGeometry(header.tile);
  return {
    header,
    grid: {
      model: header.model,
      source: header.source,
      fetchedAt: header.fetchedAt,
      bbox,
      nx,
      ny,
      times: header.times,
      values,
    } as G,
  };
}

// ---------- Where tiles live: one address per model run ----------
//
// Tiles are written once per model run and never change, so a CDN or the device may keep them for good; a new run
// gets new addresses. The manifest (short-lived) says which run is the latest of each model and where the core file is.

/** A run's start (ISO UTC) as a short key: 2026-12-09T08:00:00Z → 20261209T08Z. */
export const runKey = (run: string) => `${run.slice(0, 13).replace(/[-:]/g, '')}Z`;

/** Path of a tile file, relative to the conditions base URL. */
export const tilePath = (model: string, run: string, group: TileGroup, t: TileId) =>
  `tiles/${model}/${runKey(run)}/${group}/${t.level}/${t.x}/${t.y}.json`;

/** A day (YYYY-MM-DD) as a key: 20261209. */
export const dayKey = (day: string) => day.replace(/-/g, '');

/** Path of a daily tile: one file per product and tile with all its variables, written once a day. */
export const dailyPath = (product: string, day: string, t: TileId) =>
  `daily/${product}/${dayKey(day)}/${t.level}/${t.x}/${t.y}.json`;

/** Which daily product holds which variables (the app loads only the product a layer needs). */
export const DAILY_PRODUCTS: Record<string, DailyVariable[]> = {
  'met-nordic-daily': [
    'snowfallSum',
    'rainSum',
    'windSpeedMax',
    'windGustMax',
    'windDirectionDominant',
    'temperatureMax',
    'temperatureMin',
  ],
  senorge: ['snowDepth', 'newSnowDepth', 'snowWetness'],
  snowgrid: ['snowDepth'],
  'uv-daily': ['uvIndexMax'],
};

/** Daily tiles back as the DailyGrid the app's history code reads. */
export function dailyFromTiles(g: TileGrid, forecastFrom?: string): DailyGrid {
  const { id: _id, ...product } = g.model;
  return {
    source: g.source,
    fetchedAt: g.fetchedAt,
    product: { id: g.model.id, ...product },
    bbox: g.bbox,
    nx: g.nx,
    ny: g.ny,
    days: g.times,
    forecastFrom,
    values: g.values as DailyGrid['values'],
  };
}

export type ManifestDaily = {
  /** The day of the latest build (Oslo time) and the ones before it still kept (newest first). */
  day: string;
  days: string[];
  /** The first and last day its tiles hold (YYYY-MM-DD); days from `forecastFrom` on are forecasts. */
  from: string;
  to: string;
  forecastFrom?: string;
  name: string;
  /** Where it was built: the first region's box (older apps read this), and every region's. */
  built?: BBox;
  builtAll?: BBox[];
  builtAt: string;
  /** Tiles that failed in the latest build: it is tried again within the day. */
  failed?: number;
  /** TILE_FORMAT of its tiles; absent: the 16-bit files of before (built again). */
  format?: string;
};

/** What a model run holds, so the app knows before any tile is in (docs/PLAN-drop-bundle.md, decision B). */
export type RunContents = {
  /** The hourly variables with values anywhere. A model may lack some: ICON-CH has no cloud base or top. */
  vars: WeatherVariable[];
  /** The first and last hour with values (ISO UTC), and the last hourly one where the steps then widen to 3 hours. */
  hours: { from: string; to: string; coarseFrom?: string };
};

/**
 * What a run holds, read from its tiles (the builder gives the coarsest level's: few, and together they cover all).
 * A tile names every variable of its group, all missing where the model has none, so only values count. Undefined
 * when no tile has any.
 */
export function runContents(grids: TileGrid[]): RunContents | undefined {
  const vars = new Set<WeatherVariable>();
  const times = new Set<string>();
  for (const g of grids)
    for (const [v, steps] of Object.entries(g.values) as [WeatherVariable, number[][]][])
      steps.forEach((row, t) => {
        if (!row.some(Number.isFinite)) return;
        vars.add(v);
        times.add(g.times[t]);
      });
  const at = [...times].sort();
  if (!at.length) return undefined;
  const coarseFrom = at.find((t, i) => Date.parse(at[i + 1]) - Date.parse(t) > 3600e3);
  return { vars: [...vars].sort(), hours: { from: at[0], to: at[at.length - 1], coarseFrom } };
}

export type ManifestModel = RunContents & {
  /** The latest run with tiles, and the ones before it still kept (newest first). */
  run: string;
  runs: string[];
  /**
   * When the source had the latest run, and how often the source has a new one (the builder may build fewer:
   * BUILD_MIN_HOURS).
   */
  availableAt: string;
  everySec: number;
  /**
   * Where all levels were built ahead; elsewhere tiles are built when first asked for. `built` is the first region's
   * box (older apps read only this), `builtAll` every region's.
   */
  built?: BBox;
  builtAll?: BBox[];
  builtAt?: string;
  /**
   * The model's finest level (finestLevel of its grid: 0 for 1 km models, 3 for the others): built ahead over
   * `builtAll`, and the finest the app asks for. Absent: BASE_LEVEL.
   */
  finest?: number;
  /** TILE_FORMAT of its tiles; absent: the 16-bit files of before (built again). */
  format?: string;
};

export type CoreEntry = { path: string; generatedAt: string; box?: BBox; source?: string };

/**
 * How far around the map the core files' parts are loaded (docs/PLAN-footprints.md, decision B): the forecasts of the
 * next valleys and the next country, for a trip planned from home.
 */
export const CORE_NEAR_KM = 300;

/**
 * The core files to load near a box (the map, or the place it opens at): each part whose box meets it grown by
 * CORE_NEAR_KM, and every part without a box (older builders: one file per country). Without a box: all of them.
 */
export function coresNear(m: ConditionsManifest, near?: BBox): (CoreEntry & { part: string })[] {
  const files: Record<string, CoreEntry> = m.cores ?? (m.core ? { no: m.core } : {});
  const all = Object.entries(files).map(([part, c]) => ({ ...c, part }));
  if (!near) return all;
  const g = growBox(near, CORE_NEAR_KM);
  return all.filter(
    (c) => !c.box || (c.box.south <= g.north && c.box.north >= g.south && c.box.west <= g.east && c.box.east >= g.west),
  );
}

export type ConditionsManifest = {
  generatedAt: string;
  models: Record<string, ManifestModel>;
  /** Norway's avalanche part (Varsom's core file): the oldest apps read only this. */
  core?: { path: string; generatedAt: string };
  /**
   * Every part's core file, by part (docs/PLAN-footprints.md, decision B): an avalanche service's (`varsom`, `slf`), an
   * EAWS member's (`AT-07`, `IT-32-BZ`), an observation source's (`regobs`). Its box, so the app loads only the parts
   * near the map, and the source it came from. Older builders: one per country (`no`, `se`, `ch`, `at`), no box.
   */
  cores?: Record<string, CoreEntry>;
  /** Daily history and the snow model, by product (met-nordic-daily, senorge). */
  daily?: Record<string, ManifestDaily>;
  /** The release the builder that last wrote this runs (WHITELARK_VERSION), absent outside a released image. */
  builder?: string;
};

/**
 * A manifest with only what says what it holds (`hours` of a model, `from` of a daily product). One kept on the device
 * from before builders wrote that (the last copy, an offline pack's) can't be read: its weather is left out.
 */
export function readableManifest(m: ConditionsManifest): ConditionsManifest {
  const models = Object.entries(m.models).filter(([, x]) => x.hours && x.vars);
  const daily = Object.entries(m.daily ?? {}).filter(([, x]) => x.from && x.to);
  return { ...m, models: Object.fromEntries(models), daily: Object.fromEntries(daily) };
}

/**
 * May a manifest's reader still ask for this file (a path under the conditions API)? No for a tile of a model run or a
 * day the manifest no longer lists, or a core file it no longer names: a device can drop those. Yes for anything else.
 */
export function namedBy(m: ConditionsManifest): (path: string) => boolean {
  const sets = new Set<string>();
  for (const [id, x] of Object.entries(m.models))
    for (const run of [x.run, ...(x.runs ?? [])]) sets.add(`tiles/${id}/${runKey(run)}`);
  for (const [id, x] of Object.entries(m.daily ?? {}))
    for (const day of [x.day, ...(x.days ?? [])]) sets.add(`daily/${id}/${dayKey(day)}`);
  const cores = new Set([m.core, ...Object.values(m.cores ?? {})].map((c) => c?.path));
  return (path) => {
    if (path.startsWith('core/')) return cores.has(path);
    if (!/^(tiles|daily)\//.test(path)) return true;
    return sets.has(path.split('/', 3).join('/'));
  };
}
