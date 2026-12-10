// Adapter: Open-Meteo → WeatherModelSource. One adapter, many models.
import type {
  DailyConditionsSource, DailyGrid, DailyPointSeries, DailyPointsRequest, DailyRequest, DailyVariable, GridRequest, ModelRun, PointSeries, PointsRequest,
  TileableDailySource, TileableWeatherSource, WeatherGrid, WeatherModel, WeatherVariable, WindProfile,
} from '@snowy/core';
import { aloftVar } from '@snowy/core';
import { getJson } from '../common/http';
import { addDays, gridPoints, isoDay } from '../common/grid';

/** apiId: the model asked for. runId: the model whose runs mark a new forecast (the first part of a seamless blend). */
const MODELS: (WeatherModel & { apiId: string; runId: string })[] = [
  { id: 'met-nordic', name: 'MET Nordic (MEPS)', provider: 'MET Norway via Open-Meteo', resolutionKm: 2.5, apiId: 'metno_seamless', runId: 'metno_nordic_pp' },
  { id: 'icon-ch', name: 'ICON-CH (MeteoSwiss)', provider: 'MeteoSwiss via Open-Meteo', resolutionKm: 1, apiId: 'meteoswiss_icon_seamless', runId: 'meteoswiss_icon_ch1' },
  { id: 'ecmwf', name: 'ECMWF IFS', provider: 'ECMWF via Open-Meteo', resolutionKm: 25, apiId: 'ecmwf_ifs025', runId: 'ecmwf_ifs025' },
  { id: 'icon', name: 'DWD ICON', provider: 'DWD via Open-Meteo', resolutionKm: 7, apiId: 'icon_seamless', runId: 'dwd_icon_global_native' },
  { id: 'gfs', name: 'NOAA GFS', provider: 'NOAA via Open-Meteo', resolutionKm: 25, apiId: 'gfs_seamless', runId: 'ncep_gfs025' },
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
  uvIndex: 'uv_index',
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
 * Freezing level: Open-Meteo gives `freezing_level_height` for ICON and GFS only. For the other models we derive it
 * from the temperature profile: 2 m at the model's ground height, then pressure levels at their geopotential heights.
 * The freezing level is the highest height where it goes from above 0 °C (below) to 0 °C or colder (above). When the
 * whole column over the point is below 0 °C, it lies somewhere under the ground, and we say 0 m (sea level, as GFS
 * does): all terrain is "above". Not extrapolated down from the point's ground: that made the level follow the grid
 * point's own height (a point on a peak got a high level, one in a cold valley a low one), so between points it rose
 * and fell with the sampled terrain, and the rain-or-snow split came out inverted (rain on slopes, snow in valleys).
 * Core only ever sees a height in metres.
 */
const PROFILE_LEVELS = [1000, 925, 850, 700, 600, 500];
const PROFILE_VARS = ['temperature_2m', ...PROFILE_LEVELS.flatMap((l) => [`temperature_${l}hPa`, `geopotential_height_${l}hPa`])];
const CLOUD_VARS = [...PROFILE_LEVELS.flatMap((l) => [`cloud_cover_${l}hPa`, `geopotential_height_${l}hPa`])];
const LAPSE = 0.0065; // K per m

export function freezingLevelFromProfile(r: OmPoint, i: number): number | null {
  const ground = r.elevation ?? 0;
  const t2 = r.hourly.temperature_2m?.[i];
  if (t2 == null) return null;
  const col: [number, number][] = [[ground + 2, t2]];
  for (const l of PROFILE_LEVELS) {
    const t = r.hourly[`temperature_${l}hPa`]?.[i], z = r.hourly[`geopotential_height_${l}hPa`]?.[i];
    if (t != null && z != null && z > ground + 2) col.push([z, t]);
  }
  col.sort((a, b) => a[0] - b[0]);
  for (let k = col.length - 1; k > 0; k--) {
    const [z0, t0] = col[k - 1], [z1, t1] = col[k];
    if (t0 > 0 && t1 <= 0) return Math.round(z0 + ((z1 - z0) * t0) / (t0 - t1));
  }
  if (t2 <= 0) return 0; // whole column frozen: somewhere under the ground
  const [zt, tt] = col[col.length - 1];
  return Math.round(zt + tt / LAPSE); // whole column above 0 °C (not in Norway in winter)
}

/**
 * The lowest cloud layer, from cloud cover on pressure levels at their heights: base and top where the cover crosses
 * 50 % (linear between levels). Levels under the model's ground are kept: they stand for the air over lower ground
 * nearby (the valleys), where a sea of fog sits. Coarse: levels are 500–1500 m apart, so base and top are estimates.
 */
const CLOUDY = 50;
export function cloudLayerFromProfile(r: OmPoint, i: number): [number | null, number | null] {
  const col: [number, number][] = [];
  for (const l of PROFILE_LEVELS) {
    const c = r.hourly[`cloud_cover_${l}hPa`]?.[i], z = r.hourly[`geopotential_height_${l}hPa`]?.[i];
    if (c != null && z != null) col.push([z, c]);
  }
  col.sort((a, b) => a[0] - b[0]);
  const cross = (k: number) => { // height where cover crosses 50 % between level k-1 and k
    const [z0, c0] = col[k - 1], [z1, c1] = col[k];
    return Math.round(z0 + ((z1 - z0) * (CLOUDY - c0)) / (c1 - c0));
  };
  const first = col.findIndex(([, c]) => c >= CLOUDY);
  if (first < 0) return [null, null];
  const base = first === 0 ? Math.max(0, col[0][0]) : cross(first);
  let k = first + 1;
  while (k < col.length && col[k][1] >= CLOUDY) k++;
  const top = k === col.length ? col[col.length - 1][0] : cross(k);
  return [Math.max(0, base), Math.max(base, top)];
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

/** The API variables a request needs, derived ones replaced by what they're derived from. */
function apiVariables(variables: WeatherVariable[], aloft: number[] = []) {
  const wantsFl = variables.includes('freezingLevel');
  const wantsCloud = variables.includes('cloudBase') || variables.includes('cloudTop');
  const aloftVars = aloft.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`]);
  const hourly = [...new Set([
    ...variables.filter((v) => !DERIVED.has(v)).map((v) => VARS[v]),
    ...(wantsFl ? PROFILE_VARS : []), ...(wantsCloud ? CLOUD_VARS : []), ...aloftVars,
    // Open-Meteo's `rain` is large-scale rain only; convective rain is `showers`. Ours is both.
    ...(variables.includes('rain') ? ['showers'] : []),
  ])];
  return { hourly, wantsFl, wantsCloud };
}

export class OpenMeteoAdapter implements TileableWeatherSource {
  readonly id = 'open-meteo';
  /**
   * base: the forecast endpoint; a self-hosted Open-Meteo answers the same paths. runs: where the models' metadata
   * lives (Open-Meteo's open data on AWS, where both the public API and a self-hosted one read from; no API calls).
   */
  constructor(private base = 'https://api.open-meteo.com/v1/forecast', private runs = 'https://openmeteo.s3.amazonaws.com/data/') {}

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
    const m = await getJson<{ last_run_initialisation_time?: number; last_run_availability_time?: number; update_interval_seconds?: number }>(url);
    if (!m.last_run_initialisation_time) return undefined;
    const iso = (s: number) => new Date(s * 1000).toISOString();
    return {
      modelId, run: iso(m.last_run_initialisation_time),
      availableAt: iso(m.last_run_availability_time ?? m.last_run_initialisation_time), everySec: m.update_interval_seconds ?? 3600,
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
      i < (req.hourlyFor ?? Infinity) || new Date(t).getUTCHours() % 3 === 0 ? [i] : []);
    const times = keep.map((i) => allTimes[i]);
    const values: WeatherGrid['values'] = {};
    for (const v of req.variables) {
      const key = VARS[v];
      const amount = AMOUNTS.has(v);
      values[v] = keep.map((i, n) => results.map((r) => {
        const series = r.hourly[key];
        if (!amount) return round(series?.[i]);
        const extra = v === 'rain' ? r.hourly.showers : undefined;
        // Amounts: total since the previous kept time.
        let sum = 0, seen = false;
        for (let h = n === 0 ? i : keep[n - 1] + 1; h <= i; h++) {
          const x = series?.[h], y = extra?.[h];
          if (x != null) (sum += x), (seen = true);
          if (y != null) (sum += y), (seen = true);
        }
        return seen ? Math.round(sum * 10) / 10 : NaN;
      }));
      // A variable the model doesn't give at all (UV in ECMWF and ICON) is left out, so the app can say so.
      if (!DERIVED.has(v) && !results.some((r) => r.hourly[key]?.some((x) => x != null))) delete values[v];
    }
    return { keep, times, values };
  }

  async points(modelId: string, points: { lat: number; lon: number }[], req: PointsRequest): Promise<PointSeries> {
    const model = this.model(modelId);
    const aloft = req.aloft ?? [];
    const { hourly, wantsFl, wantsCloud } = apiVariables(req.variables, aloft);
    const results = await this.fetchPoints(model.apiId, points, hourly, req.hours);
    if (wantsFl || wantsCloud) deriveMissing(results, { fl: wantsFl, cloud: wantsCloud });
    const { keep, times, values } = this.assemble(results, req);
    // Wind aloft per level: east and north parts (m/s) and the level's height (m), at each point (instant values).
    const out: PointSeries['values'] = values;
    for (const l of aloft) {
      if (!results[0].hourly[`wind_speed_${l}hPa`]) continue;
      const at = (k: string, i: number, r: OmPoint) => r.hourly[k]?.[i] ?? NaN;
      const part = (f: (s: number, d: number) => number) => keep.map((i) => results.map((r) =>
        Math.round(f(at(`wind_speed_${l}hPa`, i, r), (at(`wind_direction_${l}hPa`, i, r) * Math.PI) / 180) * 10) / 10));
      out[aloftVar('U', l)] = part((s, d) => -s * Math.sin(d));
      out[aloftVar('V', l)] = part((s, d) => -s * Math.cos(d));
      out[aloftVar('Z', l)] = keep.map((i) => results.map((r) => Math.round(at(`geopotential_height_${l}hPa`, i, r))));
    }
    return { source: this.id, fetchedAt: new Date().toISOString(), model: this.models().find((m) => m.id === modelId)!, times, values: out };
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
    const windAloft = levels.length ? {
      levels,
      height: levels.map((l) => keep.map((i) => {
        const zs = results.map((r) => r.hourly[`geopotential_height_${l}hPa`]?.[i]).filter((z): z is number => z != null);
        return zs.length ? Math.round(zs.reduce((a, b) => a + b, 0) / zs.length) : NaN;
      })),
      speed: levels.map((l) => series(`wind_speed_${l}hPa`)),
      fromDeg: levels.map((l) => keep.map((i) => results.map((r) => Math.round(r.hourly[`wind_direction_${l}hPa`]?.[i] ?? NaN)))),
    } : undefined;
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      model: this.models().find((m) => m.id === modelId)!,
      bbox: extent,
      nx, ny, times, values, aloft: windAloft,
    };
  }
}

const WIND_HEIGHTS = [10, 80, 120, 180];
const WIND_LEVELS = [1000, 925, 850, 700, 600, 500];

/**
 * Wind by height at one place and hour: 10–180 m above the model's ground, then pressure levels at their
 * geopotential heights (levels under the ground are left out). Heights the model lacks are skipped.
 */
export async function windProfile(lat: number, lon: number, time: number, modelId: string, base = 'https://api.open-meteo.com/v1/forecast'): Promise<WindProfile> {
  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[0];
  const hour = new Date(Math.floor(time / 3600e3) * 3600e3).toISOString().slice(0, 13) + ':00';
  const hourly = [
    ...WIND_HEIGHTS.flatMap((h) => [`wind_speed_${h}m`, `wind_direction_${h}m`]),
    ...WIND_LEVELS.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`]),
  ].join(',');
  const r = await getJson<OmPoint>(`${base}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=${hourly}` +
    `&models=${model.apiId}&wind_speed_unit=ms&timezone=UTC&start_hour=${hour}&end_hour=${hour}`);
  const ground = r.elevation ?? 0, at = (k: string) => r.hourly[k]?.[0];
  const levels: WindProfile['levels'] = [];
  for (const h of WIND_HEIGHTS) {
    const s = at(`wind_speed_${h}m`), d = at(`wind_direction_${h}m`);
    if (s != null && d != null) levels.push({ z: ground + h, speed: s, fromDeg: d, label: `${h} m` });
  }
  for (const l of WIND_LEVELS) {
    const s = at(`wind_speed_${l}hPa`), d = at(`wind_direction_${l}hPa`), z = at(`geopotential_height_${l}hPa`);
    if (s != null && d != null && z != null && z > ground + 200) levels.push({ z, speed: s, fromDeg: d, label: `${l} hPa` });
  }
  levels.sort((a, b) => a.z - b.z);
  return { source: 'open-meteo', fetchedAt: new Date().toISOString(), model: model.id, time: `${hour}:00Z`, ground, levels };
}

const DAILY_VARS: Partial<Record<DailyVariable, string>> = {
  snowfallSum: 'snowfall_sum',
  rainSum: 'rain_sum',
  windSpeedMax: 'wind_speed_10m_max',
  windGustMax: 'wind_gusts_10m_max',
  windDirectionDominant: 'wind_direction_10m_dominant',
  temperatureMax: 'temperature_2m_max',
  temperatureMin: 'temperature_2m_min',
};

type OmDaily = { daily: Record<string, (number | null)[]> & { time: string[] } };

/** Recent days (past model runs stitched together) plus the next days, from one model. */
export class OpenMeteoDailyAdapter implements DailyConditionsSource, TileableDailySource {
  readonly id = 'open-meteo-daily';
  readonly product = { id: 'met-nordic-daily', name: 'MET Nordic, daily', provider: 'MET Norway via Open-Meteo', resolutionKm: 2.5 };
  constructor(private base = 'https://api.open-meteo.com/v1/forecast', private model = 'metno_seamless') {}

  /** Days in Oslo time: past days, today, and the days ahead. */
  async dailyPoints(req: DailyPointsRequest): Promise<DailyPointSeries> {
    const vars = Object.entries(DAILY_VARS) as [DailyVariable, string][];
    const results: OmDaily[] = [];
    for (let k = 0; k < req.points.length; k += CHUNK) {
      const chunk = req.points.slice(k, k + CHUNK);
      const url =
        `${this.base}?latitude=${chunk.map((p) => p.lat.toFixed(4)).join(',')}` +
        `&longitude=${chunk.map((p) => p.lon.toFixed(4)).join(',')}` +
        `&daily=${vars.map(([, v]) => v).join(',')},showers_sum&models=${this.model}` +
        `&past_days=${req.pastDays}&forecast_days=${req.forecastDays + 1}` +
        `&wind_speed_unit=ms&timezone=Europe%2FOslo`;
      const res = await getJson<OmDaily | OmDaily[]>(url);
      results.push(...(Array.isArray(res) ? res : [res]));
    }
    const days = results[0]?.daily.time ?? [];
    const values: DailyPointSeries['values'] = {};
    for (const [v, key] of vars)
      values[v] = days.map((_, d) => results.map((r) => {
        const x = r.daily[key]?.[d];
        // rain_sum leaves out convective rain (showers_sum).
        const y = v === 'rainSum' ? r.daily.showers_sum?.[d] : undefined;
        return x == null && y == null ? NaN : Math.round(((x ?? 0) + (y ?? 0)) * 10) / 10;
      }));
    return { days, forecastFrom: isoDay(addDays(new Date(), 1)), values };
  }

  async daily(req: DailyRequest): Promise<DailyGrid> {
    const { nx, ny, points, bbox } = gridPoints(req.bbox, req.dLat, req.dLon);
    const { days, forecastFrom, values } = await this.dailyPoints({ points, pastDays: req.pastDays, forecastDays: req.forecastDays });
    return { source: this.id, fetchedAt: new Date().toISOString(), product: this.product, bbox, nx, ny, days, forecastFrom, values };
  }
}
