// Conditions from the conditions service (services/conditions): the manifest (which model run is the latest), the
// national core file (avalanche regions, forecasts, observations) and weather tiles. Tiles and core files never change
// at their address, so once in the Cache API they are kept and work offline; the manifest is asked for again each
// time and the last copy used when offline.
import {
  mergeGrids, tileKey, tilePath, tilesFor, levelFor, NORWAY,
  type BBox, type ConditionsManifest, type CorePart, type TileGroup, type TileHeader, type TileId, type WeatherGrid,
} from '@snowy/core';
import { DATA_BASE } from './base';

/** The service, through the dev server's proxy (vite.config.ts) or the native app's data host. */
export const CONDITIONS_API = `${DATA_BASE}/api/conditions`;
const CACHE = 'snowy-conditions-v1';
/** At most this many tiles to a screen; the level is chosen so a screen needs no more (later: the device preset). */
export const SCREEN_TILES = 16;
/** Decoded tiles kept in memory (about a screen and a ring around it for one layer). */
const MEMORY_TILES = 60;

async function cachedFetch(url: string, immutable: boolean): Promise<Response | undefined> {
  const cache = await caches.open(CACHE);
  if (immutable) {
    const hit = await cache.match(url);
    if (hit) return hit;
  }
  try {
    const res = await fetch(url, immutable ? {} : { cache: 'no-cache' });
    if (!res.ok) return immutable ? undefined : cache.match(url);
    await cache.put(url, res.clone());
    return res;
  } catch {
    return cache.match(url); // offline: the last copy
  }
}

let manifestAt = 0, manifestP: Promise<ConditionsManifest | undefined> | undefined;
/** The manifest, asked for at most once a minute (the service's own max-age). */
export function getManifest(): Promise<ConditionsManifest | undefined> {
  if (!manifestP || Date.now() - manifestAt > 60e3) {
    manifestAt = Date.now();
    manifestP = cachedFetch(`${CONDITIONS_API}/manifest.json`, false).then((r) => r?.json()).catch(() => undefined);
  }
  return manifestP;
}

const baseOf = (m: ConditionsManifest) => (m.base ?? CONDITIONS_API).replace(/\/$/, '');

async function readJson<T>(res: Response): Promise<T> {
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

/** The national core file the manifest points to. */
export async function getCore(m: ConditionsManifest): Promise<(CorePart & { generatedAt: string }) | undefined> {
  if (!m.core) return undefined;
  const res = await cachedFetch(`${baseOf(m)}/${m.core.path}`, true);
  return res ? { ...(await readJson<CorePart>(res)), generatedAt: m.core.generatedAt } : undefined;
}

// ---------- Tiles: fetched, decoded in a worker, kept in memory ----------

let worker: Worker | undefined, nextId = 0;
const waiting = new Map<number, (r: { grid?: WeatherGrid; header?: TileHeader; error?: string }) => void>();
function decode(bytes: ArrayBuffer): Promise<WeatherGrid | undefined> {
  if (!worker) {
    worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
  }
  const id = nextId++;
  return new Promise((done) => {
    waiting.set(id, (r) => done(r.grid));
    worker!.postMessage({ id, bytes }, [bytes]);
  });
}

const memory = new Map<string, Promise<WeatherGrid | undefined>>();
function tile(url: string): Promise<WeatherGrid | undefined> {
  const hit = memory.get(url);
  if (hit) {
    memory.delete(url); // most recently used last
    memory.set(url, hit);
    return hit;
  }
  const p = cachedFetch(url, true)
    .then(async (r) => (r ? decode(await r.arrayBuffer()) : undefined))
    .catch(() => undefined);
  memory.set(url, p);
  p.then((g) => { if (!g) memory.delete(url); }); // not there yet (being built, offline): ask again next time
  while (memory.size > MEMORY_TILES) memory.delete(memory.keys().next().value!);
  return p;
}

const intersect = (a: BBox, b: BBox): BBox | undefined => {
  const r = { south: Math.max(a.south, b.south), west: Math.max(a.west, b.west), north: Math.min(a.north, b.north), east: Math.min(a.east, b.east) };
  return r.north > r.south && r.east > r.west ? r : undefined;
};

export type TileView = {
  /** One grid over the tiles in view (cells outside Norway or not loaded are NaN). */
  grid: WeatherGrid;
  /** Changes when the content does. */
  key: string;
  level: number;
  tiles: TileId[];
};

/**
 * The weather in view: the tiles of the given groups that cover the box (within what the service builds), at the
 * finest level that keeps a screen to SCREEN_TILES tiles, stitched into one grid. Undefined when nothing is there.
 */
export async function weatherInView(m: ConditionsManifest, model: string, view: BBox, groups: TileGroup[]): Promise<TileView | undefined> {
  const mm = m.models[model];
  const area = mm && intersect(view, mm.built ?? NORWAY);
  if (!mm || !area || !groups.length) return undefined;
  const level = levelFor(area, SCREEN_TILES);
  const ids = tilesFor(area, level);
  const base = baseOf(m);
  const loaded = await Promise.all(ids.map(async (id) => {
    const parts = (await Promise.all(groups.map((g) => tile(`${base}/${tilePath(model, mm.run, g, id)}`)))).filter((g): g is WeatherGrid => !!g);
    if (!parts.length) return undefined;
    // The groups of one tile share its cells and times: one grid with all their variables.
    return { id, grid: { ...parts[0], values: Object.assign({}, ...parts.map((p) => p.values)) } as WeatherGrid };
  }));
  const have = loaded.filter((t): t is { id: TileId; grid: WeatherGrid } => !!t);
  const grid = mergeGrids(have);
  if (!grid) return undefined;
  return { grid, level, tiles: ids, key: `${model}/${mm.run}/${groups.join('+')}/${have.map((t) => tileKey(t.id)).join(',')}` };
}
