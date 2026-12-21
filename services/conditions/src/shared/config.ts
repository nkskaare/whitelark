// Settings, all from the environment, so the same service runs on localhost now and hosted later.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUILD_AREAS,
  areaModels,
  buildAreas,
  buildBoxes,
  countriesFor,
  countryAt,
  inBuildArea,
  sourceInfo,
  sourcesFor,
  type BBox,
  type BuildArea,
  type BuiltCountry,
  type LatLon,
} from '@whitelark/core';
import { parseMinHours } from './spacing';

const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && process.env[name] !== '' && process.env[name] != null ? v : fallback;
};

const openMeteoUrl = process.env.OPEN_METEO_URL ?? 'https://api.open-meteo.com/v1/forecast';
/** Our own Open-Meteo has no call limits; Open-Meteo's public API has the free tier's. */
export const publicApi = new URL(openMeteoUrl).host.endsWith('open-meteo.com');
const NONE = 1e12;

export const config = {
  /** The release this runs: set in the published image (release.yml), absent in a checkout. */
  version: process.env.WHITELARK_VERSION || undefined,
  /** The disk store's folder (STORE=disk), the tile sets being written and the budget's ledger. */
  cacheDir: process.env.CACHE_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../.cache'),
  /** Open-Meteo's forecast endpoint; point it at a self-hosted Open-Meteo to drop the limits below. */
  openMeteoUrl,
  /** The source's limits, in its calls. Defaults: the free tier's, a little under, for the public API; none for our own. */
  limits: publicApi
    ? { minute: num('CALLS_PER_MINUTE', 550), hour: num('CALLS_PER_HOUR', 4500), day: num('CALLS_PER_DAY', 9500) }
    : { minute: num('CALLS_PER_MINUTE', NONE), hour: num('CALLS_PER_HOUR', NONE), day: num('CALLS_PER_DAY', NONE) },
  /** One ledger of calls per source host. */
  budgetFile: `budget-${new URL(openMeteoUrl).host.replace(/[^\w.-]/g, '_')}.json`,
  /**
   * Where tiles, the core file and the manifest go. STORE=disk: a folder (tests, a try without Docker). STORE=s3: the
   * bucket the Worker (services/edge) serves (SeaweedFS locally, S3 or R2 in the cloud).
   */
  store: (process.env.STORE ?? 'disk') as 'disk' | 's3',
  storeDir: process.env.STORE_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../.cache/store'),
  s3: {
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION ?? 'us-east-1',
    bucket: process.env.S3_BUCKET ?? 'whitelark',
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? (process.env.S3_ENDPOINT ? 'true' : 'false')) === 'true',
  },
  /**
   * How weather and daily tiles sit in the store (shared/tileStorage.ts). pmtiles: one PMTiles archive per model run
   * and group (per product and day for daily tiles), read by byte range.
   * files: one object per tile, as before 2026-12-14.
   */
  tileStorage: (process.env.TILE_STORAGE ?? 'pmtiles') as 'pmtiles' | 'files',
  /**
   * The builder: which build areas it builds ahead (BUILD_AREAS, default all in the source registry: nordic, alps;
   * BUILD_REGIONS, its name before build areas, is read too, and a country there stands for its area), each with its
   * models over its countries' boxes. BUILD_MODELS limits the models; BUILD_BBOX (lat1,lon1,lat2,lon2) replaces the
   * countries' boxes (for trying one place). How often it checks for runs.
   */
  /** Threads that read Open-Meteo's answers (0: on the main thread). A few: Docker keeps cores to spare. */
  sourceWorkers: num('SOURCE_WORKERS', publicApi ? 0 : 4),
  /** Threads fitting coarse tiles from finer ones (shared/fitPool.ts); 0: in the process. */
  fitWorkers: num('FIT_WORKERS', 4),
  /** Tile files kept in memory (packed), in MB: the fitting reads the finer tiles from here, not the store. */
  memoryMB: num('TILE_MEMORY_MB', 1024),
  build: {
    areas: (process.env.BUILD_AREAS || process.env.BUILD_REGIONS || BUILD_AREAS.map((a) => a.id).join(','))
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    models: (
      process.env.BUILD_MODELS ||
      sourcesFor('weather')
        .map((s) => s.id)
        .join(',')
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    bbox: process.env.BUILD_BBOX
      ? (() => {
          const [south, west, north, east] = process.env.BUILD_BBOX!.split(',').map(Number);
          return { south, west, north, east } as BBox;
        })()
      : undefined,
    everyMin: num('BUILD_EVERY_MIN', 5),
    /**
     * Hours between a model's built runs, at least (BUILD_MIN_HOURS=met-nordic:3), by the runs' own times (spacing.ts).
     * A model not listed: every new run. For a machine that can't build a model's runs as fast as they come.
     */
    minHours: parseMinHours(process.env.BUILD_MIN_HOURS),
    /**
     * Minutes to wait after the source has a new run before building it: our own Open-Meteo's sync checks for new
     * files every 10 minutes, so building at once would label the previous run's data as the new run.
     */
    lagMin: num('BUILD_LAG_MIN', publicApi ? 0 : 15),
    /** Runs kept per model (older tiles are deleted). */
    keepRuns: num('KEEP_RUNS', 3),
    /** Tiles made at once. Most of a tile's time is waiting for the source, so many at once. */
    concurrency: num('BUILD_CONCURRENCY', publicApi ? 4 : 16),
    /**
     * Requests to the weather source at once, shared by everything in the process (all models, all tiles). Our own
     * Open-Meteo answers about 36 MET Nordic requests a second at 16 at once, 48–52 at 32 (about 10 of 12 cores busy),
     * and fewer at 64 (2026-12-11, a MacBook). A second Open-Meteo on the same machine gave nothing: it shares the cores.
     */
    requests: num('SOURCE_REQUESTS', publicApi ? 4 : 32),
    /** Daily history and the snow model: products built once a day, days back and ahead, days of builds kept. */
    daily: (
      process.env.BUILD_DAILY ??
      [...sourcesFor('dailyWeather'), ...sourcesFor('snowpack'), ...sourcesFor('uv')].map((s) => s.id).join(',')
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    pastDays: num('DAILY_PAST_DAYS', 14),
    forecastDays: num('DAILY_FORECAST_DAYS', 2),
    keepDays: num('KEEP_DAYS', 3),
  },
  /**
   * Weather stations from MET Norway's Frost: the client id (free, registered with an e-mail at frost.met.no; never in
   * the app or the repository), how often the latest values are fetched, and the days of hourly values kept.
   */
  stations: {
    frostClientId: process.env.FROST_CLIENT_ID || undefined,
    /** NVE's HydAPI key (free, an e-mail at hydapi.nve.no/Users): NVE's snow stations. */
    nveApiKey: process.env.NVE_API_KEY || undefined,
    /** Statens vegvesen's DATEX user (free, "Request access to DATEX"): road weather stations. Never shown to users. */
    vegvesenUser: process.env.VEGVESEN_USER || undefined,
    vegvesenPassword: process.env.VEGVESEN_PASSWORD || undefined,
    everyMin: num('STATIONS_EVERY_MIN', 20),
    keepDays: num('STATIONS_KEEP_DAYS', 14),
  },
  /** Forecast length, and how long it stays hourly before 3-hourly steps. */
  hours: 168,
  hourlyFor: 72,
};

/**
 * What the builder builds ahead (docs/PLAN-footprints.md): per build area, its countries' boxes, the boxes its weather
 * is fetched over (its countries' and its shape's) and its models (within BUILD_MODELS). BUILD_BBOX replaces them all.
 */
export type AreaBuild = { area: BuildArea; countries: BuiltCountry[]; boxes: BBox[]; models: string[] };
export const buildPlan: AreaBuild[] = buildAreas(config.build.areas).map((area) => ({
  area,
  countries: area.countries.map((c) => ({ id: c.id, bbox: config.build.bbox ?? c.bbox })),
  boxes: config.build.bbox ? [config.build.bbox] : buildBoxes(area),
  models: areaModels(area).filter((m) => config.build.models.includes(m)),
}));
/** Is a place in a build area the builder builds: where it fetches weather (the land mask, products/mask.ts). */
export const inBuilt = (p: LatLon, country = countryAt(p)) => buildPlan.some((b) => inBuildArea(b.area, p, country));
/** Every built country, in the build areas' order: the land the builder fetches weather for. */
export const builtCountries = buildPlan.flatMap((p) => p.countries);
/** The built countries where a source has data, by its footprint (a daily product, a station network). */
export const countriesUsing = (id: string) => {
  const s = sourceInfo(id);
  return s ? countriesFor(s, builtCountries) : [];
};
/**
 * The boxes the builder builds a daily product over: all the build areas' for one that covers the world (UV), else
 * the built countries in its footprint (seNorge: Norway).
 */
export const boxesForDaily = (id: string): BBox[] =>
  sourceInfo(id)?.footprint === 'world' ? buildPlan.flatMap((p) => p.boxes) : countriesUsing(id).map((c) => c.bbox);
/** The boxes the builder builds a model over: those of the build areas that build it. */
export const boxesForModel = (model: string) =>
  buildPlan.filter((p) => p.models.includes(model)).flatMap((p) => p.boxes);
/** The smallest box around some boxes. */
export const around = (boxes: BBox[]): BBox | undefined =>
  boxes.length
    ? {
        south: Math.min(...boxes.map((b) => b.south)),
        west: Math.min(...boxes.map((b) => b.west)),
        north: Math.max(...boxes.map((b) => b.north)),
        east: Math.max(...boxes.map((b) => b.east)),
      }
    : undefined;
