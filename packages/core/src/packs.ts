// What an offline pack of a box holds, and how big it is (docs/PLAN-packs.md, step 1): the map's tiles as the map shows
// them (mapStack.ts), the terrain, and one weather model's tiles. Pure: the app's pack builder fetches what this lists,
// and the box picker shows its sizes before anything is downloaded. Nothing here knows a provider: maps are stack
// layers, each a TileSource, and models are sources by footprint.
import { basemap, type BasemapProvider } from './basemaps';
import type { BBox, LatLon } from './domain';
import { mercatorBox, mercatorRange, tileLayers, type StackLayer } from './mapStack';
import { countryAt } from './shapes';
import { covers, pick, sourceInfo, type SourceInfo } from './sources';
import {
  ALOFT_LEVEL,
  ALOFT_TOP,
  BASE_LEVEL,
  coresNear,
  dailyPath,
  finestLevel,
  MAX_LEVEL,
  PREBUILT_GROUPS,
  tilePath,
  tilesFor,
  type ConditionsManifest,
  type CoreEntry,
  type TileGroup,
  type TileId,
} from './tiles';
import { TERRAIN_TILES, type TileSource } from './tileSources';

export type PackDetail = 'overview' | 'standard' | 'detailed';

/** The pack's map zooms at each detail level (at 61° N: z13 ≈ 1:70 000, z14 ≈ 1:35 000, z15 ≈ 1:17 000). */
export const PACK_MAP_ZOOM: Record<PackDetail, number> = { overview: 13, standard: 14, detailed: 15 };
/** The coarsest zoom a pack keeps: the map zoomed out over the whole box. */
export const PACK_MIN_ZOOM = 8;
/**
 * The terrain's finest zoom in a pack: the global terrain is about 30 m, which z12 (about 20 m a pixel at 61° N) holds;
 * finer zooms only blow it up, at about 100 KB a tile. The map overzooms it. Finer terrain comes with our own terrain
 * tile sets (docs/ROADMAP.md, "Our own terrain tiles").
 */
export const PACK_TERRAIN_ZOOM = 12;
/** The largest pack, as estimated before download (decision I): a start, to tune from real packs. */
export const PACK_MAX_BYTES = 250 * 2 ** 20;

/**
 * Bytes per tile as a pack stores them (KB, at z12 and coarser, z13, z14, z15 and finer). Map tiles are re-encoded on
 * the device (WebP, or JPEG where the browser can't write it); these are the JPEG sizes, a little above WebP's, so the
 * estimate holds on any device. The terrain is kept as sent (PNG). Measured 2026-12-20 on four mountain tiles each:
 * Jotunheimen, Davos, Innsbruck. basemap.at's colour map is 512 px a tile.
 */
const TILE_KB: Record<string, [number, number, number, number]> = {
  kartverket: [16, 17, 16, 8],
  'kartverket-greyscale': [16, 15, 15, 8],
  swisstopo: [20, 27, 29, 30],
  'swisstopo-grey': [20, 27, 29, 31],
  'basemap-at': [51, 46, 36, 34],
  'basemap-at-grey': [23, 21, 16, 17],
  bev: [28, 31, 31, 29],
  terrain: [115, 108, 97, 77],
};
const DEFAULT_TILE_KB = 30;
/** One weather tile file of one layer group, all of a run's hours, as sent (gzip): MET Nordic, ICON-CH, ECMWF. */
const WEATHER_FILE_KB = 45;

/** A tile's size in bytes, as a pack stores it. */
export function tileBytes(id: string, z: number): number {
  const kb = TILE_KB[id];
  return (kb ? kb[Math.max(0, Math.min(3, z - 12))] : DEFAULT_TILE_KB) * 1024;
}

export type PackOptions = {
  /** The base map (basemaps.ts): Auto's stack, or one map by name. */
  basemap: string;
  detail: PackDetail;
  /** One weather model for the pack; none: Auto, the model picked at the box's centre. */
  model?: string;
  /** Stop counting once the pack is past PACK_MAX_BYTES (the plan is then `partial`): quick for a box far too big. */
  stopPastLimit?: boolean;
};

export type PackPlan = {
  box: BBox;
  detail: PackDetail;
  map: {
    /** Tiles to write, every zoom from PACK_MIN_ZOOM; tiles no packable map draws are left out (blank). */
    tiles: number;
    bytes: number;
    /** The maps the tiles come from, by id, and their credits. */
    maps: string[];
    credits: string[];
    /** The share of the box (its finest tiles) with no map in the pack: blank offline. */
    blank: number;
    /** Where the blank part is, by country (shapes.ts ids; '' for anywhere else). */
    blankIn: string[];
  };
  terrain: { tiles: number; bytes: number; credit: string };
  weather: {
    model: string;
    aloft?: string;
    /** Tile files: each layer group at the model's finest level over the box, and one per coarser level; aloft's. */
    files: number;
    bytes: number;
    /** The share of the box the model has no data for: no weather there offline. */
    blank: number;
  };
  bytes: number;
  /** Within PACK_MAX_BYTES. */
  fits: boolean;
  /** Counting stopped past the limit (`stopPastLimit`): the sizes are only a part of the pack's. */
  partial?: boolean;
};

const centreOf = (b: BBox): LatLon => ({ lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 });

/** Every web map tile of a box from PACK_MIN_ZOOM to `maxZoom`, coarsest first. */
export function* packTiles(b: BBox, maxZoom: number): Generator<{ z: number; x: number; y: number }> {
  for (let z = PACK_MIN_ZOOM; z <= maxZoom; z++) {
    const r = mercatorRange(b, z);
    for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) yield { z, x, y };
  }
}

/** The layers that draw a pack's tile, bottom first, each whole or clipped: the map's, its packable ones only; empty:
 *  no map there offline. */
export const packTileLayers = (p: BasemapProvider, z: number, x: number, y: number) =>
  tileLayers(p, z, x, y).filter((t) => t.layer.map.packable);

/** Where a pack reads a layer's tiles: the map's own archive when it has one (swisstopo), else its tiles. */
export const packSource = (l: StackLayer): TileSource =>
  l.role === 'own' || 'under' in l.role ? (l.map.packTiles ?? l.tiles) : l.tiles;

/** The weather model's tiles for a box: each group at its finest level, then one level coarser at a time to the top. */
export function weatherTiles(b: BBox, model: SourceInfo): TileId[] {
  const out: TileId[] = [];
  for (let level = finestLevel(model.resolutionKm); level <= MAX_LEVEL; level++) out.push(...tilesFor(b, level));
  return out;
}

/** The share of a box a source has no data for, from a 5 × 5 grid of places. */
function uncovered(s: SourceInfo, b: BBox): number {
  let out = 0;
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 5; j++) {
      const p = {
        lat: b.south + ((i + 0.5) / 5) * (b.north - b.south),
        lon: b.west + ((j + 0.5) / 5) * (b.east - b.west),
      };
      if (!covers(s, p)) out++;
    }
  return out / 25;
}

/** The weather a pack holds: the model (Auto: picked at the box's centre), its aloft model, and the files to fetch. */
export function packWeather(b: BBox, modelId?: string): PackPlan['weather'] {
  const centre = centreOf(b);
  const model = (modelId && sourceInfo(modelId)) || pick('weather', centre)!;
  const aloft = pick('aloft', centre);
  const groups: TileGroup[] = PREBUILT_GROUPS;
  const files = groups.length * weatherTiles(b, model).length + (aloft ? tilesFor(b, ALOFT_LEVEL).length : 0);
  return {
    model: model.id,
    aloft: aloft?.id,
    files,
    bytes: files * WEATHER_FILE_KB * 1024,
    blank: uncovered(model, b),
  };
}

/**
 * What a pack of a box holds and how big it is, before anything is fetched. The map: each tile as the map shows it,
 * from the packable maps only, so a part no packable map draws is blank (decision B). The weather: one model, blank
 * where it has no data (decision E). Sizes are estimates, from each map's measured bytes per tile.
 */
export function planPack(box: BBox, o: PackOptions): PackPlan {
  const provider = basemap(o.basemap);
  const maxZoom = PACK_MAP_ZOOM[o.detail];
  let tiles = 0,
    bytes = 0,
    finest = 0,
    blank = 0;
  const maps = new Set<string>(),
    blankIn = new Set<string>();
  const weather = packWeather(box, o.model);
  let terrainTiles = 0,
    terrainBytes = 0;
  for (const t of packTiles(box, Math.min(PACK_TERRAIN_ZOOM, TERRAIN_TILES.maxzoom))) {
    terrainTiles++;
    terrainBytes += tileBytes('terrain', t.z);
  }
  let partial = false;
  for (const { z, x, y } of packTiles(box, maxZoom)) {
    if (o.stopPastLimit && bytes + terrainBytes + weather.bytes > PACK_MAX_BYTES) {
      partial = true;
      break;
    }
    const layers = packTileLayers(provider, z, x, y);
    if (z === maxZoom) finest++;
    if (!layers.length) {
      if (z === maxZoom) {
        blank++;
        const b = mercatorBox(z, x, y);
        if (blankIn.size < 8) blankIn.add(countryAt(centreOf(b)) ?? '');
      }
      continue;
    }
    tiles++;
    // A tile of several layers is written as one image: about the size of its topmost map's.
    const top = layers[layers.length - 1].layer;
    bytes += tileBytes(top.map.id, z);
    for (const l of layers) maps.add(l.layer.map.id);
  }
  const credits = [...new Set([...maps].map((id) => basemap(id).attribution))];
  const total = bytes + terrainBytes + weather.bytes;
  return {
    box,
    detail: o.detail,
    map: { tiles, bytes, maps: [...maps], credits, blank: finest ? blank / finest : 0, blankIn: [...blankIn] },
    terrain: { tiles: terrainTiles, bytes: terrainBytes, credit: TERRAIN_TILES.attribution },
    weather,
    bytes: total,
    fits: total <= PACK_MAX_BYTES,
    ...(partial && { partial }),
  };
}

/** The finest detail level whose pack of the box fits, finest first; none when even an overview is too big. */
export function fittingDetail(box: BBox, o: Omit<PackOptions, 'detail'>): PackDetail | undefined {
  for (const detail of ['detailed', 'standard', 'overview'] as PackDetail[])
    if (planPack(box, { ...o, detail, stopPastLimit: true }).fits) return detail;
  return undefined;
}

// ---------- The conditions a pack holds (step 3) ----------
//
// The same files the app reads online, at the same paths under the conditions API (tiles, daily tiles, core files),
// and a manifest cut down to the pack: its one model, the aloft model, the daily products and the avalanche parts in
// the box, each "built" over the box only. In pack mode the app reads these instead of the network (step 4).

export type PackConditions = {
  /** The manifest as the pack has it. */
  manifest: ConditionsManifest;
  /** The files to fetch, as paths under the conditions API. */
  paths: string[];
  model: string;
  aloft?: string;
  /** The weather's last hour: the run plus the model's forecast length. */
  until: string;
};

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/** Tiles from a level up to the coarsest, over a box. */
const levelsOver = (b: BBox, from: number, to = MAX_LEVEL) => {
  const out: TileId[] = [];
  for (let l = from; l <= to; l++) out.push(...tilesFor(b, l));
  return out;
};

/**
 * What a pack of a box keeps of the conditions, from the latest manifest: one weather model (Auto: the one picked at
 * the box's centre among those built), every layer group from its finest level up; the aloft model's wind aloft; the
 * daily products built over the box, their latest day; and the core parts (avalanche, observations) whose box meets
 * it. Where the model has no data in the box, there is none in the pack: no other model fills in (decision E).
 */
export function packConditions(m: ConditionsManifest, box: BBox, modelId?: string): PackConditions {
  const centre = centreOf(box),
    built = (id: string) => !!m.models[id];
  const model = modelId && built(modelId) ? modelId : pick('weather', centre, built)?.id;
  if (!model) throw new Error('No weather model built for this box');
  const aloft = pick('aloft', centre, built)?.id;
  const mm = m.models[model];
  const paths: string[] = [];
  for (const g of PREBUILT_GROUPS)
    for (const t of levelsOver(box, mm.finest ?? BASE_LEVEL)) paths.push(tilePath(model, mm.run, g, t));
  const models: ConditionsManifest['models'] = { [model]: { ...mm, runs: [mm.run], built: box, builtAll: [box] } };
  if (aloft) {
    const am = m.models[aloft];
    for (const t of levelsOver(box, ALOFT_LEVEL, ALOFT_TOP)) paths.push(tilePath(aloft, am.run, 'aloft', t));
    models[aloft] ??= { ...am, runs: [am.run], built: box, builtAll: [box] };
  }
  const daily: NonNullable<ConditionsManifest['daily']> = {};
  for (const [p, d] of Object.entries(m.daily ?? {})) {
    if (!(d.builtAll ?? (d.built ? [d.built] : [])).some((b) => meets(b, box))) continue;
    daily[p] = { ...d, days: [d.day], built: box, builtAll: [box] };
    for (const t of levelsOver(box, BASE_LEVEL)) paths.push(dailyPath(p, d.day, t));
  }
  const cores: Record<string, CoreEntry> = {};
  for (const c of coresNear(m))
    if (!c.box || meets(c.box, box)) {
      const { part, ...entry } = c;
      cores[part] = entry;
      paths.push(entry.path);
    }
  const horizon = sourceInfo(model)?.horizonH ?? 48;
  return {
    manifest: {
      ...m,
      models,
      daily,
      cores,
      core: cores.varsom ? { path: cores.varsom.path, generatedAt: cores.varsom.generatedAt } : undefined,
    },
    paths,
    model,
    aloft,
    until: new Date(Date.parse(mm.run) + horizon * 3600e3).toISOString(),
  };
}

/** The stations a pack keeps: those in its box. */
export const stationsInBox = <S extends { position: LatLon }>(list: S[], b: BBox) =>
  list.filter(
    (s) =>
      s.position.lat >= b.south && s.position.lat <= b.north && s.position.lon >= b.west && s.position.lon <= b.east,
  );
