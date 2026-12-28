// What an offline pack of a box holds, and how big it is (docs/PLAN-packs.md, step 1): the tiles of each map that shows
// there (mapStack.ts), the terrain, and one weather model's tiles. Pure: the app's pack builder fetches what this lists,
// and the box picker shows its sizes before anything is downloaded. Nothing here knows a provider: maps are stack
// layers, each a TileSource, and models are sources by footprint.
import { BASEMAPS, basemap, type BasemapProvider } from './basemaps';
import type { BBox, LatLon } from './domain';
import {
  FILL_MARGIN_KM,
  mercatorBox,
  mercatorRange,
  stackLayers,
  tileArea,
  tilePlace,
  tileUnder,
  type Drawn,
  type StackLayer,
  type TileArea,
} from './mapStack';
import { boxAgainstShape, boxInShape, countryAt } from './shapes';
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
import { terrainSourcesIn } from './terrains/index';
import { isTileset, isVector, type TileSource, type TilesetTiles } from './tileSources';

export type PackDetail = 'overview' | 'standard' | 'detailed';

/** The finest zoom of the map's pictures in a pack at each detail level (at 61° N: z13 ≈ 1:70 000, z14 ≈ 1:35 000,
 *  z15 ≈ 1:17 000). */
export const PACK_MAP_ZOOM: Record<PackDetail, number> = { overview: 13, standard: 14, detailed: 15 };
/** The coarsest zoom a pack keeps: the map zoomed out over the whole box. */
export const PACK_MIN_ZOOM = 8;
/**
 * The terrain's finest zoom in a pack, about 20 m a pixel at 61° N and 26 m in the Alps: chosen for the global terrain
 * (about 30 m), at about 100 KB a tile. The map overzooms it. Where the terrain is finer (Mapterhorn's), a pack holds
 * less than the map online (docs/PLAN-terrain.md, "Not done").
 */
export const PACK_TERRAIN_ZOOM = 12;
/** The largest pack, as estimated before download (decision I): a start, to tune from real packs. */
export const PACK_MAX_BYTES = 250 * 2 ** 20;

/**
 * Bytes per tile as a pack stores them (KB, at z12 and coarser, z13, z14, z15 and finer). Pictures are re-encoded on the
 * device (WebP, or JPEG where the browser can't write it); these are the JPEG sizes, a little above WebP's, so the
 * estimate holds on any device. Vector tiles are packed with gzip: sizes by zoom, in their maps' `packKb`. The terrain is
 * kept as sent (PNG). Measured 2026-12-20 on four mountain tiles each: Jotunheimen, Davos, Innsbruck; vector tiles
 * 2026-12-28 on a mountain and a valley box each. basemap.at's colour map is 512 px a tile.
 */
const TERRAIN_KB: [number, number, number, number] = [115, 108, 97, 77];
const DEFAULT_TILE_KB = 30;
/** A picture with a country cut out of it, along a border: mostly see-through. */
const CUT_TILE_KB = 12;
/** One weather tile file of one layer group, all of a run's hours, as sent (gzip): MET Nordic, ICON-CH, ECMWF. */
const WEATHER_FILE_KB = 45;

/** A tile's size in bytes, as a pack stores it. */
export function tileBytes(id: string, z: number): number {
  const kb = id === 'terrain' ? TERRAIN_KB : BASEMAPS.find((p) => p.id === id)?.packKb;
  const at = Array.isArray(kb) ? kb[Math.max(0, Math.min(3, z - 12))] : kb?.[z];
  return (at ?? DEFAULT_TILE_KB) * 1024;
}

export type PackOptions = {
  /** The base map (basemaps.ts): Auto's stack, or one map by name. */
  basemap: string;
  detail: PackDetail;
  /** One weather model for the pack; none: Auto, the model picked at the box's centre. */
  model?: string;
  /** Stop counting once the pack is past PACK_MAX_BYTES (the plan is then `partial`): quick for a box far too big. */
  stopPastLimit?: boolean;
  /** Our tile sets that aren't there: the maps under them go in instead. */
  missing?: MissingSets;
};

export type PackPlan = {
  box: BBox;
  detail: PackDetail;
  map: {
    /** Tiles to write, of every map; places no packable map draws are left out (blank). */
    tiles: number;
    bytes: number;
    /** The maps the tiles come from, by id, and their credits. */
    maps: string[];
    credits: string[];
    /** The share of the box (its tiles at BLANK_ZOOM) with no map in the pack: blank offline. */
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

/** Where a pack's blank part is counted: every map a pack holds has this zoom, or ends just before it for another. */
const BLANK_ZOOM = PACK_MAP_ZOOM.overview;

/** Every web map tile of a box from `minZoom` to `maxZoom`, coarsest first. */
export function* packTiles(
  b: BBox,
  maxZoom: number,
  minZoom = PACK_MIN_ZOOM,
): Generator<{ z: number; x: number; y: number }> {
  for (let z = minZoom; z <= maxZoom; z++) {
    const r = mercatorRange(b, z);
    for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) yield { z, x, y };
  }
}

/** Where a pack reads a layer's tiles: the map's own archive when it has one (swisstopo), else its tiles. */
export const packSource = (l: StackLayer): TileSource =>
  l.role === 'own' || 'under' in l.role ? (l.map.packTiles ?? l.tiles) : l.tiles;

/**
 * The zooms a pack keeps of a layer. A map we draw ourselves is kept whole, whatever the detail level: it is small, and
 * a coarser choice would lose its paths and contour lines. In Auto it ends where the map under it takes over
 * (`drawnTo`). Its tiles are twice a picture's size on the map, so its first zoom is one coarser.
 */
export function packZooms(l: StackLayer, detail: PackDetail): [number, number] {
  const s = packSource(l),
    first = (z: number) => Math.max(z, s.minzoom ?? 0);
  if (isVector(s)) return [first(PACK_MIN_ZOOM - 1), Math.min(s.maxzoom, Math.floor(l.drawnTo ?? s.maxzoom))];
  return [first(PACK_MIN_ZOOM), Math.min(s.maxzoom, PACK_MAP_ZOOM[detail])];
}

/** Our tile sets known to be missing (a self-hosted stack without them): none, unless asked. */
export type MissingSets = (s: TilesetTiles) => boolean;
const NONE_MISSING: MissingSets = () => false;

/** One of a pack's tiles: a layer's, with the countries that our drawings above it take cut out. */
export type PackTile = { layer: StackLayer; cut: TileArea[] };

/** Do our own pictures fill a tile? A set of ours holds all of its country, and a pack never fails to load it. */
function picturesFill({ map, tiles }: StackLayer, b: BBox): boolean {
  const outline = map.map?.outline;
  return isTileset(tiles) && !tiles.vector && !!outline && boxInShape(outline, b, FILL_MARGIN_KM);
}

/** Is a tile of a national map without a footprint (Kartverket's: empty tiles far past Norway) well inside the country of
 *  another map of the stack? Online its empty tiles do no harm; a pack would fetch and count them. */
function emptyIn(l: StackLayer, other: StackLayer, b: BBox): boolean {
  const own = l.map.map?.outline,
    there = other.map.map?.outline;
  return !l.area && !!own && !!there && own.name !== there.name && boxInShape(there, b, FILL_MARGIN_KM);
}

/**
 * The layers whose tile a pack keeps, bottom first: those the map draws there, the packable ones only; empty: no map
 * there offline. As online, no other map is kept under our own drawing of a country, nor under our pictures of one.
 */
export function packTileLayers(
  p: BasemapProvider,
  detail: PackDetail,
  z: number,
  x: number,
  y: number,
  missing = NONE_MISSING,
): PackTile[] {
  const b = mercatorBox(z, x, y);
  const kept = stackLayers(p).flatMap((layer): PackTile[] => {
    if (typeof layer.role === 'object' && 'over' in layer.role) return []; // an archive holds a map's own tiles only
    const [first, last] = packZooms(layer, detail);
    if (!layer.map.packable || z < first || z > last || (isTileset(layer.tiles) && missing(layer.tiles))) return [];
    if (tilePlace(layer, z, x, y) === 'skip') return [];
    const { skip, cut } = tileUnder(layer, b, z, missing);
    return skip ? [] : [{ layer, cut }];
  });
  return kept.filter(
    ({ layer }, i) =>
      !kept.slice(i + 1).some((above) => picturesFill(above.layer, b)) &&
      !stackLayers(p).some((other) => emptyIn(layer, other, b)),
  );
}

/** Our tile sets that a base map draws in a box, to ask whether they are there (`probeTile`) before a pack is made. */
export function packSets(p: BasemapProvider, box: BBox): Pick<Drawn, 'tiles' | 'area'>[] {
  // The coarsest tiles reach well past the box.
  const { x0, x1, y0, y1 } = mercatorRange(box, PACK_MIN_ZOOM - 1),
    a = mercatorBox(PACK_MIN_ZOOM - 1, x0, y0),
    z = mercatorBox(PACK_MIN_ZOOM - 1, x1, y1),
    reach = { west: a.west, north: a.north, east: z.east, south: z.south };
  return stackLayers(p).flatMap(({ map, tiles }) => {
    const area = tileArea(map);
    return isTileset(tiles) && area && boxAgainstShape(area.shape, reach, area.growKm) !== 'outside'
      ? [{ tiles, area }]
      : [];
  });
}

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
 * What a pack of a box holds and how big it is, before anything is fetched. The map: the tiles of each map the box
 * shows, the packable ones only, so a part no packable map draws is blank (decision B). The weather: one model, blank
 * where it has no data (decision E). Sizes are estimates, from each map's measured bytes per tile.
 */
export function planPack(box: BBox, o: PackOptions): PackPlan {
  const provider = basemap(o.basemap);
  const zooms = stackLayers(provider).map((l) => packZooms(l, o.detail)),
    minZoom = Math.min(...zooms.map((z) => z[0])),
    maxZoom = Math.max(BLANK_ZOOM, ...zooms.map((z) => z[1]));
  let tiles = 0,
    bytes = 0,
    finest = 0,
    blank = 0;
  const maps = new Set<string>(),
    blankIn = new Set<string>();
  const weather = packWeather(box, o.model);
  let terrainTiles = 0,
    terrainBytes = 0;
  for (const t of packTiles(box, PACK_TERRAIN_ZOOM)) {
    terrainTiles++;
    terrainBytes += tileBytes('terrain', t.z);
  }
  let partial = false;
  for (const { z, x, y } of packTiles(box, maxZoom, minZoom)) {
    if (o.stopPastLimit && bytes + terrainBytes + weather.bytes > PACK_MAX_BYTES) {
      partial = true;
      break;
    }
    const layers = packTileLayers(provider, o.detail, z, x, y, o.missing);
    if (z === BLANK_ZOOM) {
      finest++;
      if (!layers.length) {
        blank++;
        const b = mercatorBox(z, x, y);
        if (blankIn.size < 8) blankIn.add(countryAt(centreOf(b)) ?? '');
      }
    }
    for (const { layer, cut } of layers) {
      tiles++;
      const id = layer.map.id;
      bytes += cut.length ? Math.min(CUT_TILE_KB * 1024, tileBytes(id, z)) : tileBytes(id, z);
      maps.add(id);
    }
  }
  const credits = [...new Set([...maps].map((id) => basemap(id).attribution))];
  const total = bytes + terrainBytes + weather.bytes;
  return {
    box,
    detail: o.detail,
    map: { tiles, bytes, maps: [...maps], credits, blank: finest ? blank / finest : 0, blankIn: [...blankIn] },
    terrain: {
      tiles: terrainTiles,
      bytes: terrainBytes,
      credit: terrainSourcesIn(box, PACK_TERRAIN_ZOOM)
        .map((s) => s.attribution)
        .join(' · '),
    },
    weather,
    bytes: total,
    fits: total <= PACK_MAX_BYTES,
    ...(partial && { partial }),
  };
}

/** Does the detail level change a box's pack? Not where all its maps are our own drawings: they are kept whole. */
export const detailMatters = (box: BBox, o: Omit<PackOptions, 'detail'>): boolean =>
  planPack(box, { ...o, detail: 'overview' }).bytes !== planPack(box, { ...o, detail: 'detailed' }).bytes;

/**
 * Can the app still draw these maps of a pack (each with its tile set, if it is one of ours)? Not when a map is gone or
 * drawn from another set since the pack was made: then the pack must be made again.
 */
export const packDrawable = (basemapId: string, maps: { map: string; tileset?: string }[]): boolean => {
  const stack = stackLayers(basemap(basemapId));
  return maps.every((m) =>
    stack.some((l) => l.map.id === m.map && (isTileset(l.tiles) ? l.tiles.tileset : undefined) === m.tileset),
  );
};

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
