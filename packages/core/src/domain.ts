// Domain types. Our vocabulary, independent of any upstream API.
import type { Range, SnowProfile, StabilityTest, Wetness } from './snowpack';

export type LatLon = { lat: number; lon: number };
export type BBox = { south: number; west: number; north: number; east: number };

/** Every piece of fetched data says where it came from and when. */
export type Provenance = { source: string; fetchedAt: string };

export type Area = {
  id: string;
  name: string;
  bbox: BBox;
  center: LatLon;
};

// ---------- Avalanche ----------

/** Order matches the 8-sector compass: N, NE, E, SE, S, SW, W, NW. */
export const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Aspect = (typeof ASPECTS)[number];

export type ElevationBand =
  | { kind: 'all' }
  | { kind: 'above'; m: number }
  | { kind: 'below'; m: number }
  | { kind: 'between'; lower: number; upper: number }
  | { kind: 'outside'; lower: number; upper: number };

export type AvalancheProblem = {
  type: string; // normalised slug, e.g. 'wind-slab'
  label: string; // human label from the source
  aspects: Aspect[];
  elevation: ElevationBand;
  trigger?: string;
  probability?: string;
  size?: string;
  cause?: string;
};

export type ForecastRegion = {
  id: string;
  name: string;
  /** Outer ring as [lon, lat] pairs (GeoJSON order). */
  polygon: [number, number][];
};

export type AvalancheForecast = Provenance & {
  regionId: string;
  regionName: string;
  validFrom: string;
  validTo: string;
  dangerLevel: number; // 0 = not assessed, 1..5
  summary: string;
  problems: AvalancheProblem[];
};

// ---------- Observations ----------

export type Observation = Provenance & {
  id: string;
  time: string;
  position: LatLon;
  elevation?: number;
  kinds: string[]; // e.g. ['danger-sign', 'avalanche', 'snow-profile']
  title: string;
  /** Plain text of everything observed, for sources without structured parts. */
  summary: string;
  observer?: string;
  url?: string;
  /** The structured parts, where the source has them. Free text stays in the observer's language. */
  detail?: ObservationDetail;
};

export type ObservationDetail = {
  dangerSigns?: { sign: string; comment?: string }[];
  /** Avalanche activity over a period: how many, what kind, where. */
  activity?: {
    count: string;
    type?: string;
    size?: number;
    trigger?: string;
    aspects: Aspect[];
    elevation?: ElevationBand;
    from?: string;
    to?: string;
    comment?: string;
  }[];
  /** Single avalanches. */
  avalanches?: {
    time?: string;
    start?: LatLon;
    stop?: LatLon;
    startM?: number;
    stopM?: number;
    aspects: Aspect[];
    type?: string;
    trigger?: string;
    size?: number;
    terrain?: string;
    comment?: string;
  }[];
  /** The observer's own assessment of the danger. */
  assessment?: { danger?: number; forecastRight?: boolean; comment?: string };
  /** Avalanche problems as the observer saw them, with the weak layer's "lemons" where given. */
  problems?: (AvalancheProblem & {
    depth?: string;
    /** Weak-layer warning signs: it collapses easily and cleanly, it is thin, the slab over it is soft, its crystals are big. */
    lemons?: { easy?: boolean; thin?: boolean; soft?: boolean; crystal?: boolean };
    comment?: string;
  })[];
  weather?: {
    precipitation?: string;
    windMs?: number;
    windFromDeg?: number;
    airC?: number;
    cloudPct?: number;
    comment?: string;
  };
  surface?: {
    type?: string;
    drift?: string;
    wetness?: Range<Wetness>;
    newSnowCm?: number;
    snowDepthCm?: number;
    /** Lowest elevation with snow (m). */
    snowLineM?: number;
    skiing?: string;
    comment?: string;
  };
  profile?: SnowProfile;
  /** Stability tests not drawn into a profile. */
  tests?: StabilityTest[];
  photos?: { thumb: string; large: string; credit?: string; caption?: string }[];
  comment?: string;
};

// ---------- Weather ----------

export type WeatherVariable =
  | 'temperature'
  | 'windSpeed'
  | 'windGust'
  | 'windDirection'
  | 'precipitation'
  | 'rain'
  | 'snowfall'
  | 'cloudCover'
  | 'freezingLevel'
  /** The lowest cloud layer: its base and top, metres above sea level. NaN when there is no such layer. */
  | 'cloudBase'
  | 'cloudTop';

export const WEATHER_UNITS: Record<WeatherVariable, string> = {
  temperature: '°C',
  windSpeed: 'm/s',
  windGust: 'm/s',
  windDirection: '°',
  precipitation: 'mm/h',
  rain: 'mm',
  snowfall: 'cm/h',
  cloudCover: '%',
  freezingLevel: 'm',
  cloudBase: 'm',
  cloudTop: 'm',
};

export type WeatherModel = {
  id: string; // stable id we use everywhere, e.g. 'met-nordic'
  name: string;
  provider: string;
  resolutionKm: number;
};

/**
 * A regular lat/lon grid. Cell (i, j) is at
 * lat = bbox.south + j * dLat, lon = bbox.west + i * dLon.
 * values[variable][t][j * nx + i]; NaN where missing.
 */
/** Wind by height at one place and hour: from near the ground up through the pressure levels. */
export type WindProfile = Provenance & {
  model: string;
  time: string;
  /** The model's ground height here (m). */
  ground: number;
  /** Rising heights (m above sea level), with speed (m/s) and where the wind comes from (° from north). */
  levels: { z: number; speed: number; fromDeg: number; label: string }[];
};

export type WeatherGrid = Provenance & {
  model: WeatherModel;
  bbox: BBox;
  nx: number;
  ny: number;
  /** ISO UTC. Steps may widen (hourly, then 3-hourly). Amounts (precipitation, rain, snowfall) are totals since the previous time. */
  times: string[];
  values: Partial<Record<WeatherVariable, number[][]>>;
  /** Wind aloft on pressure levels, at the same times and cells. Missing in older bundles. */
  aloft?: WindAloft;
};

/** The pressure levels of wind aloft (hPa): about 0.8, 1.5, 3, 4.2 and 5.5 km. */
export const ALOFT_LEVELS = [925, 850, 700, 600, 500] as const;
/** Wind aloft in the weather tiles: east (U) and north (V) parts in m/s, and the level's height (Z, m), per level. */
export type AloftVariable = `aloft${'U' | 'V' | 'Z'}${(typeof ALOFT_LEVELS)[number]}`;
export const aloftVar = (part: 'U' | 'V' | 'Z', level: number) => `aloft${part}${level}` as AloftVariable;
export const ALOFT_VARIABLES: AloftVariable[] = ALOFT_LEVELS.flatMap((l) =>
  (['U', 'V', 'Z'] as const).map((p) => aloftVar(p, l)),
);

/**
 * Wind on pressure levels over a grid: a wind profile in every cell. Heights are one per level and time (the mean
 * over the grid: within an area they differ by tens of metres), wind per level, time and cell.
 */
export type WindAloft = {
  /** Pressure levels (hPa), from the lowest altitude up. */
  levels: number[];
  /** Height of each level (m above sea level), [level][time]: the mean over the grid. */
  height: number[][];
  /** Height of each level per cell, [level][time][cell], where known (the national tiles: over Norway a level's height
   *  varies by a few hundred metres between a low and a high). */
  heightCell?: ArrayLike<number>[][];
  /** [level][time][cell]: speed (m/s) and where the wind comes from (° from north). */
  speed: number[][][];
  fromDeg: number[][][];
};

// ---------- Daily conditions: recent history plus the next days ----------
// Snowpack and weather history matter as much as the forecast for avalanche judgement:
// where wind loaded snow, rain on snow, warming. Daily values on the same kind of grid as WeatherGrid.

export type DailyVariable =
  | 'snowfallSum' // cm of new snow (model)
  | 'rainSum' // mm
  | 'windSpeedMax' // m/s
  | 'windGustMax' // m/s
  | 'windDirectionDominant' // degrees, where the wind comes from
  | 'temperatureMax' // °C
  | 'temperatureMin' // °C
  | 'snowDepth' // cm (snow model)
  | 'newSnowDepth' // cm in the last 24 h (snow model)
  | 'snowWetness' // % liquid water in the snowpack
  | 'driftIndex' // cm, extra snow depth a drift model expects in lee slopes
  | 'uvIndexMax'; // the day's highest UV index (WHO's scale, 0 to 11+), at the model's ground

export type DailyProduct = { id: string; name: string; provider: string; resolutionKm: number };

/** values[variable][d][j * nx + i]. days[d] is a date (YYYY-MM-DD); days from forecastFrom on are forecasts. */
export type DailyGrid = Provenance & {
  product: DailyProduct;
  bbox: BBox;
  nx: number;
  ny: number;
  days: string[];
  forecastFrom?: string;
  values: Partial<Record<DailyVariable, number[][]>>;
};

// ---------- Bundle shipped to the app ----------

export type AreaBundle = {
  version: 1;
  generatedAt: string;
  area: Area;
  regions: ForecastRegion[];
  forecasts: AvalancheForecast[];
  observations: Observation[];
  weather: WeatherGrid[];
  /** Missing in bundles written before daily conditions existed. */
  daily?: DailyGrid[];
  errors: { source: string; message: string }[];
};

// ---------- Bundle as parts: the device picks which to download and keep ----------

export type BundlePartKind = 'core' | 'weather' | 'daily';

export type BundlePart = {
  /** 'core', 'weather:<modelId>', 'daily:<productId>'. */
  id: string;
  kind: BundlePartKind;
  label: string;
  /** What the part covers, e.g. '7 days, hourly to 72 h' or '14 days back, 2 ahead'. */
  detail: string;
  file: string;
  /** Download size (gzipped). */
  bytes: number;
};

/** data/<area>/index.json. Core is always needed; everything else is optional. */
export type BundleIndex = {
  version: 2;
  generatedAt: string;
  area: Area;
  errors: AreaBundle['errors'];
  parts: BundlePart[];
};

export type CorePart = Pick<AreaBundle, 'regions' | 'forecasts' | 'observations'>;
