// Adapter: Open-Meteo → WeatherModelSource. One adapter, many models.
import type {
  DailyConditionsSource,
  DailyGrid,
  DailyPointSeries,
  DailyPointsRequest,
  DailyRequest,
  DailyVariable,
  GridRequest,
  ModelRun,
  PointSeries,
  PointsRequest,
  TileableDailySource,
  TileableWeatherSource,
  WeatherGrid,
  WeatherModel,
  WeatherVariable,
  WindProfile,
} from '@whitelark/core';
import { aloftVar, bilinear, cloudLayer, freezingLevel, type Level } from '@whitelark/core';
import { getJson } from '../common/http';
import { addDays, gridPoints, isoDay } from '../common/grid';

/**
 * apiId: the model asked for. runId: the model whose runs mark a new forecast (the first part of a seamless blend).
 * levels: where the pressure levels (freezing level, cloud) come from, when not from the model's own points.
 * MET Nordic has none: Open-Meteo fills them from ECMWF's 0.25° grid (checked: the same numbers), so they are fetched
 * once per ECMWF grid point and spread to the 1 km points, not asked again at every point. ICON-CH has none at all
 * (its freezing level is its own).
 */
type Levels = { apiId: string; stepDeg: number } | 'none';
const MODELS: (WeatherModel & { apiId: string; runId: string; levels?: Levels })[] = [
  {
    id: 'met-nordic',
    name: 'MET Nordic (MEPS)',
    provider: 'MET Norway via Open-Meteo',
    resolutionKm: 1,
    apiId: 'metno_seamless',
    runId: 'metno_nordic_pp',
    levels: { apiId: 'ecmwf_ifs025', stepDeg: 0.25 },
  },
  {
    id: 'icon-ch',
    name: 'ICON-CH (MeteoSwiss)',
    provider: 'MeteoSwiss via Open-Meteo',
    resolutionKm: 1,
    apiId: 'meteoswiss_icon_seamless',
    runId: 'meteoswiss_icon_ch1',
    levels: 'none',
  },
  {
    id: 'ecmwf',
    name: 'ECMWF IFS',
    provider: 'ECMWF via Open-Meteo',
    resolutionKm: 25,
    apiId: 'ecmwf_ifs025',
    runId: 'ecmwf_ifs025',
  },
  {
    id: 'icon',
    name: 'DWD ICON',
    provider: 'DWD via Open-Meteo',
    resolutionKm: 7,
    apiId: 'icon_seamless',
    runId: 'dwd_icon_global_native',
  },
  {
    id: 'gfs',
    name: 'NOAA GFS',
    provider: 'NOAA via Open-Meteo',
    resolutionKm: 25,
    apiId: 'gfs_seamless',
    runId: 'ncep_gfs025',
  },
];

const VARS: Record<WeatherVariable, string> = {
  temperature: 'temperature_2m',
  windSpeed: 'wind_speed_10m',
  windGust: 'wind_gusts_10m',
  windDirection: 'wind_direction_10m',
  precipitation: 'precipitation',
  rain: 'rain',
  snowfall: 'snowfall',
  cloudCover: 'cloud_cover',
  freezingLevel: 'freezing_level_height',
  // Derived here (deriveMissing), not asked from the API:
  cloudBase: 'cloud_base',
  cloudTop: 'cloud_top',
};
const DERIVED = new Set<WeatherVariable>(['cloudBase', 'cloudTop']);

const AMOUNTS = new Set<WeatherVariable>(['precipitation', 'rain', 'snowfall']);
const round = (x: number | null | undefined) => (x == null ? NaN : Math.round(x * 10) / 10);

type OmPoint = { elevation?: number; hourly: Record<string, (number | null)[]> & { time: string[] } };

/**
 * Freezing level and cloud: Open-Meteo gives `freezing_level_height` for ICON, GFS and ICON-CH only; for the other
 * models we work it out from the pressure levels, and cloud base and top for all (the rules: core `atmosphere.ts`).
 * The levels and their heights, per place and hour:
 */
const PROFILE_LEVELS = [1000, 925, 850, 700, 600, 500];
const PROFILE_VARS = [
  'temperature_2m',
  ...PROFILE_LEVELS.flatMap((l) => [`temperature_${l}hPa`, `geopotential_height_${l}hPa`]),
];
const CLOUD_VARS = [...PROFILE_LEVELS.flatMap((l) => [`cloud_cover_${l}hPa`, `geopotential_height_${l}hPa`])];

/** One place's levels at hour i: [height, value] pairs of a variable per level (temperature or cloud cover). */
function levelsOf(r: OmPoint, i: number, variable: 'temperature' | 'cloud_cover'): Level[] {
  return PROFILE_LEVELS.map((l) => [
    r.hourly[`geopotential_height_${l}hPa`]?.[i] ?? NaN,
    r.hourly[`${variable}_${l}hPa`]?.[i] ?? NaN,
  ]);
}

/** The freezing level (core `freezingLevel`) at one place and hour; null without a 2 m temperature. */
export function freezingLevelFromProfile(r: OmPoint, i: number): number | null {
  const t2 = r.hourly.temperature_2m?.[i];
  return t2 == null ? null : freezingLevel(r.elevation ?? 0, t2, levelsOf(r, i, 'temperature'));
}

/** The lowest cloud layer (core `cloudLayer`) at one place and hour: base and top, or nulls. */
export function cloudLayerFromProfile(r: OmPoint, i: number): [number | null, number | null] {
  return cloudLayer(levelsOf(r, i, 'cloud_cover')) ?? [null, null];
}

/** Fill gaps in variables a model doesn't provide, from ones it does. */
function deriveMissing(results: OmPoint[], wants: { fl: boolean; cloud: boolean }) {
  for (const r of results) {
    if (wants.fl) {
      const fl = (r.hourly.freezing_level_height ??= r.hourly.time.map(() => null));
      for (let i = 0; i < fl.length; i++) if (fl[i] == null) fl[i] = freezingLevelFromProfile(r, i);
    }
    if (wants.cloud) {
      const layers = r.hourly.time.map((_, i) => cloudLayerFromProfile(r, i));
      r.hourly.cloud_base = layers.map((l) => l[0]);
      r.hourly.cloud_top = layers.map((l) => l[1]);
    }
  }
}

const CHUNK = 100; // locations per request

/** The API variables a request needs, derived ones replaced by what they're derived from (`levels`: with the levels). */
function apiVariables(variables: WeatherVariable[], aloft: number[] = [], levels = true) {
  const wantsFl = variables.includes('freezingLevel');
  const wantsCloud = variables.includes('cloudBase') || variables.includes('cloudTop');
  const aloftVars = aloft.flatMap((l) => [
    `wind_speed_${l}hPa`,
    `wind_direction_${l}hPa`,
    `geopotential_height_${l}hPa`,
  ]);
  const hourly = [
    ...new Set([
      ...variables.filter((v) => !DERIVED.has(v)).map((v) => VARS[v]),
      ...(wantsFl ? (levels ? PROFILE_VARS : ['temperature_2m']) : []),
      ...(wantsCloud && levels ? CLOUD_VARS : []),
      ...aloftVars,
      // Open-Meteo's `rain` is large-scale rain only; convective rain is `showers`. Ours is both.
      ...(variables.includes('rain') ? ['showers'] : []),
    ]),
  ];
  return { hourly, wantsFl, wantsCloud };
}

export class OpenMeteoAdapter implements TileableWeatherSource {
  readonly id = 'open-meteo';
  /**
   * base: the forecast endpoint; a self-hosted Open-Meteo answers the same paths. runs: where the models' metadata
   * lives (Open-Meteo's open data on AWS, where both the public API and a self-hosted one read from; no API calls).
   */
  constructor(
    private base = 'https://api.open-meteo.com/v1/forecast',
    private runs = 'https://openmeteo.s3.amazonaws.com/data/',
  ) {}

  models(): WeatherModel[] {
    return MODELS.map(({ apiId: _, runId: __, ...m }) => m);
  }

  private model(modelId: string) {
    const model = MODELS.find((m) => m.id === modelId);
    if (!model) throw new Error(`Unknown model ${modelId}`);
    return model;
  }

  /** Open-Meteo counts a location as one call per 10 variables (and per 2 weeks of data; we ask 1 week). */
  cost(points: number, variables: WeatherVariable[], aloft: number[] = []): number {
    return points * Math.max(1, Math.ceil(apiVariables(variables, aloft).hourly.length / 10));
  }

  /** From the model's metadata file (<runs>/<model>/static/meta.json). */
  async lastRun(modelId: string): Promise<ModelRun | undefined> {
    const model = this.model(modelId);
    const url = `${this.runs}${model.runId}/static/meta.json`;
    const m = await getJson<{
      last_run_initialisation_time?: number;
      last_run_availability_time?: number;
      update_interval_seconds?: number;
    }>(url);
    if (!m.last_run_initialisation_time) return undefined;
    const iso = (s: number) => new Date(s * 1000).toISOString();
    return {
      modelId,
      run: iso(m.last_run_initialisation_time),
      availableAt: iso(m.last_run_availability_time ?? m.last_run_initialisation_time),
      everySec: m.update_interval_seconds ?? 3600,
    };
  }

  private async fetchPoints(apiId: string, points: { lat: number; lon: number }[], hourly: string[], hours: number) {
    const results: OmPoint[] = [];
    for (let k = 0; k < points.length; k += CHUNK) {
      const chunk = points.slice(k, k + CHUNK);
      const url =
        `${this.base}?latitude=${chunk.map((p) => +p.lat.toFixed(4)).join(',')}` +
        `&longitude=${chunk.map((p) => +p.lon.toFixed(4)).join(',')}` +
        `&hourly=${hourly.join(',')}&models=${apiId}&forecast_hours=${hours}` +
        `&wind_speed_unit=ms&timezone=UTC`;
      const res = await getJson<OmPoint | OmPoint[]>(url);
      results.push(...(Array.isArray(res) ? res : [res]));
    }
    return results;
  }

  /** Hourly for the first `hourlyFor` hours, then every 3rd hour (on 00, 03, 06 … UTC), amounts summed. */
  private assemble(results: OmPoint[], req: PointsRequest) {
    const allTimes = results[0].hourly.time.map((t) => `${t}:00Z`);
    // Smaller files, and the models themselves get coarser further out.
    const keep = allTimes.flatMap((t, i) =>
      i < (req.hourlyFor ?? Infinity) || new Date(t).getUTCHours() % 3 === 0 ? [i] : [],
    );
    const times = keep.map((i) => allTimes[i]);
    const values: WeatherGrid['values'] = {};
    for (const v of req.variables) {
      const key = VARS[v];
      const amount = AMOUNTS.has(v);
      values[v] = keep.map((i, n) =>
        results.map((r) => {
          const series = r.hourly[key];
          if (!amount) return round(series?.[i]);
          const extra = v === 'rain' ? r.hourly.showers : undefined;
          // Amounts: total since the previous kept time.
          let sum = 0,
            seen = false;
          for (let h = n === 0 ? i : keep[n - 1] + 1; h <= i; h++) {
            const x = series?.[h],
              y = extra?.[h];
            if (x != null) (sum += x), (seen = true);
            if (y != null) (sum += y), (seen = true);
          }
          return seen ? Math.round(sum * 10) / 10 : NaN;
        }),
      );
      // A variable the model doesn't give at all (UV in ECMWF and ICON) is left out, so the app can say so.
      if (!DERIVED.has(v) && !results.some((r) => r.hourly[key]?.some((x) => x != null))) delete values[v];
    }
    return { keep, times, values };
  }

  /** Columns of the levels at grid points, each fetched once (and shared by calls in flight), the last few thousand kept. */
  private columns = new Map<string, Promise<OmPoint>>();

  /**
   * The levels at each point, spread from the four grid points around it (bilinear in latitude and longitude), written
   * into the point's answer as if the model gave them, so the freezing level and cloud are worked out per point with
   * its own ground height and 2 m temperature.
   */
  private async levelsFromGrid(
    results: OmPoint[],
    points: { lat: number; lon: number }[],
    src: { apiId: string; stepDeg: number },
    hours: number,
  ) {
    const step = src.stepDeg,
      start = results[0]?.hourly.time[0];
    if (!start) return;
    const key = (i: number, j: number) => `${src.apiId}|${start}|${hours}|${i}|${j}`;
    const cells = points.map((p) => {
      const i = Math.floor(p.lat / step),
        j = Math.floor(p.lon / step);
      return { i, j, y: p.lat / step - i, x: p.lon / step - j };
    });
    const missing = new Map<string, [number, number]>();
    for (const c of cells)
      for (const [di, dj] of [
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
      ]) {
        const k = key(c.i + di, c.j + dj);
        if (!this.columns.has(k)) missing.set(k, [c.i + di, c.j + dj]);
      }
    // Fetch the missing grid points, 100 to a call; each one's promise is shared at once.
    const todo = [...missing.entries()];
    const vars = [...new Set([...PROFILE_VARS, ...CLOUD_VARS])].filter((v) => v !== 'temperature_2m');
    for (let k = 0; k < todo.length; k += CHUNK) {
      const chunk = todo.slice(k, k + CHUNK);
      const call = this.fetchPoints(
        src.apiId,
        chunk.map(([, [i, j]]) => ({ lat: i * step, lon: j * step })),
        vars,
        hours,
      );
      chunk.forEach(([name], n) =>
        this.columns.set(
          name,
          call.then((rs) => rs[n]),
        ),
      );
      call.catch(() => chunk.forEach(([name]) => this.columns.delete(name))); // a failed call is tried again next time
    }
    while (this.columns.size > 3000) this.columns.delete(this.columns.keys().next().value!);
    const at = await Promise.all(
      cells.map((c) =>
        Promise.all(
          [
            [0, 0],
            [0, 1],
            [1, 0],
            [1, 1],
          ].map(([di, dj]) => this.columns.get(key(c.i + di, c.j + dj))!),
        ),
      ),
    );
    results.forEach((r, p) => {
      const [c00, c01, c10, c11] = at[p],
        { x, y } = cells[p];
      // The grid points' hours, matched by time (both answers start at the same hour; matched anyway).
      const index = new Map(c00.hourly.time.map((t, h) => [t, h]));
      for (const v of vars) {
        const get = (c: OmPoint, h: number | undefined) => (h === undefined ? NaN : (c.hourly[v]?.[h] ?? NaN));
        r.hourly[v] = r.hourly.time.map((t) => {
          const h = index.get(t);
          const z = bilinear(get(c00, h), get(c01, h), get(c10, h), get(c11, h), x, y);
          return Number.isFinite(z) ? z : null;
        });
      }
    });
  }

  async points(modelId: string, points: { lat: number; lon: number }[], req: PointsRequest): Promise<PointSeries> {
    const model = this.model(modelId);
    const aloft = req.aloft ?? [];
    const own = model.levels === undefined;
    const { hourly, wantsFl, wantsCloud } = apiVariables(req.variables, aloft, own);
    const results = await this.fetchPoints(model.apiId, points, hourly, req.hours);
    if (typeof model.levels === 'object' && (wantsFl || wantsCloud))
      await this.levelsFromGrid(results, points, model.levels, req.hours);
    if (wantsFl || wantsCloud) deriveMissing(results, { fl: wantsFl, cloud: wantsCloud });
    const { keep, times, values } = this.assemble(results, req);
    // Wind aloft per level: east and north parts (m/s) and the level's height (m), at each point (instant values).
    const out: PointSeries['values'] = values;
    for (const l of aloft) {
      if (!results[0].hourly[`wind_speed_${l}hPa`]) continue;
      const at = (k: string, i: number, r: OmPoint) => r.hourly[k]?.[i] ?? NaN;
      const part = (f: (s: number, d: number) => number) =>
        keep.map((i) =>
          results.map(
            (r) =>
              Math.round(f(at(`wind_speed_${l}hPa`, i, r), (at(`wind_direction_${l}hPa`, i, r) * Math.PI) / 180) * 10) /
              10,
          ),
        );
      out[aloftVar('U', l)] = part((s, d) => -s * Math.sin(d));
      out[aloftVar('V', l)] = part((s, d) => -s * Math.cos(d));
      out[aloftVar('Z', l)] = keep.map((i) => results.map((r) => Math.round(at(`geopotential_height_${l}hPa`, i, r))));
    }
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      model: this.models().find((m) => m.id === modelId)!,
      times,
      values: out,
    };
  }

  async grid(modelId: string, req: GridRequest): Promise<WeatherGrid> {
    const model = this.model(modelId);
    const { bbox, dLat, dLon } = req;
    const { nx, ny, points, bbox: extent } = gridPoints(bbox, dLat, dLon);
    const aloft = req.aloft ?? [];
    const { hourly, wantsFl, wantsCloud } = apiVariables(req.variables, aloft);
    const results = await this.fetchPoints(model.apiId, points, hourly, req.hours);
    if (wantsFl || wantsCloud) deriveMissing(results, { fl: wantsFl, cloud: wantsCloud });
    const { keep, times, values } = this.assemble(results, req);

    // Wind aloft: per level, time and cell; one height per level and time (the grid's mean).
    const series = (k: string) => keep.map((i) => results.map((r) => round(r.hourly[k]?.[i])));
    const levels = aloft.filter((l) => results[0].hourly[`wind_speed_${l}hPa`]);
    const windAloft = levels.length
      ? {
          levels,
          height: levels.map((l) =>
            keep.map((i) => {
              const zs = results
                .map((r) => r.hourly[`geopotential_height_${l}hPa`]?.[i])
                .filter((z): z is number => z != null);
              return zs.length ? Math.round(zs.reduce((a, b) => a + b, 0) / zs.length) : NaN;
            }),
          ),
          speed: levels.map((l) => series(`wind_speed_${l}hPa`)),
          fromDeg: levels.map((l) =>
            keep.map((i) => results.map((r) => Math.round(r.hourly[`wind_direction_${l}hPa`]?.[i] ?? NaN))),
          ),
        }
      : undefined;
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      model: this.models().find((m) => m.id === modelId)!,
      bbox: extent,
      nx,
      ny,
      times,
      values,
      aloft: windAloft,
    };
  }
}

const WIND_HEIGHTS = [10, 80, 120, 180];
const WIND_LEVELS = [1000, 925, 850, 700, 600, 500];

/**
 * Wind by height at one place and hour: 10–180 m above the model's ground, then pressure levels at their
 * geopotential heights (levels under the ground are left out). Heights the model lacks are skipped.
 */
export async function windProfile(
  lat: number,
  lon: number,
  time: number,
  modelId: string,
  base = 'https://api.open-meteo.com/v1/forecast',
): Promise<WindProfile> {
  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[0];
  const hour = new Date(Math.floor(time / 3600e3) * 3600e3).toISOString().slice(0, 13) + ':00';
  const hourly = [
    ...WIND_HEIGHTS.flatMap((h) => [`wind_speed_${h}m`, `wind_direction_${h}m`]),
    ...WIND_LEVELS.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`]),
  ].join(',');
  const r = await getJson<OmPoint>(
    `${base}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=${hourly}` +
      `&models=${model.apiId}&wind_speed_unit=ms&timezone=UTC&start_hour=${hour}&end_hour=${hour}`,
  );
  const ground = r.elevation ?? 0,
    at = (k: string) => r.hourly[k]?.[0];
  const levels: WindProfile['levels'] = [];
  for (const h of WIND_HEIGHTS) {
    const s = at(`wind_speed_${h}m`),
      d = at(`wind_direction_${h}m`);
    if (s != null && d != null) levels.push({ z: ground + h, speed: s, fromDeg: d, label: `${h} m` });
  }
  for (const l of WIND_LEVELS) {
    const s = at(`wind_speed_${l}hPa`),
      d = at(`wind_direction_${l}hPa`),
      z = at(`geopotential_height_${l}hPa`);
    if (s != null && d != null && z != null && z > ground + 200)
      levels.push({ z, speed: s, fromDeg: d, label: `${l} hPa` });
  }
  levels.sort((a, b) => a.z - b.z);
  return {
    source: 'open-meteo',
    fetchedAt: new Date().toISOString(),
    model: model.id,
    time: `${hour}:00Z`,
    ground,
    levels,
  };
}

/** A daily product from one model of Open-Meteo: which variables, under which names there. */
export type OpenMeteoDailyProduct = {
  product: { id: string; name: string; provider: string; resolutionKm: number };
  model: string;
  vars: Partial<Record<DailyVariable, string>>;
};

/** MET Nordic's daily weather: the history of new snow, rain, wind and temperature. */
export const MET_NORDIC_DAILY: OpenMeteoDailyProduct = {
  product: {
    id: 'met-nordic-daily',
    name: 'MET Nordic, daily',
    provider: 'MET Norway via Open-Meteo',
    resolutionKm: 1,
  },
  model: 'metno_seamless',
  vars: {
    snowfallSum: 'snowfall_sum',
    rainSum: 'rain_sum',
    windSpeedMax: 'wind_speed_10m_max',
    windGustMax: 'wind_gusts_10m_max',
    windDirectionDominant: 'wind_direction_10m_dominant',
    temperatureMax: 'temperature_2m_max',
    temperatureMin: 'temperature_2m_min',
  },
};

/** The day's highest UV index, from GFS (about 25 km; of the models we use, the only one with UV everywhere). */
export const UV_DAILY: OpenMeteoDailyProduct = {
  // Named after the model: the legend already says it is the day's highest UV index.
  product: { id: 'uv-daily', name: 'NOAA GFS', provider: 'NOAA GFS via Open-Meteo', resolutionKm: 25 },
  model: 'gfs_seamless',
  vars: { uvIndexMax: 'uv_index_max' },
};

type OmDaily = { daily: Record<string, (number | null)[]> & { time: string[] } };

/** Recent days (past model runs stitched together) plus the next days, from one model. */
export class OpenMeteoDailyAdapter implements DailyConditionsSource, TileableDailySource {
  readonly id = 'open-meteo-daily';
  readonly product: OpenMeteoDailyProduct['product'];
  constructor(
    private base = 'https://api.open-meteo.com/v1/forecast',
    private spec: OpenMeteoDailyProduct = MET_NORDIC_DAILY,
  ) {
    this.product = spec.product;
  }

  /** Days in Oslo time: past days, today, and the days ahead. */
  async dailyPoints(req: DailyPointsRequest): Promise<DailyPointSeries> {
    const vars = Object.entries(this.spec.vars) as [DailyVariable, string][];
    // rain_sum leaves out convective rain: showers_sum is added to it.
    const extra = this.spec.vars.rainSum ? ',showers_sum' : '';
    const results: OmDaily[] = [];
    for (let k = 0; k < req.points.length; k += CHUNK) {
      const chunk = req.points.slice(k, k + CHUNK);
      const url =
        `${this.base}?latitude=${chunk.map((p) => p.lat.toFixed(4)).join(',')}` +
        `&longitude=${chunk.map((p) => p.lon.toFixed(4)).join(',')}` +
        `&daily=${vars.map(([, v]) => v).join(',')}${extra}&models=${this.spec.model}` +
        `&past_days=${req.pastDays}&forecast_days=${req.forecastDays + 1}` +
        `&wind_speed_unit=ms&timezone=Europe%2FOslo`;
      const res = await getJson<OmDaily | OmDaily[]>(url);
      results.push(...(Array.isArray(res) ? res : [res]));
    }
    const days = results[0]?.daily.time ?? [];
    const values: DailyPointSeries['values'] = {};
    for (const [v, key] of vars)
      values[v] = days.map((_, d) =>
        results.map((r) => {
          const x = r.daily[key]?.[d];
          // rain_sum leaves out convective rain (showers_sum).
          const y = v === 'rainSum' ? r.daily.showers_sum?.[d] : undefined;
          return x == null && y == null ? NaN : Math.round(((x ?? 0) + (y ?? 0)) * 10) / 10;
        }),
      );
    return { days, forecastFrom: isoDay(addDays(new Date(), 1)), values };
  }

  async daily(req: DailyRequest): Promise<DailyGrid> {
    const { nx, ny, points, bbox } = gridPoints(req.bbox, req.dLat, req.dLon);
    const { days, forecastFrom, values } = await this.dailyPoints({
      points,
      pastDays: req.pastDays,
      forecastDays: req.forecastDays,
    });
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      product: this.product,
      bbox,
      nx,
      ny,
      days,
      forecastFrom,
      values,
    };
  }
}
