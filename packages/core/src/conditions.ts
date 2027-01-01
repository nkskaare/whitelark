// One time model for every map layer. Given an instant t (and a window for amounts), pick the right data:
// hourly model forecast where it exists, daily history before that, the snow model for snowpack state.
import type { DailyGrid, DailyVariable, WeatherGrid, WeatherVariable } from './domain';
import type { ConditionsManifest, RunContents } from './tiles';
import { combineDays } from './daily';
import type { GridGeometry } from './grid';
import type { ScaleId } from './scales';
import { phaseEstimator, type PhaseEstimator } from './phase';

export type FieldLayerId =
  | 'wind'
  | 'gust'
  | 'temperature'
  | 'precip'
  | 'precipTerrain'
  | 'snow'
  | 'rain'
  | 'snowDepth'
  | 'wetness'
  | 'cloud'
  | 'freezingLevel'
  | 'cloudBase'
  | 'uv';

export type FieldSpec = {
  id: FieldLayerId;
  scale: ScaleId;
  /**
   * instant: value at t (history: the day's extreme).
   * amount: total over the window before (or after) t.
   * state: snowpack state at t (snow model, daily).
   * rate: amount per hour in the step ending at t (forecast only).
   */
  kind: 'instant' | 'amount' | 'state' | 'rate';
  hourly?: WeatherVariable;
  daily?: DailyVariable;
  /** A second height that, with `hourly`, bounds a layer of air (cloud base → cloud top). */
  upper?: WeatherVariable;
  /** A second field drawn in the same layer with its own scale; the larger in water equivalent wins (rain and snow). */
  second?: { hourly: WeatherVariable; scale: ScaleId };
  /**
   * Rain or snow decided on the real terrain instead of by the model: `hourly` is all precipitation (water); a phase
   * estimator (phase.ts) says per point whether it falls as snow (`scale`) or rain (`rainScale`).
   */
  phase?: { rainScale: ScaleId };
};

/** Open-Meteo's snow: 0.7 cm of snow per mm of water. */
export const SNOW_CM_PER_MM = 0.7;
/** Water equivalent (mm) of an hourly amount. */
export const waterOf = (v: WeatherVariable, x: number) => (v === 'snowfall' ? x / SNOW_CM_PER_MM : x);

export const FIELDS: Record<FieldLayerId, FieldSpec> = {
  wind: { id: 'wind', scale: 'wind', kind: 'instant', hourly: 'windSpeed', daily: 'windSpeedMax' },
  gust: { id: 'gust', scale: 'wind', kind: 'instant', hourly: 'windGust', daily: 'windGustMax' },
  temperature: {
    id: 'temperature',
    scale: 'temperature',
    kind: 'instant',
    hourly: 'temperature',
    daily: 'temperatureMax',
  },
  precip: {
    id: 'precip',
    scale: 'snowRate',
    kind: 'rate',
    hourly: 'snowfall',
    second: { hourly: 'rain', scale: 'rainRate' },
  },
  precipTerrain: {
    id: 'precipTerrain',
    scale: 'snowRate',
    kind: 'rate',
    hourly: 'precipitation',
    phase: { rainScale: 'rainRate' },
  },
  snow: { id: 'snow', scale: 'snow', kind: 'amount', hourly: 'snowfall', daily: 'snowfallSum' },
  rain: { id: 'rain', scale: 'rain', kind: 'amount', hourly: 'rain', daily: 'rainSum' },
  snowDepth: { id: 'snowDepth', scale: 'snowDepth', kind: 'state', daily: 'snowDepth' },
  wetness: { id: 'wetness', scale: 'wetness', kind: 'state', daily: 'snowWetness' },
  cloud: { id: 'cloud', scale: 'cloud', kind: 'instant', hourly: 'cloudCover' },
  freezingLevel: { id: 'freezingLevel', scale: 'freezingLevel', kind: 'instant', hourly: 'freezingLevel' },
  cloudBase: { id: 'cloudBase', scale: 'cloudBase', kind: 'instant', hourly: 'cloudBase', upper: 'cloudTop' },
  uv: { id: 'uv', scale: 'uv', kind: 'instant', daily: 'uvIndexMax' },
};

const HOUR = 3600e3,
  DAY = 24 * HOUR;

/** Local midnight that starts a YYYY-MM-DD day. */
export const dayStart = (d: string) => new Date(`${d}T00:00`).getTime();
/** Local calendar day of an instant. */
export const dayOf = (t: number) => new Date(t).toLocaleDateString('sv');
/**
 * The day an avalanche forecast is for: the day of the middle of its validity. Varsom's run from midnight to midnight,
 * SLF's and the EAWS services' from 17:00 the day before, so the day it starts on is not its day.
 */
export const forecastDay = (f: { validFrom: string; validTo: string }) =>
  dayOf((Date.parse(f.validFrom) + Date.parse(f.validTo)) / 2);

export type TimeRange = {
  start: number;
  now: number;
  forecastStart: number;
  end: number;
  /** Where the forecast's steps widen from hourly to 3-hourly, if they do. */
  coarseFrom?: number;
};

/** The track's span while no data says how far it reaches: as the builder's usual history and forecast. */
const PAST = 14 * DAY,
  AHEAD = 7 * DAY;

/**
 * The span the time slider covers: daily history start → end of the model's forecast, as the manifest gives them. So
 * it is the same whichever layer is on, and needs no tile. Before the manifest is in, or offline without one: two weeks
 * back to a week ahead.
 */
export function timeRange(m: ConditionsManifest | undefined, model: string): TimeRange {
  const now = Date.now();
  const hours = m?.models[model]?.hours,
    daily = Object.values(m?.daily ?? {});
  if (!hours && !daily.length) return { start: now - PAST, now, forecastStart: now, end: now + AHEAD };
  const forecastStart = hours ? Date.parse(hours.from) : now;
  return {
    start: Math.min(forecastStart, ...daily.map((d) => dayStart(d.from))),
    now,
    forecastStart,
    end: Math.max(hours ? Date.parse(hours.to) : now, ...daily.map((d) => dayStart(d.to) + DAY - HOUR)),
    coarseFrom: hours?.coarseFrom ? Date.parse(hours.coarseFrom) : undefined,
  };
}

/** Does a model's run have what a weather layer draws? (Layers of daily values only don't come from a model.) */
export const hasLayer = (run: RunContents, id: FieldLayerId): boolean =>
  [FIELDS[id].hourly, FIELDS[id].second?.hourly].every((v) => !v || run.vars.includes(v));

export type FieldResult = {
  grid: GridGeometry;
  values: number[];
  /** For layers of air: the top, per cell (values is the bottom). */
  upper?: number[];
  /** The spec's second field, per cell (rain beside snow). */
  second?: number[];
  /** For a phase field: the forecast its estimator needs (`inputs`), per cell, at the same hour. */
  inputs?: Partial<Record<WeatherVariable, number[]>>;
  /** Which data answered: for the legend ("MET Nordic forecast", "daily max", …). */
  source: { kind: 'forecast' | 'history' | 'snow-model' | 'mixed'; name: string };
};

/**
 * Index of the forecast step nearest to t, or -1 if t is outside the forecast. Steps can widen (hourly, then
 * 3-hourly), so "near" means within half the local step.
 */
export function timeIndex(times: string[], t: number): number {
  let best = -1,
    dist = Infinity;
  times.forEach((x, i) => {
    const d = Math.abs(Date.parse(x) - t);
    if (d < dist) (dist = d), (best = i);
  });
  if (best < 0) return -1;
  const step = Math.max(
    best > 0 ? Date.parse(times[best]) - Date.parse(times[best - 1]) : 0,
    best < times.length - 1 ? Date.parse(times[best + 1]) - Date.parse(times[best]) : 0,
    HOUR,
  );
  return dist <= step / 2 ? best : -1;
}

const nearestHour = (g: WeatherGrid, t: number) => timeIndex(g.times, t);

const sameGrid = (a: GridGeometry, b: GridGeometry) => a.nx === b.nx && a.ny === b.ny;

/** What a field kind gets to answer with: the layer, the time, the selected model and the daily grid that has it. */
type FieldQuery = {
  spec: FieldSpec;
  t: number;
  /** The selected hourly model, if any. */
  grid?: WeatherGrid;
  /** The daily grid that has the spec's daily variable, if any. */
  hist?: DailyGrid;
  /** Hours summed for amounts (signed: see fieldAt). */
  windowH: number;
  estimator: PhaseEstimator;
  /** When the hourly forecast starts (an hour before its first step: that value is the hour before). */
  forecastStart: number;
};

/** One way of reading a field at a time. FieldSpec.kind picks it (strategy per kind). */
type FieldKind = (q: FieldQuery) => FieldResult | undefined;

const FIELD_KINDS: Record<FieldSpec['kind'], FieldKind> = {
  /** Snowpack state from the snow model: values dated 06:00, the latest one at or before t. */
  state: ({ spec, t, hist }) => {
    if (!hist) return undefined;
    let di = -1;
    hist.days.forEach((d, i) => {
      if (dayStart(d) + 6 * HOUR <= t) di = i;
    });
    if (di < 0) di = 0;
    return {
      grid: hist,
      values: hist.values[spec.daily!]![di],
      source: { kind: 'snow-model', name: hist.product.name },
    };
  },

  /** The value at t: the hourly forecast, or the day's value (its extreme) in history. */
  instant: ({ spec, t, grid, hist, forecastStart }) => {
    if (grid && spec.hourly && t >= forecastStart) {
      const i = nearestHour(grid, t);
      const values = i >= 0 ? grid.values[spec.hourly]?.[i] : undefined;
      const upper = spec.upper && i >= 0 ? grid.values[spec.upper]?.[i] : undefined;
      if (values) return { grid, values, upper, source: { kind: 'forecast', name: grid.model.name } };
    }
    if (hist) {
      const di = hist.days.indexOf(dayOf(t));
      if (di >= 0)
        return {
          grid: hist,
          values: hist.values[spec.daily!]![di],
          source: { kind: 'history', name: hist.product.name },
        };
    }
    return undefined;
  },

  /** Amount per hour in the step ending at t (forecast only); a phase field adds its estimator's inputs. */
  rate: ({ spec, t, grid, estimator, forecastStart }) => {
    if (!grid || !spec.hourly || t < forecastStart) return undefined;
    const i = nearestHour(grid, t);
    if (i < 0) return undefined;
    // Steps widen to 3 hours further out: the value is the step's total, so divide by its length.
    const stepH = i > 0 ? (Date.parse(grid.times[i]) - Date.parse(grid.times[i - 1])) / HOUR : 1;
    const per = (v: WeatherVariable) => {
      const row = grid.values[v]?.[i];
      return row ? Array.from(row as ArrayLike<number>, (x) => x / stepH) : undefined;
    };
    const values = per(spec.hourly);
    if (!values) return undefined;
    let inputs: FieldResult['inputs'];
    if (spec.phase) {
      inputs = {};
      for (const v of estimator.inputs) {
        const row = grid.values[v]?.[i];
        if (!row) return undefined;
        inputs[v] = Array.from(row as ArrayLike<number>);
      }
    }
    return {
      grid,
      values,
      second: spec.second && per(spec.second.hourly),
      inputs,
      source: { kind: 'forecast', name: grid.model.name },
    };
  },

  /**
   * Total over the window (t - windowH, t], or (t, t + |windowH|] for coming hours: the hourly forecast where it
   * covers the window, daily totals (pro rata) before it.
   */
  amount: ({ spec, t, grid, hist, windowH, forecastStart }) => {
    const [from, to] = windowH >= 0 ? [t - windowH * HOUR, t] : [t, t - windowH * HOUR];
    let out: number[] | undefined;
    let usedHourly = false,
      usedDaily = false;
    const add = (vals: ArrayLike<number | null>, f = 1) => {
      out ??= new Array(vals.length).fill(0);
      for (let k = 0; k < vals.length; k++) {
        const v = vals[k];
        if (v != null && !Number.isNaN(v)) out[k] += v * f;
      }
    };
    if (grid && spec.hourly) {
      grid.times.forEach((x, i) => {
        const h = Date.parse(x); // value at h = amount in the hour before h
        if (h > from && h <= to) {
          const v = grid.values[spec.hourly!]?.[i];
          if (v) add(v), (usedHourly = true);
        }
      });
    }
    if (hist && (!grid || sameGrid(hist, grid))) {
      hist.days.forEach((d, i) => {
        const s = dayStart(d),
          e = s + DAY;
        // The part of this day inside the window and before the hourly forecast starts.
        const overlap = Math.max(0, Math.min(e, to, forecastStart) - Math.max(s, from));
        if (overlap > 0) add(hist.values[spec.daily!]![i], overlap / DAY), (usedDaily = true);
      });
    }
    if (!out) return undefined;
    const kind = usedHourly && usedDaily ? 'mixed' : usedHourly ? 'forecast' : 'history';
    const name = kind === 'history' ? hist!.product.name : grid!.model.name;
    return { grid: grid ?? hist!, values: out, source: { kind, name } };
  },
};

/**
 * The field for a layer at instant t. `grid` is the selected hourly model; `windowH` the hours summed for amounts:
 * positive, the hours before t (past); negative, the hours after t (coming). The spec's kind picks how it is read
 * (FIELD_KINDS). Returns undefined when no data covers t (e.g. cloud cover in the past).
 */
export function fieldAt(
  daily: DailyGrid[],
  layer: FieldLayerId,
  grid: WeatherGrid | undefined,
  t: number,
  windowH: number,
  estimator: PhaseEstimator = phaseEstimator(),
): FieldResult | undefined {
  const spec = FIELDS[layer];
  const hist = spec.daily ? daily.find((d) => d.values[spec.daily!]) : undefined;
  const forecastStart = grid ? Date.parse(grid.times[0]) - HOUR : Infinity;
  return FIELD_KINDS[spec.kind]({ spec, t, grid, hist, windowH, estimator, forecastStart });
}

export type ArrowsResult = {
  grid: GridGeometry;
  dir: ArrayLike<number | null>;
  spd: ArrayLike<number | null>;
  kind: 'forecast' | 'history';
};

/** Wind arrows at t: the hourly forecast, or the day's prevailing strong wind in history. */
export function windAt(daily: DailyGrid[], grid: WeatherGrid | undefined, t: number): ArrowsResult | undefined {
  if (grid && t >= Date.parse(grid.times[0]) - HOUR) {
    const i = nearestHour(grid, t);
    const dir = grid.values.windDirection?.[i],
      spd = grid.values.windSpeed?.[i];
    if (i >= 0 && dir && spd) return { grid, dir, spd, kind: 'forecast' };
  }
  const wg: DailyGrid | undefined = daily.find((d) => d.values.windDirectionDominant && d.values.windSpeedMax);
  const di = wg?.days.indexOf(dayOf(t)) ?? -1;
  if (!wg || di < 0) return undefined;
  const dir = combineDays(wg, 'windDirectionDominant', [di]),
    spd = combineDays(wg, 'windSpeedMax', [di]);
  return dir && spd ? { grid: wg, dir, spd, kind: 'history' } : undefined;
}
