// Settings, all from the environment, so the same service runs on localhost now and hosted later.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGIONS, sourcesFor, type BBox, type Region } from '@whitelark/core';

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
  port: num('PORT', 5201),
  /** Tiles, the core file, kept places and the budget's ledger. */
  cacheDir: process.env.CACHE_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../.cache'),
  /** Open-Meteo's forecast endpoint; point it at a self-hosted Open-Meteo to drop the limits below. */
  openMeteoUrl,
  /** The source's limits, in its calls. Defaults: the free tier's, a little under, for the public API; none for our own. */
  limits: publicApi
    ? { minute: num('CALLS_PER_MINUTE', 550), hour: num('CALLS_PER_HOUR', 4500), day: num('CALLS_PER_DAY', 9500) }
    : { minute: num('CALLS_PER_MINUTE', NONE), hour: num('CALLS_PER_HOUR', NONE), day: num('CALLS_PER_DAY', NONE) },
  /** One ledger of calls per source host. */
  budgetFile: `budget-${new URL(openMeteoUrl).host.replace(/[^\w.-]/g, '_')}.json`,
  /** The builder may spend up to this share of the hour's and the day's calls; the rest is kept for requests. */
  refreshShare: num('REFRESH_SHARE', 0.6),
  /**
   * Where tiles, the core file, the manifest and kept places live. STORE=disk: a folder (one machine). STORE=s3: a
   * bucket every copy of the service shares (MinIO locally, S3/R2 in the cloud), which a CDN can serve directly.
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
   * and group (per product and day for daily tiles), read by byte range, plus single files for tiles made on request.
   * files: one object per tile, as before 2026-12-14.
   */
  tileStorage: (process.env.TILE_STORAGE ?? 'pmtiles') as 'pmtiles' | 'files',
  /**
   * Where the app should fetch tiles and files from, if not from this service: something that answers the API's own
   * paths (a CDN in front of it, or the Worker in front of the bucket), not the bucket itself (its layout differs).
   */
  publicBase: process.env.PUBLIC_BASE || undefined,
  /**
   * The builder: which regions it builds ahead (BUILD_REGIONS, default all in the source registry), each with the
   * models it prefers over its box. BUILD_MODELS limits the models; BUILD_BBOX (lat1,lon1,lat2,lon2) replaces the
   * regions' boxes (for trying one place). How often it checks for runs.
   */
  /** Threads that read Open-Meteo's answers (0: on the main thread). A few: Docker keeps cores to spare. */
  sourceWorkers: num('SOURCE_WORKERS', publicApi ? 0 : 4),
  /** Threads fitting coarse tiles from finer ones (shared/fitPool.ts); 0: in the process. */
  fitWorkers: num('FIT_WORKERS', 4),
  /** Tile files kept in memory (packed), in MB: the fitting reads the finer tiles from here, not the store. */
  memoryMB: num('TILE_MEMORY_MB', 1024),
  build: {
    regions: (process.env.BUILD_REGIONS ?? REGIONS.map((r) => r.id).join(',')).split(',').map((s) => s.trim()).filter(Boolean),
    models: (process.env.BUILD_MODELS || sourcesFor('weather').map((s) => s.id).join(',')).split(',').map((s) => s.trim()).filter(Boolean),
    bbox: process.env.BUILD_BBOX ? (() => {
      const [south, west, north, east] = process.env.BUILD_BBOX!.split(',').map(Number);
      return { south, west, north, east } as BBox;
    })() : undefined,
    everyMin: num('BUILD_EVERY_MIN', 5),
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
    daily: (process.env.BUILD_DAILY ?? [...sourcesFor('dailyWeather'), ...sourcesFor('snowpack')].map((s) => s.id).join(',')).split(',').map((s) => s.trim()).filter(Boolean),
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

/** What the builder builds ahead, per region: its box and the models it prefers there (within BUILD_MODELS). */
export type RegionBuild = { region: Region; bbox: BBox; models: string[] };
export const buildPlan: RegionBuild[] = REGIONS.filter((r) => config.build.regions.includes(r.id)).map((region) => ({
  region,
  bbox: config.build.bbox ?? region.bbox,
  models: (region.prefer.weather ?? []).filter((m) => config.build.models.includes(m)),
}));
/** The boxes of the regions that use a source for a port. */
export const boxesUsing = (port: keyof Region['prefer'], id: string) =>
  buildPlan.filter((p) => p.region.prefer[port]?.includes(id)).map((p) => p.bbox);
/** The smallest box around some boxes. */
export const around = (boxes: BBox[]): BBox | undefined => boxes.length ? {
  south: Math.min(...boxes.map((b) => b.south)), west: Math.min(...boxes.map((b) => b.west)),
  north: Math.max(...boxes.map((b) => b.north)), east: Math.max(...boxes.map((b) => b.east)),
} : undefined;
