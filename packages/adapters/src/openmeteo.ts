// Adapter: Open-Meteo → WeatherModelSource. One adapter, many models.
import type {
  DailyConditionsSource, DailyGrid, DailyRequest, DailyVariable, GridRequest, WeatherGrid, WeatherModel, WeatherModelSource,
  WeatherVariable,
} from '@snowy/core';
import { getJson } from './http';
import { addDays, gridPoints, isoDay } from './grid';

const MODELS: (WeatherModel & { apiId: string })[] = [
  { id: 'met-nordic', name: 'MET Nordic (MEPS)', provider: 'MET Norway via Open-Meteo', resolutionKm: 2.5, apiId: 'metno_seamless' },
  { id: 'ecmwf', name: 'ECMWF IFS', provider: 'ECMWF via Open-Meteo', resolutionKm: 25, apiId: 'ecmwf_ifs025' },
  { id: 'icon', name: 'DWD ICON', provider: 'DWD via Open-Meteo', resolutionKm: 7, apiId: 'icon_seamless' },
  { id: 'gfs', name: 'NOAA GFS', provider: 'NOAA via Open-Meteo', resolutionKm: 25, apiId: 'gfs_seamless' },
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
};

const AMOUNTS = new Set<WeatherVariable>(['precipitation', 'rain', 'snowfall']);
const round = (x: number | null | undefined) => (x == null ? NaN : Math.round(x * 10) / 10);

type OmPoint = { hourly: Record<string, (number | null)[]> & { time: string[] } };

const CHUNK = 100; // locations per request

export class OpenMeteoAdapter implements WeatherModelSource {
  readonly id = 'open-meteo';
  constructor(private base = 'https://api.open-meteo.com/v1/forecast') {}

  models(): WeatherModel[] {
    return MODELS.map(({ apiId: _, ...m }) => m);
  }

  async grid(modelId: string, req: GridRequest): Promise<WeatherGrid> {
    const model = MODELS.find((m) => m.id === modelId);
    if (!model) throw new Error(`Unknown model ${modelId}`);
    const { bbox, dLat, dLon } = req;
    const { nx, ny, points, bbox: extent } = gridPoints(bbox, dLat, dLon);

    const hourly = req.variables.map((v) => VARS[v]).join(',');
    const results: OmPoint[] = [];
    for (let k = 0; k < points.length; k += CHUNK) {
      const chunk = points.slice(k, k + CHUNK);
      const url =
        `${this.base}?latitude=${chunk.map((p) => p.lat).join(',')}` +
        `&longitude=${chunk.map((p) => p.lon).join(',')}` +
        `&hourly=${hourly}&models=${model.apiId}&forecast_hours=${req.hours}` +
        `&wind_speed_unit=ms&timezone=UTC`;
      const res = await getJson<OmPoint | OmPoint[]>(url);
      results.push(...(Array.isArray(res) ? res : [res]));
    }

    const allTimes = results[0].hourly.time.map((t) => `${t}:00Z`);
    // Hourly for the first `hourlyFor` hours, then every 3rd hour (on 00, 03, 06 … UTC). Smaller bundle,
    // and the models themselves get coarser further out.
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
        // Amounts: total since the previous kept time.
        let sum = 0, seen = false;
        for (let h = n === 0 ? i : keep[n - 1] + 1; h <= i; h++) {
          const x = series?.[h];
          if (x != null) (sum += x), (seen = true);
        }
        return seen ? Math.round(sum * 10) / 10 : NaN;
      }));
    }
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      model: this.models().find((m) => m.id === modelId)!,
      bbox: extent,
      nx, ny, times, values,
    };
  }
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
export class OpenMeteoDailyAdapter implements DailyConditionsSource {
  readonly id = 'open-meteo-daily';
  readonly product = { id: 'met-nordic-daily', name: 'MET Nordic, daily', provider: 'MET Norway via Open-Meteo', resolutionKm: 2.5 };
  constructor(private base = 'https://api.open-meteo.com/v1/forecast', private model = 'metno_seamless') {}

  async daily(req: DailyRequest): Promise<DailyGrid> {
    const { nx, ny, points, bbox } = gridPoints(req.bbox, req.dLat, req.dLon);
    const vars = Object.entries(DAILY_VARS) as [DailyVariable, string][];
    const results: OmDaily[] = [];
    for (let k = 0; k < points.length; k += CHUNK) {
      const chunk = points.slice(k, k + CHUNK);
      const url =
        `${this.base}?latitude=${chunk.map((p) => p.lat).join(',')}` +
        `&longitude=${chunk.map((p) => p.lon).join(',')}` +
        `&daily=${vars.map(([, v]) => v).join(',')}&models=${this.model}` +
        `&past_days=${req.pastDays}&forecast_days=${req.forecastDays + 1}` +
        `&wind_speed_unit=ms&timezone=Europe%2FOslo`;
      const res = await getJson<OmDaily | OmDaily[]>(url);
      results.push(...(Array.isArray(res) ? res : [res]));
    }
    const days = results[0].daily.time;
    const values: DailyGrid['values'] = {};
    for (const [v, key] of vars)
      values[v] = days.map((_, d) => results.map((r) => {
        const x = r.daily[key]?.[d];
        return x == null ? NaN : Math.round(x * 10) / 10;
      }));
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      product: this.product,
      bbox, nx, ny, days,
      forecastFrom: isoDay(addDays(new Date(), 1)),
      values,
    };
  }
}
