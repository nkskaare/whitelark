// Ports: what the app needs from the outside world. Adapters implement these.
import type {
  AloftVariable,
  AvalancheForecast,
  BBox,
  DailyGrid,
  DailyProduct,
  DailyVariable,
  ForecastRegion,
  Observation,
  Provenance,
  WeatherGrid,
  WeatherModel,
  WeatherVariable,
} from './domain';
import type { Station, StationHours } from './stations';

export interface AvalancheForecastSource {
  readonly id: string;
  /**
   * The parts its regions fall into, each with a core file of its own (docs/PLAN-footprints.md, decision B): an EAWS
   * source's members (AT-07, IT-32-BZ). None: the source is one part, by its id.
   */
  readonly parts?: readonly string[];
  /** The part a region is in. */
  partOf?(regionId: string): string;
  /** Forecast regions that intersect the bbox. */
  regions(bbox: BBox): Promise<ForecastRegion[]>;
  forecasts(regionIds: string[], from: Date, to: Date): Promise<AvalancheForecast[]>;
}

export interface ObservationSource {
  readonly id: string;
  search(bbox: BBox, since: Date): Promise<Observation[]>;
}

export type GridRequest = {
  bbox: BBox;
  /** Grid spacing in degrees. */
  dLat: number;
  dLon: number;
  hours: number;
  /** Keep hourly steps for this many hours, then every 3 hours (amounts summed). Default: all hourly. */
  hourlyFor?: number;
  variables: WeatherVariable[];
  /** Also the wind aloft on these pressure levels (hPa). */
  aloft?: number[];
};

export interface WeatherModelSource {
  readonly id: string;
  models(): WeatherModel[];
  grid(modelId: string, req: GridRequest): Promise<WeatherGrid>;
}

export type PointsRequest = Omit<GridRequest, 'bbox' | 'dLat' | 'dLon'>;

/** A forecast at a list of points: values[variable][time][point]; with `aloft` asked for, also the AloftVariables. */
export type PointSeries = Provenance & {
  model: WeatherModel;
  times: string[];
  values: Partial<Record<WeatherVariable | AloftVariable, number[][]>>;
};

/** The latest run of a model the source has: when it started, when it became available, how often a new one comes. */
export type ModelRun = { modelId: string; run: string; availableAt: string; everySec: number };

/** A weather source the conditions service can tile: any points, the cost of a request, and the latest run. */
export interface TileableWeatherSource extends WeatherModelSource {
  points(modelId: string, points: { lat: number; lon: number }[], req: PointsRequest): Promise<PointSeries>;
  /** What fetching these variables at n points costs against the source's limits, in its own unit (calls). */
  cost(points: number, variables: WeatherVariable[], aloft?: number[]): number;
  lastRun(modelId: string): Promise<ModelRun | undefined>;
}

/** Daily values at any points: values[variable][day][point], NaN where the source has none. */
export type DailyPointsRequest = { points: { lat: number; lon: number }[]; pastDays: number; forecastDays: number };
export type DailyPointSeries = {
  days: string[];
  forecastFrom?: string;
  values: Partial<Record<DailyVariable, number[][]>>;
};

/** A daily source the conditions service can tile. */
export interface TileableDailySource {
  readonly id: string;
  readonly product: DailyProduct;
  dailyPoints(req: DailyPointsRequest): Promise<DailyPointSeries>;
}

export type DailyRequest = {
  bbox: BBox;
  dLat: number;
  dLon: number;
  /** Days before today, and days after today, to include. */
  pastDays: number;
  forecastDays: number;
};

/** One radar picture: when, and where its map tiles are. */
export type RadarFrame = { time: number; tiles: string; maxZoom: number; attribution: string };

/** Recent precipitation radar, as map tiles per time. Online only: radar is "what is happening now". */
export interface RadarSource {
  readonly id: string;
  frames(): Promise<RadarFrame[]>;
}

/** Daily history (and a few forecast days) of weather or snowpack, on a grid. */
export interface DailyConditionsSource {
  readonly id: string;
  readonly product: DailyProduct;
  daily(req: DailyRequest): Promise<DailyGrid>;
}

/** A network of weather stations: the stations in a box, and their hourly values over a span (at most a day or so). */
export interface StationSource {
  readonly id: string;
  stations(bbox: BBox): Promise<Station[]>;
  hours(stationIds: string[], from: Date, to: Date): Promise<StationHours>;
}
