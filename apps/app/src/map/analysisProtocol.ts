// Terrain overlays computed on the device from elevation tiles:
//   snowy-slope://{z}/{x}/{y}           slope-angle classes
//   snowy-danger://{z}/{x}/{y}?v=N      slopes matching today's avalanche problems
// The analysis itself lives in @snowy/core (pure functions). This file only adapts it
// to MapLibre's tile protocol, so it is the only part to rewrite for another map engine.
import * as maplibregl from 'maplibre-gl';
import {
  analyseTerrain,
  DEFAULT_SCALES,
  matchingProblems,
  scaleColor,
  type AvalancheForecast,
  type ForecastRegion,
} from '@snowy/core';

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

/** Colour scales for the terrain overlays (the legend reads the same objects). Bump `version` after changing. */
export const analysisStyle = { slope: DEFAULT_SCALES.slope, danger: DEFAULT_SCALES.danger };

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

function pointInRing(lon: number, lat: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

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

export function registerAnalysisProtocols() {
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
