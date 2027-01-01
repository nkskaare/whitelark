// Conditions from the conditions service (services/conditions): the manifest (which model run is the latest), the
// national core file (avalanche regions, forecasts, observations) and weather tiles. Tiles and core files never change
// at their address, so once in the Cache API they are kept, and work offline, until the manifest no longer names them; it is asked for again each
// time and the last copy used when offline.
import {
  ALOFT_TOP,
  BASE_LEVEL,
  DAILY_PRODUCTS,
  MAX_LEVEL,
  NORWAY,
  TILE_CELLS,
  cellSize,
  cellsFor,
  dailyFromTiles,
  decodeTile,
  coresNear,
  dailyPath,
  levelFor,
  mergeGrids,
  namedBy,
  parentOf,
  readableManifest,
  sampleField,
  tileGeometry,
  unpack,
  tileKey,
  tilePath,
  tilePoints,
  tilesFor,
  type BBox,
  type ConditionsManifest,
  type CoreEntry,
  type CorePart,
  type DailyGrid,
  type DailyVariable,
  type TileGrid,
  type TileGroup,
  type TileHeader,
  type TileId,
  type TileVariable,
  type WeatherGrid,
} from '@whitelark/core';
import { queryOptions, skipToken, useQueries, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useRef } from 'react';
import { DATA_BASE } from './base';
import { compression } from './compression';
import { queryClient } from './query';
import { eventError, log, requestFailed } from '../log/log';

/** The service, through the dev server's proxy (vite.config.ts) or the native app's data host. */
export const CONDITIONS_API = `${DATA_BASE}/api/conditions`;
// v3: the tiles moved to the global lattice (TILE_FORMAT 'json-global'); a run keeps its address, so tiles of the old
// lattice under the same URL must go.
const CACHE = 'whitelark-conditions-v3';
if (typeof caches !== 'undefined') caches.delete('whitelark-conditions-v2').catch(() => {});
/**
 * At most this many tiles to a screen; the level is chosen so a screen needs no more (later: the device preset). 36:
 * the 1 km grid up to about 55 km across on a phone, 80 km on a laptop (16 gave 40 and 57).
 */
export const SCREEN_TILES = 36;
/** Decoded tiles kept in memory: a few screens with their rings (~100 KB a tile per variable as 32-bit floats, so at
 * most ~10 MB for one variable, ~30 MB for wind). */
const MEMORY_TILES = 100; // a screen of 36 tiles with its ring: about 64
/**
 * The tiles each kind of layer needs for the view now (its last load), by slot: kept whatever the budget. A busy view
 * (a tilted map at the finest level, two or three groups and a daily product) needs more than the budget, and dropping
 * its own tiles made it draw them from the coarse country tiles and fetch them again: colours changed with a pan.
 */
const needed = new Map<string, Set<string>>();
const isNeeded = (url: string) => [...needed.values()].some((s) => s.has(url));

type PackRead = (path: string) => Promise<Uint8Array | undefined>;
/**
 * An open pack's conditions (docs/PLAN-packs.md, step 4): while set, every read of the conditions API answers from the
 * pack's files (data/packWeather.ts), at the same paths, and none goes to the network.
 */
let packRead: { id: string; read: PackRead } | undefined;
export function setPackConditions(p: { id: string; read: PackRead } | undefined) {
  packRead = p;
}

async function cachedFetch(url: string, immutable: boolean): Promise<Response | undefined> {
  if (packRead && url.startsWith(`${CONDITIONS_API}/`)) {
    const b = await packRead.read(url.slice(CONDITIONS_API.length + 1));
    return b ? new Response(new Uint8Array(b)) : undefined;
  }
  const cache = await caches.open(CACHE);
  if (immutable) {
    const hit = await cache.match(url);
    if (hit) return hit;
  }
  try {
    const res = await fetch(url, immutable ? {} : { cache: 'no-cache' });
    if (!res.ok) {
      // A tile with nothing in it, or not built yet, is a 404: as it should be.
      if (res.status !== 404) requestFailed('conditions answered with an error', { status: res.status });
      return immutable ? undefined : cache.match(url);
    }
    await cache.put(url, res.clone());
    return res;
  } catch (err) {
    requestFailed('conditions did not answer', { err });
    return cache.match(url); // offline: the last copy
  }
}

let droppedFor = '';
/**
 * With a new manifest in, clear the tiles and core files it no longer names from the device. Those of every run it still
 * lists stay: another tab may be reading them. Never with a pack's manifest, which names only the pack's own.
 */
async function dropOldFiles(m: ConditionsManifest) {
  if (m.generatedAt === droppedFor) return;
  droppedFor = m.generatedAt;
  try {
    const cache = await caches.open(CACHE),
      base = new URL(`${CONDITIONS_API}/`, location.href).href,
      named = namedBy(m);
    for (const { url } of await cache.keys())
      if (url.startsWith(base) && !named(url.slice(base.length))) await cache.delete(url);
  } catch (err) {
    log.warn('old conditions files were not cleared', { err });
  }
}

/**
 * The manifest: asked for again after a minute at most (the service's own max-age), every 5 minutes while the app is
 * in front, and on coming back to it. An answer with the same `generatedAt` keeps the one held, so nothing redraws.
 * On a failure the last answer stays.
 */
export const manifestQuery = queryOptions({
  queryKey: ['manifest'],
  queryFn: async () => {
    const online = !packRead;
    const r = await cachedFetch(`${CONDITIONS_API}/manifest.json`, false);
    const m = r && (await readJson<ConditionsManifest>(r));
    if (!m) throw new Error('no manifest');
    if (online) void dropOldFiles(m);
    return readableManifest(m);
  },
  staleTime: 60e3,
  refetchInterval: 5 * 60e3,
  refetchOnWindowFocus: true,
  structuralSharing: (old: unknown, next: unknown) =>
    (old as ConditionsManifest | undefined)?.generatedAt === (next as ConditionsManifest).generatedAt ? old : next,
});

/**
 * The manifest; nothing from the network in pack mode. A pack with its own conditions (`packConditions`: its id, once
 * setPackConditions is set; `packFetched`: when they were fetched) gives its manifest; a pack without has none.
 */
export function useManifest(pack: boolean, packConditions?: string, packFetched?: string) {
  const q = useQuery(
    packConditions
      ? {
          ...manifestQuery,
          queryKey: ['manifest', 'pack', packConditions, packFetched ?? ''],
          refetchInterval: false,
          staleTime: Infinity,
        }
      : { ...manifestQuery, enabled: !pack },
  );
  const on = !pack || !!packConditions;
  return { manifest: on ? q.data : undefined, loading: on && q.isLoading };
}

/** A packed JSON file, whether or not the browser already unpacked it (Content-Encoding). */
async function readJson<T>(res: Response): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await unpack(compression, new Uint8Array(await res.arrayBuffer()))));
}

export type LoadedPart = CorePart & { generatedAt: string };
const NO_CORE: LoadedPart = { regions: [], forecasts: [], observations: [], generatedAt: '' };

/** One part's core file. Core files never change at their address: kept for good. */
const partQuery = (c: CoreEntry) =>
  queryOptions({
    queryKey: ['core', c.path],
    queryFn: async (): Promise<LoadedPart> => {
      const res = await cachedFetch(`${CONDITIONS_API}/${c.path}`, true);
      if (!res) throw new Error(`no core file at ${c.path}`);
      return { ...(await readJson<CorePart>(res)), generatedAt: c.generatedAt };
    },
    staleTime: Infinity,
  });

/**
 * The core files near the map, merged into one. While a part's newer file loads, its last one stays; a part that
 * can't be read is left out. Empty until one part is in.
 */
export function useCore(m: ConditionsManifest | undefined, near: BBox | undefined) {
  const parts = m ? coresNear(m, near) : [];
  const results = useQueries({ queries: parts.map(partQuery) });
  const last = useRef(new Map<string, LoadedPart>());
  const shown = parts.flatMap((p, i) => {
    const d = results[i]?.data ?? last.current.get(p.part);
    if (results[i]?.data) last.current.set(p.part, results[i].data!);
    return d ? [d] : [];
  });
  const key = shown.map((d) => d.generatedAt + d.regions.length + d.observations.length).join();
  // `key` stands for the parts shown: a new array each render, the same files
  return useMemo(() => mergeParts(shown) ?? NO_CORE, [key]);
}

/**
 * Start fetching the manifest and the core files near where the map opens at once, as the app's code loads: the app's
 * own hooks run only after the map is made (about half a second), and the forecasts and observations would wait for
 * that. The hooks then find them in the query client.
 */
export function startConditions(near?: BBox) {
  void queryClient
    .fetchQuery(manifestQuery)
    .then((m) => Promise.all(coresNear(m, near).map((c) => queryClient.prefetchQuery(partQuery(c)))))
    .catch(() => undefined);
}

function mergeParts(parts: LoadedPart[]): LoadedPart | undefined {
  if (!parts.length) return undefined;
  return {
    regions: parts.flatMap((c) => c.regions),
    forecasts: parts.flatMap((c) => c.forecasts),
    // The same observation can be in two files (near a border, or from older builders' country files): once.
    observations: [...new Map(parts.flatMap((c) => c.observations).map((o) => [o.id, o])).values()].sort((a, b) =>
      b.time.localeCompare(a.time),
    ),
    generatedAt: parts.map((c) => c.generatedAt).sort()[0],
  };
}

// ---------- Tiles: fetched, decoded in a worker, kept in memory ----------
//
// What the map draws comes only from tiles already in memory, so a pan or zoom redraws at once; tiles still missing
// are fetched and the map drawn again when they arrive. Three things keep the map from flickering:
// - the whole country at the coarsest level is always loaded (9 tiles a layer), under everything;
// - the view gets a ring of one tile, filled from coarser tiles where finer ones are not loaded;
// The level always follows the zoom: keeping a finer level when zooming out would draw a grid up to four times larger
// for detail the screen can't show.

let worker: Worker | undefined,
  nextId = 0;
const waiting = new Map<number, (r: { grid?: TileGrid; header?: TileHeader; error?: string }) => void>();
function decode(bytes: ArrayBuffer): Promise<TileGrid | undefined> {
  if (!worker) {
    worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      if (e.data.error) log.warn('weather tile unreadable', { err: e.data.error });
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
    // It didn't load, or broke outside a tile: what waits for it would wait for ever. The next tile starts a new one.
    worker.onerror = (e) => {
      log.error('weather tile worker failed', { err: eventError(e) });
      worker?.terminate();
      worker = undefined;
      for (const done of waiting.values()) done({});
      waiting.clear();
    };
  }
  const id = nextId++;
  return new Promise((done) => {
    waiting.set(id, (r) => done(r.grid));
    worker!.postMessage({ id, bytes }, [bytes]);
  });
}

/** Decoded tiles by address, least recently used first. The coarsest level is never dropped. */
const ready = new Map<string, TileGrid>();
const loading = new Map<string, Promise<void>>();
/** Tiles that came back empty or failed: not asked again for a while. */
const missing = new Map<string, number>();

function use(url: string): TileGrid | undefined {
  const g = ready.get(url);
  if (g) {
    ready.delete(url);
    ready.set(url, g);
  }
  return g;
}

function fetchTile(url: string): Promise<void> {
  if (ready.has(url) || (missing.get(url) ?? 0) > Date.now()) return Promise.resolve();
  let p = loading.get(url);
  if (!p) {
    p = cachedFetch(url, true)
      .then(async (r) => (r ? decode(await r.arrayBuffer()) : undefined))
      .catch(() => undefined)
      .then((g) => {
        loading.delete(url);
        if (!g) return void missing.set(url, Date.now() + 60e3); // being built, or offline: ask again in a minute
        ready.set(url, g);
        for (const k of ready.keys()) {
          if (ready.size <= MEMORY_TILES) break;
          if (!k.includes(`/${MAX_LEVEL}/`) && !isNeeded(k)) ready.delete(k);
        }
      });
    loading.set(url, p);
  }
  return p;
}

const intersect = (a: BBox, b: BBox): BBox | undefined => {
  const r = {
    south: Math.max(a.south, b.south),
    west: Math.max(a.west, b.west),
    north: Math.min(a.north, b.north),
    east: Math.min(a.east, b.east),
  };
  return r.north > r.south && r.east > r.west ? r : undefined;
};
/** A box grown by one tile at a level on every side. */
const ring = (b: BBox, level: number): BBox => {
  const { dLat, dLon } = cellSize(level),
    n = TILE_CELLS;
  return { south: b.south - n * dLat, west: b.west - n * dLon, north: b.north + n * dLat, east: b.east + n * dLon };
};

export type TileView<G extends TileGrid = WeatherGrid> = {
  /** One grid over the tiles in view and a ring around them (NaN outside Norway). */
  grid: G;
  /** Changes when the content does. */
  key: string;
  level: number;
};

/** A set of tile files: per tile, the files that together hold its variables (weather groups, or a daily product). */
/** Tiles of one model run (or daily product): where they are, where built ahead, and the finest level there is. */
type Source = { urls: (id: TileId) => string[]; boxes: BBox[]; key: string; finest: number };

/** Where a source was built ahead, for this view: the region's box that overlaps the view the most. */
function builtIn(src: Source, view: BBox): BBox | undefined {
  let best: BBox | undefined,
    most = 0;
  for (const b of src.boxes) {
    const i = intersect(view, b);
    const area = i ? (i.north - i.south) * (i.east - i.west) : 0;
    if (i && area >= most) {
      best = b;
      most = area;
    }
  }
  return best;
}

function weatherSource(m: ConditionsManifest, model: string, groups: TileGroup[]): Source | undefined {
  const mm = m.models[model];
  if (!mm || !groups.length) return undefined;
  return {
    urls: (id) => groups.map((g) => `${CONDITIONS_API}/${tilePath(model, mm.run, g, id)}`),
    boxes: mm.builtAll ?? [mm.built ?? NORWAY],
    key: `${model}/${mm.run}/${groups.join('+')}`,
    finest: mm.finest ?? BASE_LEVEL,
  };
}

function dailySource(m: ConditionsManifest, product: string): Source | undefined {
  const d = m.daily?.[product];
  if (!d) return undefined;
  return {
    urls: (id) => [`${CONDITIONS_API}/${dailyPath(product, d.day, id)}`],
    boxes: d.builtAll ?? [d.built ?? NORWAY],
    key: `${product}/${d.day}`,
    finest: BASE_LEVEL,
  };
}

/** A tile with all its files' variables, if every file is in memory. */
function own(src: Source, id: TileId): TileGrid | undefined {
  const parts = src.urls(id).map(use);
  if (parts.some((p) => !p)) return undefined;
  return { ...parts[0]!, values: Object.assign({}, ...parts.map((p) => p!.values)) };
}

const filledCache = new Map<string, TileGrid>();
/** A tile made from the nearest coarser tile in memory (bilinear), where the tile itself is not loaded. */
function filled(src: Source, id: TileId): { grid: TileGrid; from: number } | undefined {
  let up = id;
  while (up.level < MAX_LEVEL) {
    up = parentOf(up);
    const from = own(src, up);
    if (!from) continue;
    const key = `${src.urls(id).join()}<${up.level}`;
    let grid = filledCache.get(key);
    if (!grid) {
      const geo = tileGeometry(id),
        b = from.bbox;
      const pts = tilePoints(id).map(({ lat, lon }) => [
        Math.min(b.north, Math.max(b.south, lat)),
        Math.min(b.east, Math.max(b.west, lon)),
      ]);
      const values: TileGrid['values'] = {};
      for (const [v, steps] of Object.entries(from.values) as [TileVariable, number[][]][]) {
        values[v] = steps.map(
          (f) => Float32Array.from(pts, ([lat, lon]) => sampleField(from, f, lat, lon)) as unknown as number[],
        );
      }
      grid = { ...from, ...geo, values };
      filledCache.set(key, grid);
      if (filledCache.size > 64) filledCache.delete(filledCache.keys().next().value!);
    }
    return { grid, from: up.level };
  }
  return undefined;
}

/** The tiles in view from what is in memory, at once, at the zoom's level; missing ones filled from coarser ones. */
function compose(src: Source | undefined, view: BBox): TileView<TileGrid> | undefined {
  const built = src && builtIn(src, view),
    a = built && intersect(view, built);
  if (!src || !built || !a) return undefined;
  const level = levelFor(a, SCREEN_TILES, src.finest);
  const ids = tilesFor(intersect(ring(a, level), built)!, level);
  const marks: string[] = [];
  const tiles = ids.flatMap((id) => {
    const g = own(src, id);
    if (g) return (marks.push(tileKey(id)), [{ id, grid: g }]);
    const f = filled(src, id);
    return f ? (marks.push(`${tileKey(id)}<${f.from}`), [{ id, grid: f.grid }]) : [];
  });
  const grid = mergeGrids(tiles);
  return grid && { grid, level, key: `${src.key}/${marks.join(',')}` };
}

/** Fetch what the view needs: the country at the coarsest level, and the view at the zoom's level. */
async function load(src: Source | undefined, view: BBox, slot: string): Promise<void> {
  const built = src && builtIn(src, view),
    a = built && intersect(view, built);
  if (!src || !built || !a) return void needed.delete(slot);
  const level = levelFor(a, SCREEN_TILES, src.finest);
  const ids = [...tilesFor(built, MAX_LEVEL), ...(level < MAX_LEVEL ? tilesFor(a, level) : [])];
  const urls = ids.flatMap(src.urls);
  needed.set(slot, new Set(urls));
  await Promise.all(urls.map(fetchTile));
}

/** The coarsest level wind aloft is shown at: 18 km (level 4). Zoomed out further, the panel asks to zoom in. */
export const ALOFT_COARSEST = ALOFT_TOP;

/**
 * Wind aloft (the 3D wind view) in view: its own tile group, only at levels 3 and 4 (9 and 18 km: a region or closer,
 * the levels the builder makes), and only the tiles in view: no country-wide coarse level and no ring, since each tile
 * is five times a wind tile. It covers the next two days (ALOFT_HOURS). Undefined when zoomed out further.
 */
function aloftTiles(m: ConditionsManifest, model: string, view: BBox) {
  const src = weatherSource(m, model, ['aloft']),
    built = src && builtIn(src, view),
    a = built && intersect(view, built);
  if (!src || !a) return undefined;
  const level = levelFor(a, SCREEN_TILES);
  return level > ALOFT_COARSEST ? { src, level, ids: [] } : { src, level, ids: tilesFor(a, level) };
}
export function aloftInView(
  m: ConditionsManifest,
  model: string,
  view: BBox,
): (TileView & { level: number }) | { level: number; grid?: undefined } | undefined {
  const at = aloftTiles(m, model, view);
  if (!at) return undefined;
  if (!at.ids.length) return { level: at.level };
  const tiles = at.ids.flatMap((id) => {
    const g = own(at.src, id);
    return g ? [{ id, grid: g }] : [];
  });
  const grid = mergeGrids(tiles) as WeatherGrid | undefined;
  return grid
    ? { grid, level: at.level, key: `${at.src.key}/${tiles.map((t) => tileKey(t.id)).join(',')}` }
    : { level: at.level };
}
export async function loadAloft(m: ConditionsManifest, model: string, view: BBox) {
  const at = aloftTiles(m, model, view),
    urls = at ? at.ids.flatMap(at.src.urls) : [];
  needed.set('aloft', new Set(urls));
  await Promise.all(urls.map(fetchTile));
}

/** The weather in view, from memory (see compose). */
export const weatherInView = (m: ConditionsManifest, model: string, view: BBox, groups: TileGroup[]) =>
  compose(weatherSource(m, model, groups), view) as TileView | undefined;
export const loadView = (m: ConditionsManifest, model: string, view: BBox, groups: TileGroup[]) =>
  load(weatherSource(m, model, groups), view, 'weather');

/** The daily products holding these variables. */
export const dailyProductsFor = (vars: DailyVariable[]) =>
  Object.entries(DAILY_PRODUCTS)
    .filter(([, vs]) => vars.some((v) => vs.includes(v)))
    .map(([p]) => p);

/** Daily history and the snow model in view, one grid per product, from memory. */
export function dailyInView(
  m: ConditionsManifest,
  products: string[],
  view: BBox,
): { daily: DailyGrid[]; key: string } | undefined {
  const views = products.flatMap((p) => {
    const v = compose(dailySource(m, p), view);
    return v ? [{ v, forecastFrom: m.daily![p].forecastFrom }] : [];
  });
  if (!views.length) return undefined;
  return {
    daily: views.map(({ v, forecastFrom }) => dailyFromTiles(v.grid, forecastFrom)),
    key: views.map(({ v }) => v.key).join('|'),
  };
}
export const loadDaily = (m: ConditionsManifest, products: string[], view: BBox) =>
  Promise.all(products.map((p) => load(dailySource(m, p), view, `daily/${p}`))).then(() => undefined);

// ---------- The tiles in view, as queries ----------
//
// One query per view (the view's box, the model or products, the groups). The answer is drawn from memory at once
// (`placeholderData`, while the view's tiles load), then again once they are in. A result with the same `key` as the
// one shown keeps that object, so the map doesn't redraw for nothing. Decoded grids leave the query client soon: the
// tile memory above keeps the tiles.

/**
 * What is in view, from memory now and again after `load`. `keep`: while the view has nothing in memory, keep showing
 * the last view (a pan into unloaded tiles doesn't blank the map). Undefined when off.
 */
function useInView<T extends { key?: string; level?: number }>(
  name: string,
  key: unknown[],
  on: boolean,
  now: () => T | undefined,
  load: () => Promise<unknown>,
  keep: boolean,
): { view: T | undefined; loading: boolean } {
  const queryKey = [name, ...key];
  const hash = JSON.stringify(queryKey);
  // Stable for a key, so the placeholder is worked out once per view, not on every render of the app.
  const placeholderData = useCallback(
    (last: T | null | undefined) => (on ? now() : undefined) ?? (keep ? last : undefined),
    [hash, on],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useQuery({
    queryKey,
    queryFn: on
      ? async () => {
          await load().catch(() => undefined);
          return now() ?? null;
        }
      : skipToken,
    // (Query's types can't tell that a generic T is no function.)
    placeholderData: placeholderData as never,
    gcTime: 30e3,
  });
  const v = on ? ((q.data as T | null | undefined) ?? undefined) : undefined;
  // Same content (key and level), same object.
  const shown = useRef<T | undefined>(undefined);
  const same = (a?: T, b?: T) => !!a && !!b && a.key !== undefined && a.key === b.key && a.level === b.level;
  if (!same(v, shown.current)) shown.current = v;
  return { view: shown.current, loading: on && q.isFetching };
}

/** The weather in view, for these tile groups. */
export const useWeatherInView = (
  m: ConditionsManifest | undefined,
  model: string,
  view: BBox | undefined,
  groups: TileGroup[],
  on: boolean,
) =>
  useInView(
    'weather',
    [m?.generatedAt, model, view, groups.join()],
    on && !!m && !!view && !!model,
    () => weatherInView(m!, model, view!, groups),
    () => loadView(m!, model, view!, groups),
    true,
  ).view;

/** Daily history and the snow model in view, for these products. */
export const useDailyInView = (
  m: ConditionsManifest | undefined,
  products: string[],
  view: BBox | undefined,
  on: boolean,
) =>
  useInView(
    'daily',
    [m?.generatedAt, products.join(), view],
    on && !!m && !!view && products.length > 0,
    () => dailyInView(m!, products, view!),
    () => loadDaily(m!, products, view!),
    true,
  ).view;

/** Wind aloft in view, and whether its tiles are loading. A view with nothing in memory shows nothing. */
export const useAloftInView = (m: ConditionsManifest | undefined, model: string, view: BBox | undefined, on: boolean) =>
  useInView(
    'aloft',
    [m?.generatedAt, model, view],
    on && !!m && !!view && !!model,
    () => aloftInView(m!, model, view!),
    () => loadAloft(m!, model, view!),
    false,
  );

// ---------- The finest cells around a point or a route (the cards, their graphs, a route's timing) ----------

export type Cells = { generatedAt: string; weather: WeatherGrid[]; daily: DailyGrid[] };

/**
 * All models and daily products at the finest cells around a box, from the service; the last copy when offline. From a
 * pack: cut out of its tiles here, as the service cuts them (core's cellsFor).
 */
async function getCells(b: BBox, m: ConditionsManifest): Promise<Cells | undefined> {
  const pack = packRead;
  if (pack)
    return cellsFor(m, b, async (set, id) => {
      const path =
        set.kind === 'tiles' ? tilePath(set.model, set.run, set.group, id) : dailyPath(set.product, set.day, id);
      const bytes = await pack.read(path);
      return bytes && decodeTile<TileGrid>(await unpack(compression, bytes)).grid;
    }).catch(() => undefined);
  const r = (x: number) => x.toFixed(3);
  const res = await cachedFetch(
    `${CONDITIONS_API}/cells?bbox=${r(b.south)},${r(b.west)},${r(b.north)},${r(b.east)}`,
    false,
  );
  const c = await res?.json().catch(() => undefined);
  if (!c?.weather) throw new Error('no cells'); // the query's error: not the same as a place without a forecast
  return c as Cells;
}

/**
 * The cells around a point or a route (rounded to about 100 m), asked for again when the manifest changes; the last
 * answer for the same box stays while that loads. None when off (a pack without weather), or until the first answer.
 */
export function useCells(b: BBox | undefined, m: ConditionsManifest | undefined, on: boolean) {
  const box = b && [b.south, b.west, b.north, b.east].map((x) => x.toFixed(3)).join(',');
  const q = useQuery({
    queryKey: ['cells', box, m?.generatedAt, packRead?.id],
    queryFn: on && b && m ? async () => (await getCells(b, m)) ?? null : skipToken,
    placeholderData: (last, lastQuery) => (lastQuery?.queryKey[1] === box ? last : undefined),
    gcTime: 5 * 60e3,
  });
  const cells = on && box ? (q.data ?? undefined) : undefined;
  return { cells, loading: on && !!box && !cells && q.isFetching, failed: on && !!box && !cells && q.isError };
}

/** The weather at a picked point, a station or a route, as the cards and graphs take it. */
export type WeatherAt = {
  /** Every model there, and the one shown; none while it loads, or where there is none. */
  models: WeatherGrid[];
  grid?: WeatherGrid;
  daily: DailyGrid[];
  /** Without a grid: why, in a few words. */
  none: string;
};
