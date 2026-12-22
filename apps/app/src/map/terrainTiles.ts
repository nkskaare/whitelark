// Terrain overlays computed on the device from elevation tiles, as RGBA pixels (analysisProtocol.ts hands them to
// MapLibre, from a worker, terrainWorker.ts, where the browser has one):
//   slope    slope-angle classes
//   danger   slopes matching today's avalanche problems (dangerContext)
//   aspect   the way slopes face, 8 sectors (slopes of 10° and more)
//   field    a height field (e.g. freezing level) or a layer of air (cloud) against the terrain (fieldContext)
//   filter   the terrain filter's rules (filterContext)
//   sun      sun or shade on the terrain at a time: facing the sun, cast shadows, clouds (sunContext)
// The analysis itself lives in @whitelark/core (pure functions). No DOM and no MapLibre here: the same code runs on the
// main thread (point queries, and tiles where there is no worker) and in the worker, each with its own caches and
// its own copy of the contexts.
// The map's tiles are drawn by the graphics card (renderTileGl, terrainGl.ts, at the end of this file). renderTile
// draws the same pictures on the CPU: kept as the reference to check the shaders against (whitelarkTiles.compareTile).
import { aspectBits, gridUniforms, MAX_FORECASTS, MAX_PROBLEMS, TerrainGl, type TilePlace } from './terrainGl';
import {
  analyseTerrain,
  hexToRgba,
  matchingProblems,
  matchesRule,
  matchingRule,
  ruleColor,
  type TerrainRule,
  pointInRing,
  sampleField,
  sampleFieldCubic,
  sampleLayer,
  type TerrainCell,
  type GridGeometry,
  scaleColor,
  incidence,
  sunPosition,
  sunValue,
  sunContrast,
  sunTable,
  SUN_CONTRAST_STEPS,
  SUN_BANDS,
  twilightValue,
  type AvalancheForecast,
  type ForecastRegion,
  type Scale,
  type PhaseEstimator,
  type PhaseInput,
  type WeatherVariable,
  DEFAULT_SCALES,
  type ScaleId,
  TERRAIN_MAX_ZOOM,
  TERRAINS,
  type TerrainSource,
  TRIAL_TERRAINS,
} from '@whitelark/core';
import { type HeightTile, terrainTile } from './terrainFetch';
import { fetchTile } from './tileFetch';

const SIZE = 256;

/** Where elevation tiles (Terrarium pictures, 256 px) come from: the network or an offline pack. */
export type DemProvider = {
  id: string;
  maxZoom: number;
  /** The caller's own copy, free to hand on; undefined when the provider has no tile there. */
  tile(z: number, x: number, y: number, signal: AbortSignal): Promise<HeightTile | undefined>;
};

/**
 * The terrain sources' own tiles, downloaded once on the main thread. The 3D terrain, the relief shading (two map sources, through
 * `whitelark-dem://`) and the terrain layers' worker (which asks this thread) all read the same tiles: requests at the
 * same time share one download, and the last DEM_KEEP tiles stay. A download is cancelled once everyone waiting for it
 * has given up. Each caller gets its own copy of the bytes (about 100 kB), free to hand on.
 */
const DEM_KEEP = 300;
type DemDownload = { p: Promise<ArrayBuffer | undefined>; ac: AbortController; users: number; done: boolean };
const demDownloads = new Map<string, DemDownload>();

function download(
  s: TerrainSource,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
): Promise<ArrayBuffer | undefined> {
  const url = `${s.id}/${z}/${x}/${y}`;
  let d = demDownloads.get(url);
  if (d) {
    demDownloads.delete(url); // most recently used last
    demDownloads.set(url, d);
  } else {
    const ac = new AbortController();
    const p = fetchTile(s.tiles, z, x, y, ac.signal);
    const nd: DemDownload = (d = { p, ac, users: 0, done: false });
    p.then(
      () => {
        nd.done = true;
      },
      () => {
        if (demDownloads.get(url) === nd) demDownloads.delete(url);
      },
    );
    demDownloads.set(url, nd);
    for (const [k, o] of demDownloads) {
      if (demDownloads.size <= DEM_KEEP) break;
      if (o.done) demDownloads.delete(k);
    }
  }
  const dl = d;
  if (dl.done) return dl.p.then((b) => b?.slice(0));
  if (signal.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
  dl.users++;
  return new Promise((resolve, reject) => {
    let left = false;
    const leave = () => {
      if (left) return false;
      left = true;
      dl.users--;
      signal.removeEventListener('abort', give);
      return true;
    };
    const give = () => {
      if (!leave()) return;
      if (dl.users === 0 && !dl.done) {
        if (demDownloads.get(url) === dl) demDownloads.delete(url);
        dl.ac.abort();
      }
      reject(new DOMException('aborted', 'AbortError'));
    };
    signal.addEventListener('abort', give, { once: true });
    dl.p.then(
      (b) => {
        if (leave()) resolve(b?.slice(0));
      },
      (e) => {
        if (leave()) reject(e);
      },
    );
  });
}

/** The terrain sources in use: the app's own, or on a development server others to try (`?terrain=direct`,
 *  docs/PLAN-lidar.md). Packs always take the app's own. */
export const activeTerrains: TerrainSource[] =
  (import.meta.env.DEV &&
    typeof location !== 'undefined' &&
    TRIAL_TERRAINS[new URLSearchParams(location.search).get('terrain') ?? '']) ||
  TERRAINS;

export const onlineDem: DemProvider = {
  id: 'online',
  maxZoom: TERRAIN_MAX_ZOOM,
  tile: (z, x, y, signal) => terrainTile(z, x, y, signal, download, activeTerrains),
};

let dem: DemProvider = onlineDem;
export function setDemProvider(p: DemProvider) {
  if (p.id !== dem.id) {
    demCache.clear();
    analysisCache.clear();
    shadeCache.clear();
  }
  dem = p;
}

/** The terrain filter's rules (docs/PLAN-terrain-filter.md). Bump `version` and change the source URL to re-render. */
export const filterContext: { rules: TerrainRule[]; mix: boolean; version: number } = {
  rules: [],
  mix: false,
  version: 0,
};

/** Mutable context for the danger overlay. Bump `version` and change the source URL to re-render. */
export const dangerContext: { regions: ForecastRegion[]; forecasts: AvalancheForecast[]; version: number } = {
  regions: [],
  forecasts: [],
  version: 0,
};

/** Mutable context for the terrain-relative field overlay. Bump `version` and change the source URL to re-render. */
export const fieldContext: {
  grid?: GridGeometry;
  values?: ArrayLike<number | null>;
  /** For a layer of air: its top. Terrain between values and upper is inside the layer. */
  upper?: ArrayLike<number | null>;
  style?: { above: string; below: string; line: string; halo: string };
  /** Rain or snow on the terrain: values are precipitation (mm/h of water), split at height − margin. */
  phase?: {
    inputs: Partial<Record<WeatherVariable, ArrayLike<number | null>>>;
    estimator: PhaseEstimator;
    time: number;
    snow: Scale;
    rain: Scale;
    snowCmPerMm: number;
  };
  version: number;
} = { version: 0 };

/** Mutable context for the sun overlay: the time, the model (cast shadows or light), cloud cover then (0–100 per cell). */
export const sunContext: {
  time: number;
  model: 'shadows' | 'light';
  cloud?: { grid: GridGeometry; values: ArrayLike<number | null> };
  version: number;
} = {
  time: Date.now(),
  model: 'shadows',
  version: 0,
};

/** The colour scales in use (the user's, from scales.ts): set by whoever draws, before drawing. */
let tileScales: Record<ScaleId, Scale> = DEFAULT_SCALES;
export const setTileScales = (s: Record<ScaleId, Scale>) => {
  tileScales = s;
};
const analysisStyle = {
  get slope() {
    return tileScales.slope;
  },
  get aspect() {
    return tileScales.aspect;
  },
  get sun() {
    return tileScales.sun;
  },
  get danger() {
    return tileScales.danger;
  },
};

const demCache = new Map<string, Promise<Float32Array | undefined>>();

async function loadDem(z: number, x: number, y: number, signal: AbortSignal): Promise<Float32Array | undefined> {
  const key = `${dem.id}/${z}/${x}/${y}`;
  let p = demCache.get(key);
  if (!p) {
    const provider = dem;
    p = (async () => {
      const t = await provider.tile(z, x, y, signal);
      if (!t) return undefined;
      const bmp = t instanceof ImageBitmap ? t : await createImageBitmap(new Blob([t])); // PNG or WebP: the decoder sniffs the format
      const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
      const out = new Float32Array(SIZE * SIZE);
      for (let k = 0; k < out.length; k++) out[k] = px[4 * k] * 256 + px[4 * k + 1] + px[4 * k + 2] / 256 - 32768;
      return out;
    })();
    p.catch(() => demCache.delete(key));
    demCache.set(key, p);
    if (demCache.size > 400) demCache.delete(demCache.keys().next().value!);
  }
  return p;
}

const tileLat = (y: number, z: number) => {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
};
const tileLon = (x: number, z: number) => (x / 2 ** z) * 360 - 180;

function parse(url: string) {
  const m = url.match(/:\/\/(\d+)\/(\d+)\/(\d+)/);
  if (!m) throw new Error(`Bad tile url ${url}`);
  return { z: +m[1], x: +m[2], y: +m[3] };
}

type Analysis = { elev: Float32Array; lat: number; lon: number; slope: Float32Array; aspect: Float32Array };
/** Slope and aspect per tile: the same for every hour, so the sun layer doesn't redo them on each time step. */
const analysisCache = new Map<string, Analysis>();

async function analyse(url: string, signal: AbortSignal): Promise<Analysis | undefined> {
  const { z, x, y } = parse(url);
  if (z > dem.maxZoom) throw new Error('over max zoom');
  const key = `${dem.id}/${z}/${x}/${y}`;
  const hit = analysisCache.get(key);
  if (hit) {
    analysisCache.delete(key); // most recently used last
    analysisCache.set(key, hit);
    return hit;
  }
  const a = await analyseNew(z, x, y, signal);
  if (a) {
    analysisCache.set(key, a);
    if (analysisCache.size > 48) analysisCache.delete(analysisCache.keys().next().value!);
  }
  return a;
}

async function analyseNew(z: number, x: number, y: number, signal: AbortSignal): Promise<Analysis | undefined> {
  const elev = await loadDem(z, x, y, signal);
  if (!elev) return undefined;
  const lat = (tileLat(y, z) + tileLat(y + 1, z)) / 2;
  const lon = (tileLon(x, z) + tileLon(x + 1, z)) / 2;
  const pixelSizeM = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (SIZE * 2 ** z);
  return { elev, lat, lon, ...analyseTerrain({ width: SIZE, height: SIZE, data: elev, pixelSizeM }) };
}

/**
 * Elevation, slope and aspect at one point, from the same elevation tiles as the overlays (online or offline pack).
 * Slope uses Horn's method over the 3×3 pixels around the point at ~10 m per pixel (zoom 13 in Norway).
 */
export async function terrainAt(lat: number, lon: number): Promise<TerrainCell | undefined> {
  const z = Math.min(dem.maxZoom, 13),
    n = 2 ** z;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x = Math.floor(fx),
    y = Math.floor(fy);
  const px = Math.min(SIZE - 1, Math.floor((fx - x) * SIZE)),
    py = Math.min(SIZE - 1, Math.floor((fy - y) * SIZE));
  let elev: Float32Array | undefined;
  for (let attempt = 0; attempt < 2 && !elev; attempt++) {
    try {
      elev = await loadDem(z, x, y, new AbortController().signal);
      if (!elev) return undefined; // outside the pack
    } catch {
      // A shared download aborted by the map: try once more.
    }
  }
  if (!elev) return undefined;
  const at = (dx: number, dy: number) =>
    elev![Math.min(SIZE - 1, Math.max(0, py + dy)) * SIZE + Math.min(SIZE - 1, Math.max(0, px + dx))];
  const win = new Float32Array(9);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) win[(dy + 1) * 3 + dx + 1] = at(dx, dy);
  const pixelSizeM = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (SIZE * n);
  const { slope, aspect } = analyseTerrain({ width: 3, height: 3, data: win, pixelSizeM });
  return { elevation: Math.round(at(0, 0)), slopeDeg: slope[4], aspectDeg: aspect[4] };
}

/** Changes whenever the elevation source does (pack on/off), so cached point terrain can be refreshed. */
export const demSourceId = () => dem.id;
/** The elevation source itself (the worker asks the main thread's for pack tiles). */
export const currentDem = () => dem;

/**
 * Terrain against a height field: shade where terrain is above the field, and a haloed line where it crosses it.
 * The line is found by sign changes between neighbouring pixels, so it stays one line wide on any slope.
 */
async function fieldTile(url: string, signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  const { grid, values, upper, style, phase } = fieldContext;
  if (!grid || !values || (!style && !phase)) return out;
  const { z, x, y } = parse(url);
  if (z > dem.maxZoom) throw new Error('over max zoom');
  const { bbox } = grid;
  if (
    tileLon(x + 1, z) < bbox.west ||
    tileLon(x, z) > bbox.east ||
    tileLat(y, z) < bbox.south ||
    tileLat(y + 1, z) > bbox.north
  )
    return out;
  const elev = await loadDem(z, x, y, signal);
  if (!elev) return out;
  if (phase) return phaseTile(out, elev, grid, values, phase, z, x, y);
  // Terrain minus the field height. For a layer (base + top): terrain above the top counts as "below" again, so only
  // terrain inside the layer is shaded, and lines mark where the terrain enters it (base) and leaves it (top).
  const d = new Float32Array(SIZE * SIZE);
  for (let py = 0; py < SIZE; py++) {
    const lat = tileLat(y + (py + 0.5) / SIZE, z);
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px,
        lon = tileLon(x + (px + 0.5) / SIZE, z);
      if (upper) {
        const [lo, hi] = sampleLayer(grid, values, upper, lat, lon);
        d[k] = elev[k] - lo;
        if (d[k] > 0 && elev[k] > hi) d[k] = -1e-3;
      } else d[k] = elev[k] - sampleFieldCubic(grid, values, lat, lon);
    }
  }
  const [above, below, line, halo] = [style!.above, style!.below, style!.line, style!.halo].map(hexToRgba);
  outline(out, d, line, halo);
  for (let k = 0; k < d.length; k++)
    if (!Number.isNaN(d[k]) && out[4 * k + 3] === 0) out.set(d[k] > 0 ? above : below, 4 * k);
  return out;
}

/** A line (with a halo) where d changes sign: the terrain crossing a height. */
/** Draw where d changes sign: the line, with a halo beside it. */
function outline(out: Uint8ClampedArray, d: Float32Array, line: number[], halo: number[]) {
  const edge = new Uint8Array(SIZE * SIZE);
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px,
        v = d[k];
      if (Number.isNaN(v)) continue;
      if (
        (px < SIZE - 1 && v > 0 !== d[k + 1] > 0 && !Number.isNaN(d[k + 1])) ||
        (py < SIZE - 1 && v > 0 !== d[k + SIZE] > 0 && !Number.isNaN(d[k + SIZE]))
      )
        edge[k] = 1;
    }
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px;
      if (edge[k]) {
        out.set(line, 4 * k);
        continue;
      }
      const near =
        (px > 0 && edge[k - 1]) ||
        (px < SIZE - 1 && edge[k + 1]) ||
        (py > 0 && edge[k - SIZE]) ||
        (py < SIZE - 1 && edge[k + SIZE]);
      if (near) out.set(halo, 4 * k);
    }
}

/**
 * Rain or snow on the terrain: where it is precipitating, the phase estimator decides per pixel (from the terrain
 * height and the forecast there); snow in the snow colour for the same water as snow, rain in the rain colour, and a
 * line where it changes. The estimator is all that knows how; this only samples and paints.
 */
function phaseTile(
  out: Uint8ClampedArray<ArrayBuffer>,
  elev: Float32Array,
  grid: GridGeometry,
  values: ArrayLike<number | null>,
  p: NonNullable<typeof fieldContext.phase>,
  z: number,
  x: number,
  y: number,
) {
  const d = new Float32Array(SIZE * SIZE),
    mm = new Float32Array(SIZE * SIZE);
  const vars = Object.keys(p.inputs) as WeatherVariable[];
  const input: PhaseInput = { elevation: 0, lat: 0, lon: 0, time: p.time, weather: {} };
  for (let py = 0; py < SIZE; py++) {
    const lat = tileLat(y + (py + 0.5) / SIZE, z);
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px,
        lon = tileLon(x + (px + 0.5) / SIZE, z);
      mm[k] = sampleFieldCubic(grid, values, lat, lon);
      // Dry: nothing to split, and no line (it only matters where something falls).
      if (!(mm[k] >= 0.05)) {
        d[k] = NaN;
        continue;
      }
      input.elevation = elev[k];
      input.lat = lat;
      input.lon = lon;
      for (const v of vars) input.weather[v] = sampleFieldCubic(grid, p.inputs[v]!, lat, lon);
      d[k] = p.estimator.snowFraction(input) - 0.5; // > 0: mostly snow
    }
  }
  // No line: the band itself shows where the snow line is, and how unsure it is.
  for (let k = 0; k < d.length; k++) {
    if (Number.isNaN(d[k])) continue;
    const f = d[k] + 0.5; // share of snow
    if (f >= 1) out.set(scaleColor(p.snow, mm[k] * p.snowCmPerMm), 4 * k);
    else if (f <= 0) out.set(scaleColor(p.rain, mm[k]), 4 * k);
    else {
      // Sleet: the snow and rain colours for this amount, mixed by the share of snow.
      const sc = scaleColor(p.snow, mm[k] * p.snowCmPerMm),
        rc = scaleColor(p.rain, mm[k]);
      for (let c = 0; c < 4; c++) out[4 * k + c] = rc[c] + (sc[c] - rc[c]) * f;
    }
  }
  return out;
}

/**
 * The DEM tiles at one zoom covering a box, for marching rays over them: tiles in a flat array (no string keys) and
 * the highest elevation among them (a ray above it can stop). Coordinates are global pixels at that zoom.
 */
type Mosaic = { x0: number; y0: number; nx: number; ny: number; tiles: (Float32Array | undefined)[]; max: number };

const tileMax = new WeakMap<Float32Array, number>();
function maxOf(e: Float32Array) {
  let m = tileMax.get(e);
  if (m === undefined) {
    m = -Infinity;
    for (let k = 0; k < e.length; k++) if (e[k] > m) m = e[k];
    tileMax.set(e, m);
  }
  return m;
}

async function mosaic(
  z: number,
  west: number,
  south: number,
  east: number,
  north: number,
  signal: AbortSignal,
): Promise<Mosaic & { keys: string[] }> {
  const n = 2 ** z;
  const tx = (lon: number) => ((lon + 180) / 360) * n;
  const ty = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x0 = Math.floor(tx(west)),
    x1 = Math.floor(tx(east)),
    y0 = Math.floor(ty(north)),
    y1 = Math.floor(ty(south));
  const nx = x1 - x0 + 1,
    ny = y1 - y0 + 1;
  if (nx * ny > 25) throw new Error('too many tiles for the horizon');
  const tiles = await Promise.all(
    Array.from({ length: nx * ny }, (_, i) =>
      loadDem(z, x0 + (i % nx), y0 + Math.floor(i / nx), signal).catch(() => undefined),
    ),
  );
  let max = -Infinity;
  for (const t of tiles) if (t) max = Math.max(max, maxOf(t));
  const keys = tiles.map((_, i) => `${dem.id}/${z}/${x0 + (i % nx)}/${y0 + Math.floor(i / nx)}`);
  return { x0, y0, nx, ny, tiles, max, keys };
}

/** Elevation at global pixel (gx, gy) of a mosaic; NaN outside it. */
function mosaicAt(m: Mosaic, gx: number, gy: number) {
  const ix = Math.floor(gx),
    iy = Math.floor(gy);
  const tx = (ix >> 8) - m.x0,
    ty = (iy >> 8) - m.y0;
  if (tx < 0 || ty < 0 || tx >= m.nx || ty >= m.ny) return NaN;
  const t = m.tiles[ty * m.nx + tx];
  return t ? t[(iy & 255) * SIZE + (ix & 255)] : NaN;
}

const M_PER_DEG = 111320;

/** Let the browser draw and handle input between heavy tiles: tiles resolved together would otherwise run as one task. */
const yieldToBrowser = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * What a cast-shadow march needs for one tile (CPU and GPU alike): the coarser elevation around it towards the sun
 * (zoom ≤ 11, ~75 m), how far a shadow can reach, and the ray's step in that elevation's global pixels.
 */
async function horizonSetup(
  z: number,
  x: number,
  y: number,
  a: { elev: Float32Array; lat: number },
  sun: ReturnType<typeof sunPosition>,
  signal: AbortSignal,
) {
  const { elev, lat } = a;
  const tanA = Math.tan((sun.altitude * Math.PI) / 180);
  const cosLat = Math.cos((lat * Math.PI) / 180),
    az = (sun.azimuth * Math.PI) / 180;
  // Enough distance for the highest ground around to shade the lowest point in the tile.
  let lo = Infinity;
  for (let k = 0; k < elev.length; k += 7) if (elev[k] < lo) lo = elev[k];
  const reach = Math.min(25000, 1800 / tanA);
  const dLat = (Math.cos(az) * reach) / M_PER_DEG,
    dLon = (Math.sin(az) * reach) / (M_PER_DEG * cosLat);
  const w = tileLon(x, z),
    e = tileLon(x + 1, z),
    n = tileLat(y, z),
    s = tileLat(y + 1, z);
  const zh = Math.min(z, 11, dem.maxZoom);
  const m = await mosaic(
    zh,
    Math.min(w, w + dLon),
    Math.min(s, s + dLat),
    Math.max(e, e + dLon),
    Math.max(n, n + dLat),
    signal,
  );
  const maxDist = Math.min(reach, Math.max(0, (m.max - lo) / tanA));
  // Steps in global pixels at zh: east = +x, north = −y. Mercator keeps bearings, so the ray is a straight line.
  const pxM = (40075016.686 * cosLat) / (SIZE * 2 ** zh); // metres per pixel at zh
  return {
    m,
    tanA,
    maxDist,
    zh,
    dxM: Math.sin(az) / pxM,
    dyM: -Math.cos(az) / pxM,
    step0: Math.max(pxM, 30),
    f: 2 ** (zh - z), // tile pixel → global pixel at zh
    pixM: (40075016.686 * cosLat) / (SIZE * 2 ** z),
  };
}

/** Shadow masks by tile and hour: scrubbing back to an hour, or a cloud or colour change, reuses them. */
const shadeCache = new Map<string, Uint8Array>();

/**
 * Cast shadows for one tile on a half-resolution grid (1 = a ridge blocks the sun). Only points facing the sun are
 * marched (the rest face away: that is no cast shadow, and the paint tells it apart). Each ray steps towards the sun over coarser elevation (zoom ≤ 11, ~75 m), the step growing with
 * distance (far ridges cast wide shadows), and stops once it is above the highest terrain around.
 */
async function shadeMask(
  z: number,
  x: number,
  y: number,
  time: number,
  a: Analysis,
  sun: ReturnType<typeof sunPosition>,
  signal: AbortSignal,
) {
  const key = `${dem.id}/${z}/${x}/${y}/${time}`;
  const hit = shadeCache.get(key);
  if (hit) return hit;
  const { elev, slope, aspect } = a;
  const H = SIZE / 2,
    shade = new Uint8Array(H * H);
  const { m, tanA, maxDist, dxM, dyM, step0, f } = await horizonSetup(z, x, y, a, sun, signal);
  await yieldToBrowser();
  if (signal.aborted) throw new DOMException('aborted', 'AbortError');
  for (let qy = 0; qy < H; qy++)
    for (let qx = 0; qx < H; qx++) {
      const k = 2 * qy * SIZE + 2 * qx;
      if (incidence(slope[k], aspect[k], sun) <= 0) continue;
      const z0 = elev[k],
        gx = (x * SIZE + 2 * qx + 1) * f,
        gy = (y * SIZE + 2 * qy + 1) * f;
      for (let dist = step0; dist <= maxDist; dist += step0 * (1 + dist / 2500)) {
        const ray = z0 + dist * tanA + 2;
        if (ray > m.max) break;
        if (mosaicAt(m, gx + dxM * dist, gy + dyM * dist) > ray) {
          shade[qy * H + qx] = 1;
          break;
        }
      }
    }
  shadeCache.set(key, shade);
  if (shadeCache.size > 600) shadeCache.delete(shadeCache.keys().next().value!);
  return shade;
}

/**
 * Sun or shade on each pixel at the tile's own time (?t= in its URL, so a tile never mixes two hours), in the bands of
 * SUN_BANDS: night, facing away, a ridge's shadow, or lit by how squarely the sun hits (cloud pulls it to diffuse).
 */
/** Exported for diagnostics and benchmarks (e.g. comparing the GPU and CPU paths from the console). */
export async function sunTile(url: string, signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  const a = await analyse(url, signal);
  if (!a) return out;
  const { z, x, y } = parse(url);
  const { slope, aspect, lat, lon } = a;
  const time = Number(new URL(url).searchParams.get('t') ?? sunContext.time);
  const sun = sunPosition(time, lat, lon);
  const scale = analysisStyle.sun;
  if (sun.altitude <= 0) {
    const v = twilightValue(sun.altitude);
    if (v === SUN_BANDS.night) {
      const night = scaleColor(scale, 0);
      for (let k = 0; k < SIZE * SIZE; k++) out.set(night, 4 * k);
      return out;
    }
    // Twilight: every slope in the same shade, faded by cloud like any shade.
    const lut = sunLut(),
      top = SUN_CONTRAST_STEPS - 1,
      cloud = sunContext.cloud,
      px32 = new Uint32Array(out.buffer),
      vi = Math.round(v * 255);
    for (let py = 0; py < SIZE; py++) {
      const plat = tileLat(y + (py + 0.5) / SIZE, z);
      let row = top;
      for (let px = 0; px < SIZE; px++) {
        if (cloud && (px & 15) === 0) {
          const cc = sampleField(cloud.grid, cloud.values, plat, tileLon(x + (px + 0.5) / SIZE, z));
          row = Number.isFinite(cc) ? Math.round(sunContrast(cc / 100) * top) : top;
        }
        px32[py * SIZE + px] = lut[row * 256 + vi];
      }
    }
    return out;
  }
  const params = new URL(url).searchParams,
    light = params.get('m') === 'light';
  // Light model: no cast shadows, only which way slopes face, the sun's height and cloud.
  const shade = light ? new Uint8Array((SIZE * SIZE) / 4) : await shadeMask(z, x, y, time, a, sun, signal);
  await yieldToBrowser();
  if (signal.aborted) throw new DOMException('aborted', 'AbortError');
  const H = SIZE / 2,
    cloud = sunContext.cloud;
  const full = Math.sin(((sun.altitude + 30) * Math.PI) / 180);
  // Colours as a table (contrast rows × 256 band values), written a whole pixel at a time (no colour maths per pixel).
  const lut = sunLut(),
    top = SUN_CONTRAST_STEPS - 1;
  const px32 = new Uint32Array(out.buffer);
  // Incidence without trig per pixel: cos(zenith)·cos(slope) + sin(zenith)·sin(slope)·cos(sun azimuth − aspect).
  const R = Math.PI / 180,
    cz = Math.sin(sun.altitude * R),
    sz = Math.cos(sun.altitude * R);
  const ca = Math.cos(sun.azimuth * R),
    sa = Math.sin(sun.azimuth * R);
  for (let py = 0; py < SIZE; py++) {
    const plat = tileLat(y + (py + 0.5) / SIZE, z);
    // Cloud changes slowly across a tile: sample it every 16 pixels along the row.
    let row = top;
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px;
      const sl = slope[k] * R,
        as = aspect[k] * R;
      const inc = cz * Math.cos(sl) + sz * Math.sin(sl) * (ca * Math.cos(as) + sa * Math.sin(as));
      const blocked = inc > 0 && shade[(py >> 1) * H + (px >> 1)] === 1;
      if (cloud && (px & 15) === 0) {
        const cc = sampleField(cloud.grid, cloud.values, plat, tileLon(x + (px + 0.5) / SIZE, z));
        row = Number.isFinite(cc) ? Math.round(sunContrast(cc / 100) * top) : top;
      }
      px32[k] = lut[row * 256 + Math.round(sunValue(inc, full, blocked) * 255)];
    }
  }
  return out;
}

/** The sun colours as a table (see sunTable in core), rebuilt only when the scale changes. */
let lutFor: { scale: unknown; lut: Uint32Array<ArrayBuffer> } | undefined;
function sunLut() {
  if (lutFor?.scale !== analysisStyle.sun) lutFor = { scale: analysisStyle.sun, lut: sunTable(analysisStyle.sun) };
  return lutFor.lut;
}

/** Slopes below this get no aspect colour: on flat ground the way it faces means little. */
const ASPECT_MIN_SLOPE = 10;

/** Each forecast region's box, worked out once. */
const boxes = new WeakMap<ForecastRegion, { south: number; west: number; north: number; east: number }>();
const boxOf = (r: ForecastRegion) => {
  let b = boxes.get(r);
  if (!b) {
    const xs = r.polygon.map((q) => q[0]),
      ys = r.polygon.map((q) => q[1]);
    boxes.set(
      r,
      (b = { south: Math.min(...ys), north: Math.max(...ys), west: Math.min(...xs), east: Math.max(...xs) }),
    );
  }
  return b;
};

export type TileKind = 'slope' | 'danger' | 'aspect' | 'field' | 'filter' | 'sun';

/** The pixels of one overlay tile (RGBA, 256 × 256), from its URL (`whitelark-<kind>://z/x/y?…`). */
export function renderTile(kind: TileKind, url: string, signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>> {
  return RENDER[kind](url, signal);
}

const RENDER: Record<TileKind, (url: string, signal: AbortSignal) => Promise<Uint8ClampedArray<ArrayBuffer>>> = {
  sun: sunTile,

  aspect: async (url, signal) => {
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    const a = await analyse(url, signal);
    if (a)
      for (let k = 0; k < a.slope.length; k++)
        if (a.slope[k] >= ASPECT_MIN_SLOPE) out.set(scaleColor(analysisStyle.aspect, a.aspect[k]), 4 * k);
    return out;
  },

  field: fieldTile,

  slope: async (url, signal) => {
    const a = await analyse(url, signal);
    if (!a) return new Uint8ClampedArray(SIZE * SIZE * 4);
    const { slope } = a;
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (let k = 0; k < slope.length; k++) out.set(scaleColor(analysisStyle.slope, slope[k]), 4 * k);
    return out;
  },

  filter: async (url, signal) => {
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    const rules = filterContext.rules,
      a = rules.some((r) => !r.off) ? await analyse(url, signal) : undefined;
    if (!a) return out;
    // Each pixel in the colour of the first rule that is on and matches, or (mix) the mean of all that match.
    const { elev, slope, aspect } = a,
      colors = rules.map((r, i) => {
        const c = hexToRgba(ruleColor(r, i));
        return [c[0], c[1], c[2], 255];
      });
    const on = rules.map((r, i) => (r.off ? -1 : i)).filter((i) => i >= 0),
      px = [0, 0, 0, 255];
    for (let k = 0; k < slope.length; k++) {
      const cell = { slopeDeg: slope[k], aspectDeg: aspect[k], elevation: elev[k] };
      if (!filterContext.mix) {
        const i = matchingRule(cell, rules);
        if (i >= 0) out.set(colors[i], 4 * k);
        continue;
      }
      let n = 0;
      px[0] = px[1] = px[2] = 0;
      for (const i of on)
        if (matchesRule(cell, rules[i])) {
          n++;
          px[0] += colors[i][0];
          px[1] += colors[i][1];
          px[2] += colors[i][2];
        }
      if (n) {
        px[0] /= n;
        px[1] /= n;
        px[2] /= n;
        out.set(px, 4 * k);
      }
    }
    return out;
  },

  danger: async (url, signal) => {
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    const a = await analyse(url, signal);
    if (!a) return out;
    const { elev, slope, aspect } = a;
    const { z, x, y } = parse(url);
    // Each pixel gets its own forecast region: never a forecast painted over the border, into a neighbouring region or
    // country. Where the tile's corners and centre all lie in one region, that region for all of it; else a lookup per
    // block of BLOCK × BLOCK pixels (about 2 km at zoom 8, 150 m at zoom 12).
    const BLOCK = 8,
      west = tileLon(x, z),
      east = tileLon(x + 1, z),
      north = tileLat(y, z),
      south = tileLat(y + 1, z);
    const lonAt = (px: number) => west + ((px + 0.5) / SIZE) * (east - west);
    const latAt = (py: number) => {
      const n = Math.PI - (2 * Math.PI * (y + (py + 0.5) / SIZE)) / 2 ** z;
      return (180 / Math.PI) * Math.atan(Math.sinh(n));
    };
    const near = dangerContext.regions.filter((r) => {
      const b = boxOf(r);
      return b.north >= south && b.south <= north && b.east >= west && b.west <= east;
    });
    if (!near.length) return out;
    const regionAtPx = (px: number, py: number) => near.find((r) => pointInRing(lonAt(px), latAt(py), r.polygon));
    const probes = [
      [0, 0],
      [SIZE - 1, 0],
      [0, SIZE - 1],
      [SIZE - 1, SIZE - 1],
      [SIZE / 2, SIZE / 2],
    ].map(([px, py]) => regionAtPx(px, py));
    const whole = probes.every((r) => r === probes[0]) ? probes[0] : undefined;
    const forecastOf = new Map<string, AvalancheForecast | undefined>();
    const fcFor = (r?: ForecastRegion) => {
      if (!r) return undefined;
      if (!forecastOf.has(r.id))
        forecastOf.set(
          r.id,
          dangerContext.forecasts.find((f) => f.regionId === r.id),
        );
      return forecastOf.get(r.id);
    };
    for (let by = 0; by < SIZE; by += BLOCK) {
      for (let bx = 0; bx < SIZE; bx += BLOCK) {
        const fc = fcFor(whole ?? regionAtPx(bx + BLOCK / 2, by + BLOCK / 2));
        if (!fc || !fc.problems.length) continue;
        const [r, g, b] = scaleColor(analysisStyle.danger, fc.dangerLevel);
        for (let py = by; py < by + BLOCK; py++) {
          for (let px = bx; px < bx + BLOCK; px++) {
            const k = py * SIZE + px;
            const hits = matchingProblems(
              { slopeDeg: slope[k], aspectDeg: aspect[k], elevation: elev[k] },
              fc.problems,
            );
            if (hits.length) out.set([r, g, b, Math.min(230, 140 + 40 * hits.length)], 4 * k);
          }
        }
      }
    }
    return out;
  },
};

/**
 * Elevation at any point inside a box, from the same tiles as the overlays (online or offline pack), bilinear between
 * pixels. For models that need terrain away from map tiles: the point horizon (sun hours) and the local wind model.
 * NaN where there is no tile.
 */
export async function elevationSampler(
  z: number,
  west: number,
  south: number,
  east: number,
  north: number,
  signal: AbortSignal,
) {
  z = Math.min(z, dem.maxZoom);
  const m = await mosaic(z, west, south, east, north, signal);
  const n = 2 ** z * SIZE;
  const at = (lat: number, lon: number) => {
    const gx = ((lon + 180) / 360) * n - 0.5;
    const gy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - 0.5;
    const x0 = Math.floor(gx),
      y0 = Math.floor(gy),
      fx = gx - x0,
      fy = gy - y0;
    const a = mosaicAt(m, x0, y0),
      b = mosaicAt(m, x0 + 1, y0),
      c = mosaicAt(m, x0, y0 + 1),
      d = mosaicAt(m, x0 + 1, y0 + 1);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  return { at, max: m.max, pixelM: (40075016.686 * Math.cos((((south + north) / 2) * Math.PI) / 180)) / n };
}

/** Azimuth steps of a point horizon (every 3°). */
export const HORIZON_STEPS = 120;

/**
 * The horizon around a point: for each azimuth (HORIZON_STEPS, clockwise from north), the tangent of the highest
 * angle terrain reaches within 15 km (~75 m elevation, zoom 11). The sun is behind terrain when tan(altitude) is
 * below it. With the point's own elevation, slope and aspect (zoom 13).
 */
export async function pointHorizon(lat: number, lon: number, signal: AbortSignal) {
  const R = 15000,
    cosLat = Math.cos((lat * Math.PI) / 180);
  const dLat = R / M_PER_DEG,
    dLon = R / (M_PER_DEG * cosLat);
  const [s, here] = await Promise.all([
    elevationSampler(11, lon - dLon, lat - dLat, lon + dLon, lat + dLat, signal),
    terrainAt(lat, lon),
  ]);
  const z0 = (here?.elevation ?? s.at(lat, lon)) + 2;
  const tan = new Float32Array(HORIZON_STEPS);
  for (let a = 0; a < HORIZON_STEPS; a++) {
    const az = (a * 2 * Math.PI) / HORIZON_STEPS,
      de = Math.sin(az),
      dn = Math.cos(az);
    let best = -Infinity;
    for (let d = 60; d <= R; d += 30 * (1 + d / 1500)) {
      const e = s.at(lat + (dn * d) / M_PER_DEG, lon + (de * d) / (M_PER_DEG * cosLat));
      if (Number.isNaN(e) || (s.max - z0) / d <= best) break; // nothing further can rise higher
      best = Math.max(best, (e - z0) / d);
    }
    tan[a] = best;
  }
  return { tan, elevation: z0 - 2, slopeDeg: here?.slopeDeg ?? 0, aspectDeg: here?.aspectDeg ?? 0 };
}

// ---------- The same tiles on the graphics card (step 4b): what the app draws ----------

let glEngine: TerrainGl | undefined;
let glDem = '';
function terrainGl() {
  if (!glEngine || glEngine.lost) {
    glEngine = new TerrainGl();
    glDem = '';
  }
  if (glDem !== dem.id) {
    glEngine.clearDem();
    glDem = dem.id;
  }
  return glEngine;
}

const aborted = (signal: AbortSignal) => {
  if (signal.aborted) throw new DOMException('aborted', 'AbortError');
};

/** Where a tile lies, for shaders that sample a weather grid. */
const place = (z: number, x: number, y: number): TilePlace => ({
  mercNorth: Math.PI - (2 * Math.PI * y) / 2 ** z,
  mercSouth: Math.PI - (2 * Math.PI * (y + 1)) / 2 ** z,
  west: tileLon(x, z),
  east: tileLon(x + 1, z),
});

/**
 * One overlay tile drawn by the graphics card (terrainGl.ts), from its URL as renderTile: the same picture, as an
 * ImageBitmap ready for MapLibre. renderTile stays as the reference to check it against.
 */
export async function renderTileGl(kind: TileKind, url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const { z, x, y } = parse(url);
  if (z > dem.maxZoom) throw new Error('over max zoom');
  const gl = () => terrainGl();
  // Early outs that need no elevation.
  if (kind === 'filter' && !filterContext.rules.some((r) => !r.off)) return gl().empty();
  if (kind === 'field') {
    const { grid, values, style, phase } = fieldContext;
    if (!grid || !values || (!style && !phase)) return gl().empty();
    const { bbox } = grid;
    if (
      tileLon(x + 1, z) < bbox.west ||
      tileLon(x, z) > bbox.east ||
      tileLat(y, z) < bbox.south ||
      tileLat(y + 1, z) > bbox.north
    )
      return gl().empty();
  }
  const elev = await loadDem(z, x, y, signal);
  aborted(signal);
  const g = gl();
  if (!elev) return g.empty();
  const lat = (tileLat(y, z) + tileLat(y + 1, z)) / 2,
    lon = (tileLon(x, z) + tileLon(x + 1, z)) / 2;
  const pixM = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (SIZE * 2 ** z);
  const key = `${dem.id}/${z}/${x}/${y}`;
  const keep = new Set<number>();
  const layer = () => g.demLayer(key, elev, keep);

  switch (kind) {
    case 'slope':
      return g.draw('slope', layer(), pixM, (u) => u.scale('0', analysisStyle.slope));
    case 'aspect':
      return g.draw('aspect', layer(), pixM, (u) => u.scale('0', analysisStyle.aspect));
    case 'filter': {
      const rules = filterContext.rules.slice(0, 4);
      const r = new Float32Array(16),
        mask = new Int32Array(4),
        on = new Int32Array(4),
        col = new Float32Array(16);
      rules.forEach((rule, i) => {
        r.set([rule.slope[0], rule.slope[1], rule.minM ?? -1e30, rule.maxM ?? 1e30], 4 * i);
        mask[i] = rule.aspects.length && rule.aspects.length < 8 ? aspectBits(rule.aspects) : 0;
        on[i] = rule.off ? 0 : 1;
        const c = hexToRgba(ruleColor(rule, i));
        col.set([c[0], c[1], c[2], 255], 4 * i);
      });
      return g.draw('filter', layer(), pixM, (u) => {
        u.i('nRules', rules.length);
        u.fa('rule', r, 4);
        u.ia('ruleMask', mask);
        u.ia('ruleOn', on);
        u.fa('ruleColor', col, 4);
        u.i('mixed', filterContext.mix ? 1 : 0);
      });
    }
    case 'danger':
      return dangerGl(g, z, x, y, layer, pixM);
    case 'field':
      return fieldGl(g, z, x, y, layer, pixM);
    case 'sun':
      return sunGl(g, url, z, x, y, elev, lat, lon, layer, keep, pixM, signal);
  }
}

/** Danger: the forecast of each 8 × 8 block (as the CPU), and each forecast's problems as numbers. */
function dangerGl(g: TerrainGl, z: number, x: number, y: number, layer: () => number, pixM: number) {
  const BLOCK = 8,
    N = SIZE / BLOCK,
    west = tileLon(x, z),
    east = tileLon(x + 1, z),
    north = tileLat(y, z),
    south = tileLat(y + 1, z);
  const lonAt = (px: number) => west + ((px + 0.5) / SIZE) * (east - west);
  const latAt = (py: number) => tileLat(y + (py + 0.5) / SIZE, z);
  const near = dangerContext.regions.filter((r) => {
    const b = boxOf(r);
    return b.north >= south && b.south <= north && b.east >= west && b.west <= east;
  });
  if (!near.length) return g.empty();
  const regionAtPx = (px: number, py: number) => near.find((r) => pointInRing(lonAt(px), latAt(py), r.polygon));
  const probes = [
    [0, 0],
    [SIZE - 1, 0],
    [0, SIZE - 1],
    [SIZE - 1, SIZE - 1],
    [SIZE / 2, SIZE / 2],
  ].map(([px, py]) => regionAtPx(px, py));
  const whole = probes.every((r) => r === probes[0]) ? probes[0] : undefined;
  // The forecasts with problems in this tile, as a table; each block points into it.
  const index = new Map<string, number>(),
    fcColor = new Float32Array(3 * MAX_FORECASTS),
    fcProblems = new Int32Array(2 * MAX_FORECASTS);
  const problem = new Int32Array(2 * MAX_PROBLEMS),
    band = new Float32Array(2 * MAX_PROBLEMS);
  let nProblems = 0;
  const KIND = { all: 0, above: 1, below: 2, between: 3, outside: 4 } as const;
  const indexOf = (r?: ForecastRegion) => {
    if (!r) return -1;
    let i = index.get(r.id);
    if (i !== undefined) return i;
    const fc = dangerContext.forecasts.find((f) => f.regionId === r.id);
    i = -1;
    if (fc && fc.problems.length && index.size < MAX_FORECASTS) {
      i = index.size;
      fcColor.set(scaleColor(analysisStyle.danger, fc.dangerLevel).slice(0, 3), 3 * i);
      const ps = fc.problems.slice(0, MAX_PROBLEMS - nProblems);
      fcProblems.set([nProblems, ps.length], 2 * i);
      for (const p of ps) {
        const e = p.elevation;
        problem.set([aspectBits(p.aspects), KIND[e.kind]], 2 * nProblems);
        band.set(
          e.kind === 'above' || e.kind === 'below' ? [e.m, 0] : e.kind === 'all' ? [0, 0] : [e.lower, e.upper],
          2 * nProblems,
        );
        nProblems++;
      }
    }
    index.set(r.id, i);
    return i;
  };
  const blocks = new Float32Array(N * N);
  if (whole) blocks.fill(indexOf(whole));
  else
    for (let by = 0; by < N; by++)
      for (let bx = 0; bx < N; bx++)
        blocks[by * N + bx] = indexOf(regionAtPx(bx * BLOCK + BLOCK / 2, by * BLOCK + BLOCK / 2));
  if (blocks.every((b) => b < 0)) return g.empty();
  return g.draw('danger', layer(), pixM, (u) => {
    u.tex('blocks', 1, g.texture(N, N, blocks, false));
    u.fa('fcColor', fcColor, 3);
    u.ia('fcProblems', fcProblems, 2);
    u.ia('problem', problem, 2);
    u.fa('band', band, 2);
  });
}

/** A height field or a layer against the terrain, or rain or snow on it. */
function fieldGl(g: TerrainGl, z: number, x: number, y: number, layer: () => number, pixM: number) {
  const { grid, values, upper, style, phase } = fieldContext;
  const t = place(z, x, y);
  if (phase) {
    const est = phase.estimator,
      inputs = est.inputs.slice(0, 2);
    return g.draw(
      'phase',
      layer(),
      pixM,
      (u) => {
        gridUniforms(u, grid!, t);
        u.tex('va', 1, g.gridTexture(grid!, values!));
        inputs.forEach((v, i) =>
          u.tex(`in${i}`, 2 + i, phase.inputs[v] ? g.gridTexture(grid!, phase.inputs[v]!) : g.dummy),
        );
        for (let i = inputs.length; i < 2; i++) u.tex(`in${i}`, 2 + i, g.dummy);
        u.scale('0', phase.snow);
        u.scale('1', phase.rain);
        u.f('cmPerMm', phase.snowCmPerMm);
      },
      { id: est.id, glsl: est.glsl, inputs: inputs.length },
    );
  }
  const [above, below, line, halo] = [style!.above, style!.below, style!.line, style!.halo].map(hexToRgba);
  return g.draw('field', layer(), pixM, (u) => {
    gridUniforms(u, grid!, t);
    u.tex('va', 1, g.gridTexture(grid!, values!));
    u.tex('vb', 2, upper ? g.gridTexture(grid!, upper) : g.dummy);
    u.i('isLayer', upper ? 1 : 0);
    u.f('above', ...above);
    u.f('below', ...below);
    u.f('line', ...line);
    u.f('halo', ...halo);
  });
}

/** Sun and shade at the tile's own time, as sunTile; cast shadows at full resolution. */
async function sunGl(
  g: TerrainGl,
  url: string,
  z: number,
  x: number,
  y: number,
  elev: Float32Array,
  lat: number,
  lon: number,
  layer: () => number,
  keep: Set<number>,
  pixM: number,
  signal: AbortSignal,
) {
  const params = new URL(url).searchParams;
  const time = Number(params.get('t') ?? sunContext.time);
  const sun = sunPosition(time, lat, lon);
  // The contrast row cloud leaves, for each 16 pixels of each row (as the CPU samples it).
  const top = SUN_CONTRAST_STEPS - 1,
    cloud = sunContext.cloud,
    rows = new Float32Array(16 * SIZE).fill(top);
  if (cloud)
    for (let py = 0; py < SIZE; py++) {
      const plat = tileLat(y + (py + 0.5) / SIZE, z);
      for (let bx = 0; bx < 16; bx++) {
        const cc = sampleField(cloud.grid, cloud.values, plat, tileLon(x + (bx * 16 + 0.5) / SIZE, z));
        rows[py * 16 + bx] = Number.isFinite(cc) ? Math.round(sunContrast(cc / 100) * top) : top;
      }
    }
  const lut = sunLut();
  const common = (u: Parameters<Parameters<TerrainGl['draw']>[3]>[0]) => {
    u.tex('lut', 1, g.texture(256, SUN_CONTRAST_STEPS, new Uint8Array(lut.buffer), false));
    u.tex('rows', 2, g.texture(16, SIZE, rows, false));
  };
  const R = Math.PI / 180;
  if (sun.altitude <= 0)
    return g.draw('sun', layer(), pixM, (u) => {
      common(u);
      u.tex('slots', 3, g.dummy);
      u.i('mode', 0);
      u.f('value', twilightValue(sun.altitude));
    });
  const full = Math.sin(((sun.altitude + 30) * Math.PI) / 180);
  const sunU = [
    Math.sin(sun.altitude * R),
    Math.cos(sun.altitude * R),
    Math.cos(sun.azimuth * R),
    Math.sin(sun.azimuth * R),
  ];
  if (params.get('m') === 'light')
    return g.draw('sun', layer(), pixM, (u) => {
      common(u);
      u.tex('slots', 3, g.dummy);
      u.i('mode', 1);
      u.f('sun', ...sunU);
      u.f('full', full);
    });
  const h = await horizonSetup(z, x, y, { elev, lat }, sun, signal);
  aborted(signal);
  const tileLayer = layer();
  const slots = new Float32Array(Math.max(1, h.m.nx * h.m.ny)).fill(-1);
  h.m.tiles.forEach((t, i) => {
    if (t) slots[i] = g.demLayer(h.m.keys[i], t, keep);
  });
  return g.draw('sun', tileLayer, pixM, (u) => {
    common(u);
    u.tex('slots', 3, g.texture(h.m.nx, h.m.ny, slots, false));
    u.i('mode', 2);
    u.f('sun', ...sunU);
    u.f('full', full);
    u.i('mosaic', h.m.x0, h.m.y0, h.m.nx, h.m.ny);
    u.f('origin', x * SIZE * h.f, y * SIZE * h.f, h.f);
    u.f('march', h.tanA, h.maxDist, h.m.max, h.step0);
    u.f('dir', h.dxM, h.dyM);
  });
}
