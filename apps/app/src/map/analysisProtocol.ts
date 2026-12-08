// Terrain overlays computed on the device from elevation tiles:
//   snowy-slope://{z}/{x}/{y}           slope-angle classes
//   snowy-danger://{z}/{x}/{y}?v=N      slopes matching today's avalanche problems
//   snowy-aspect://{z}/{x}/{y}          the way slopes face, 8 sectors (slopes of 10° and more)
//   snowy-field://{z}/{x}/{y}?v=N       a height field (e.g. freezing level) or a layer of air (cloud) against the terrain
//   snowy-sun://{z}/{x}/{y}?v=N         sun or shade on the terrain at a time: facing the sun, cast shadows, clouds
// The analysis itself lives in @snowy/core (pure functions). This file only adapts it
// to MapLibre's tile protocol, so it is the only part to rewrite for another map engine.
import * as maplibregl from 'maplibre-gl';
import {
  analyseTerrain,
  hexToRgba,
  matchingProblems,
  pointInRing,
  sampleField,
  sampleLayer,
  type TerrainCell,
  type GridGeometry,
  scaleColor,
  incidence,
  inShadow,
  sunPosition,
  type AvalancheForecast,
  type ForecastRegion,
} from '@snowy/core';
import { getScales } from '../scales';

export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const SIZE = 256;

/** Where elevation tiles (Terrarium PNG) come from: the network or an offline pack. */
export type DemProvider = {
  id: string;
  maxZoom: number;
  /** PNG bytes, or undefined when the provider has no tile there. */
  tile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | undefined>;
};

export const onlineDem: DemProvider = {
  id: 'online',
  maxZoom: 15,
  async tile(z, x, y, signal) {
    const res = await fetch(DEM_URL.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`), { signal });
    if (!res.ok) throw new Error(`DEM ${res.status}`);
    return res.arrayBuffer();
  },
};

let dem: DemProvider = onlineDem;
export function setDemProvider(p: DemProvider) {
  if (p.id !== dem.id) demCache.clear();
  dem = p;
}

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
  version: number;
} = { version: 0 };

/** Mutable context for the sun overlay: the time, and cloud cover then (0–100 per cell) to dim the sun. */
export const sunContext: { time: number; cloud?: { grid: GridGeometry; values: ArrayLike<number | null> }; version: number } = {
  time: Date.now(),
  version: 0,
};

/** Colour scales for the terrain overlays (the legend reads the same objects). Bump `version` after changing. */
export const analysisStyle = {
  get slope() { return getScales().slope; },
  get aspect() { return getScales().aspect; },
  get sun() { return getScales().sun; },
  get danger() { return getScales().danger; },
};

const demCache = new Map<string, Promise<Float32Array | undefined>>();

async function loadDem(z: number, x: number, y: number, signal: AbortSignal): Promise<Float32Array | undefined> {
  const key = `${dem.id}/${z}/${x}/${y}`;
  let p = demCache.get(key);
  if (!p) {
    const provider = dem;
    p = (async () => {
      const bytes = await provider.tile(z, x, y, signal);
      if (!bytes) return undefined;
      const bmp = await createImageBitmap(new Blob([bytes])); // PNG or WebP: the decoder sniffs the format
      const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0);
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

async function toPng(rgba: Uint8ClampedArray<ArrayBuffer>): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  canvas.getContext('2d')!.putImageData(new ImageData(rgba, SIZE, SIZE), 0, 0);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

async function analyse(url: string, signal: AbortSignal) {
  const { z, x, y } = parse(url);
  if (z > dem.maxZoom) throw new Error('over max zoom');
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
  const z = Math.min(dem.maxZoom, 13), n = 2 ** z;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x = Math.floor(fx), y = Math.floor(fy);
  const px = Math.min(SIZE - 1, Math.floor((fx - x) * SIZE)), py = Math.min(SIZE - 1, Math.floor((fy - y) * SIZE));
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

/**
 * Terrain against a height field: shade where terrain is above the field, and a haloed line where it crosses it.
 * The line is found by sign changes between neighbouring pixels, so it stays one line wide on any slope.
 */
async function fieldTile(url: string, signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  const { grid, values, upper, style } = fieldContext;
  if (!grid || !values || !style) return out;
  const { z, x, y } = parse(url);
  if (z > dem.maxZoom) throw new Error('over max zoom');
  const { bbox } = grid;
  if (tileLon(x + 1, z) < bbox.west || tileLon(x, z) > bbox.east || tileLat(y, z) < bbox.south || tileLat(y + 1, z) > bbox.north) return out;
  const elev = await loadDem(z, x, y, signal);
  if (!elev) return out;
  // Terrain minus the field height. For a layer (base + top): terrain above the top counts as "below" again, so only
  // terrain inside the layer is shaded, and lines mark where the terrain enters it (base) and leaves it (top).
  const d = new Float32Array(SIZE * SIZE);
  for (let py = 0; py < SIZE; py++) {
    const lat = tileLat(y + (py + 0.5) / SIZE, z);
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px, lon = tileLon(x + (px + 0.5) / SIZE, z);
      if (upper) {
        const [lo, hi] = sampleLayer(grid, values, upper, lat, lon);
        d[k] = elev[k] - lo;
        if (d[k] > 0 && elev[k] > hi) d[k] = -1e-3;
      } else d[k] = elev[k] - sampleField(grid, values, lat, lon);
    }
  }
  const [above, below, line, halo] = [style.above, style.below, style.line, style.halo].map(hexToRgba);
  const edge = new Uint8Array(SIZE * SIZE);
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px, v = d[k];
      if (Number.isNaN(v)) continue;
      out.set(v > 0 ? above : below, 4 * k);
      if ((px < SIZE - 1 && v > 0 !== d[k + 1] > 0 && !Number.isNaN(d[k + 1])) ||
        (py < SIZE - 1 && v > 0 !== d[k + SIZE] > 0 && !Number.isNaN(d[k + SIZE]))) edge[k] = 1;
    }
  for (let py = 0; py < SIZE; py++)
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px;
      if (edge[k]) { out.set(line, 4 * k); continue; }
      const near = (px > 0 && edge[k - 1]) || (px < SIZE - 1 && edge[k + 1]) || (py > 0 && edge[k - SIZE]) || (py < SIZE - 1 && edge[k + SIZE]);
      if (near) out.set(halo, 4 * k);
    }
  return out;
}

/** Elevation at any place from DEM tiles at one zoom, loaded beforehand (see sunTile). */
async function elevationSampler(z: number, west: number, south: number, east: number, north: number, signal: AbortSignal) {
  const n = 2 ** z;
  const tx = (lon: number) => ((lon + 180) / 360) * n;
  const ty = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const tiles = new Map<string, Float32Array | undefined>();
  const jobs: Promise<void>[] = [];
  for (let x = Math.floor(tx(west)); x <= Math.floor(tx(east)); x++)
    for (let y = Math.floor(ty(north)); y <= Math.floor(ty(south)); y++)
      jobs.push(loadDem(z, x, y, signal).then((e) => void tiles.set(`${x}/${y}`, e), () => void tiles.set(`${x}/${y}`, undefined)));
  if (jobs.length > 25) throw new Error('too many tiles for the horizon');
  await Promise.all(jobs);
  return (lat: number, lon: number) => {
    const fx = tx(lon), fy = ty(lat), x = Math.floor(fx), y = Math.floor(fy);
    const e = tiles.get(`${x}/${y}`);
    if (!e) return NaN;
    return e[Math.min(SIZE - 1, Math.floor((fy - y) * SIZE)) * SIZE + Math.min(SIZE - 1, Math.floor((fx - x) * SIZE))];
  };
}

const M_PER_DEG = 111320;

/**
 * Sun or shade on each pixel at sunContext.time: 0 = shade (facing away, behind a ridge, or night), else 0.6–1 by how
 * squarely the sun hits the slope, then dimmed by cloud cover. Cast shadows walk towards the sun over coarser
 * elevation (zoom ≤ 11, ~75 m) as far as a 1500 m ridge could throw a shadow (max 25 km), every 2nd pixel.
 */
async function sunTile(url: string, signal: AbortSignal): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  const a = await analyse(url, signal);
  if (!a) return out;
  const { z, x, y } = parse(url);
  const { elev, slope, aspect, lat, lon } = a;
  const sun = sunPosition(sunContext.time, lat, lon);
  const scale = analysisStyle.sun;
  if (sun.altitude <= 0) {
    const night = scaleColor(scale, 0);
    for (let k = 0; k < SIZE * SIZE; k++) out.set(night, 4 * k);
    return out;
  }
  const maxDist = Math.min(25000, 1500 / Math.tan((sun.altitude * Math.PI) / 180));
  const az = (sun.azimuth * Math.PI) / 180, cosLat = Math.cos((lat * Math.PI) / 180);
  const dLat = (Math.cos(az) * maxDist) / M_PER_DEG, dLon = (Math.sin(az) * maxDist) / (M_PER_DEG * cosLat);
  const w = tileLon(x, z), e = tileLon(x + 1, z), n = tileLat(y, z), s = tileLat(y + 1, z);
  const zh = Math.min(z, 11, dem.maxZoom);
  const horizonPx = (40075016.686 * cosLat) / (SIZE * 2 ** zh);
  const elevAt = await elevationSampler(zh, Math.min(w, w + dLon), Math.min(s, s + dLat), Math.max(e, e + dLon), Math.max(n, n + dLat), signal);

  // Shadows on a half-resolution grid.
  const H = SIZE / 2, shade = new Uint8Array(H * H);
  for (let qy = 0; qy < H; qy++) {
    const plat = tileLat(y + (2 * qy + 1) / SIZE, z);
    for (let qx = 0; qx < H; qx++) {
      const plon = tileLon(x + (2 * qx + 1) / SIZE, z);
      const z0 = elev[(2 * qy) * SIZE + 2 * qx];
      shade[qy * H + qx] = inShadow(
        (dist) => elevAt(plat + (Math.cos(az) * dist) / M_PER_DEG, plon + (Math.sin(az) * dist) / (M_PER_DEG * cosLat)),
        z0, sun.altitude, maxDist, Math.max(horizonPx, 30),
      ) ? 1 : 0;
    }
  }
  const cloud = sunContext.cloud;
  for (let py = 0; py < SIZE; py++) {
    const plat = tileLat(y + (py + 0.5) / SIZE, z);
    for (let px = 0; px < SIZE; px++) {
      const k = py * SIZE + px;
      const inc = incidence(slope[k], aspect[k], sun);
      let v = inc <= 0 || shade[(py >> 1) * H + (px >> 1)] ? 0 : 0.6 + 0.4 * Math.min(1, inc / Math.sin(((sun.altitude + 30) * Math.PI) / 180));
      if (v > 0 && cloud) {
        const cc = sampleField(cloud.grid, cloud.values, plat, tileLon(x + (px + 0.5) / SIZE, z));
        if (Number.isFinite(cc)) v *= 1 - cc / 100;
      }
      out.set(scaleColor(scale, v), 4 * k);
    }
  }
  return out;
}

/** Slopes below this get no aspect colour: on flat ground the way it faces means little. */
const ASPECT_MIN_SLOPE = 10;

export function registerAnalysisProtocols() {
  maplibregl.addProtocol('snowy-sun', async (params, abort) => ({ data: await toPng(await sunTile(params.url, abort.signal)) }));

  maplibregl.addProtocol('snowy-aspect', async (params, abort) => {
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    const a = await analyse(params.url, abort.signal);
    if (a) for (let k = 0; k < a.slope.length; k++) if (a.slope[k] >= ASPECT_MIN_SLOPE) out.set(scaleColor(analysisStyle.aspect, a.aspect[k]), 4 * k);
    return { data: await toPng(out) };
  });

  maplibregl.addProtocol('snowy-field', async (params, abort) => ({ data: await toPng(await fieldTile(params.url, abort.signal)) }));

  maplibregl.addProtocol('snowy-slope', async (params, abort) => {
    const a = await analyse(params.url, abort.signal);
    if (!a) return { data: await toPng(new Uint8ClampedArray(SIZE * SIZE * 4)) };
    const { slope } = a;
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (let k = 0; k < slope.length; k++) out.set(scaleColor(analysisStyle.slope, slope[k]), 4 * k);
    return { data: await toPng(out) };
  });

  maplibregl.addProtocol('snowy-danger', async (params, abort) => {
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    const a = await analyse(params.url, abort.signal);
    if (!a) return { data: await toPng(out) };
    const { elev, slope, aspect, lat, lon } = a;
    // One region per tile (by tile centre) is good enough for a POC.
    const region = dangerContext.regions.find((r) => pointInRing(lon, lat, r.polygon));
    const fc = region && dangerContext.forecasts.find((f) => f.regionId === region.id);
    if (fc && fc.problems.length) {
      const [r, g, b] = scaleColor(analysisStyle.danger, fc.dangerLevel);
      for (let k = 0; k < slope.length; k++) {
        const hits = matchingProblems({ slopeDeg: slope[k], aspectDeg: aspect[k], elevation: elev[k] }, fc.problems);
        if (hits.length) out.set([r, g, b, Math.min(230, 140 + 40 * hits.length)], 4 * k);
      }
    }
    return { data: await toPng(out) };
  });
}
