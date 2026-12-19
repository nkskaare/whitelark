// Daily conditions: what each variable means and how to combine days into one map.
import type { DailyGrid, DailyVariable } from './domain';

export type DailyMeta = {
  label: string;
  unit: string;
  /** How several days combine: total, extreme, the value on the last day, or prevailing wind direction. */
  combine: 'sum' | 'max' | 'min' | 'last' | 'direction';
};

export const DAILY: Record<DailyVariable, DailyMeta> = {
  snowfallSum: { label: 'New snow (model)', unit: 'cm', combine: 'sum' },
  rainSum: { label: 'Rain', unit: 'mm', combine: 'sum' },
  windSpeedMax: { label: 'Strongest wind', unit: 'm/s', combine: 'max' },
  windGustMax: { label: 'Strongest gusts', unit: 'm/s', combine: 'max' },
  windDirectionDominant: { label: 'Wind direction', unit: '°', combine: 'direction' },
  temperatureMax: { label: 'Warmest', unit: '°C', combine: 'max' },
  temperatureMin: { label: 'Coldest', unit: '°C', combine: 'min' },
  snowDepth: { label: 'Snow depth', unit: 'cm', combine: 'last' },
  newSnowDepth: { label: 'New snow (seNorge)', unit: 'cm', combine: 'sum' },
  snowWetness: { label: 'Wet snow', unit: '%', combine: 'max' },
  driftIndex: { label: 'Wind-drift index', unit: 'cm', combine: 'max' },
  uvIndexMax: { label: 'UV index (the day’s highest)', unit: '', combine: 'max' },
};

/** Indices of days in [from, to] (inclusive, YYYY-MM-DD). */
export function dayRange(g: DailyGrid, from: string, to: string): number[] {
  return g.days.flatMap((d, i) => (d >= from && d <= to ? [i] : []));
}

/**
 * One value per grid cell for a run of days. Wind direction is the mean direction weighted by each
 * day's strongest wind, so calm days don't count: it shows which way snow was blown.
 */
export function combineDays(g: DailyGrid, v: DailyVariable, days: number[]): number[] | undefined {
  const series = g.values[v];
  if (!series || days.length === 0) return undefined;
  const n = g.nx * g.ny;
  const out = new Array<number>(n);
  const how = DAILY[v].combine;
  const weight = g.values.windSpeedMax;
  for (let k = 0; k < n; k++) {
    let acc = how === 'max' ? -Infinity : how === 'min' ? Infinity : 0;
    let x = 0,
      y = 0,
      seen = 0;
    for (const d of days) {
      const val = series[d]?.[k];
      if (val == null || Number.isNaN(val)) continue;
      seen++;
      if (how === 'sum') acc += val;
      else if (how === 'max') acc = Math.max(acc, val);
      else if (how === 'min') acc = Math.min(acc, val);
      else if (how === 'last') acc = val;
      else {
        const w = weight?.[d]?.[k] ?? 1;
        x += w * Math.sin((val * Math.PI) / 180);
        y += w * Math.cos((val * Math.PI) / 180);
      }
    }
    out[k] = seen === 0 ? NaN : how === 'direction' ? ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 : acc;
  }
  return out;
}
