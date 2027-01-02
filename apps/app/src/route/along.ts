// Conditions along a route at each sample's arrival time: weather from the forecast model (place + time; missing values
// without one), and
// whether the slope there matches an avalanche problem in that day's forecast for its region.
import {
  dayOf,
  forecastDay,
  matchingProblems,
  pointInRing,
  sampleAt,
  type AvalancheForecast,
  type AvalancheProblem,
  type CorePart,
  type WeatherGrid,
} from '@whitelark/core';
import type { RouteProfilePoint } from './profile';

export type Along = {
  /** Arrival time per sample, ms. */
  time: number[];
  temp: number[];
  wind: number[];
  gust: number[];
  dir: number[];
  fl: number[];
  snow: number[];
  rain: number[];
  /** Danger level where the slope (≥ 30°) matches a problem that day, else 0. */
  danger: number[];
  /** The forecast for the sample's region on the day you get there, and the problems its slope matches. */
  forecast: (AvalancheForecast | undefined)[];
  matches: AvalancheProblem[][];
};

export function conditionsAlong(
  b: CorePart,
  grid: WeatherGrid | undefined,
  p: RouteProfilePoint[],
  hours: number[],
  start: number,
): Along {
  const time = hours.map((h) => start + h * 3600e3);
  const at = (v: Parameters<typeof sampleAt>[1], amount = false) =>
    p.map((s, i) => (grid ? sampleAt(grid, v, time[i], s.lat, s.lon, amount) : NaN));
  const region = p.map((s) => b.regions.find((r) => pointInRing(s.lon, s.lat, r.polygon))?.id);
  const fcByKey = new Map<string, AvalancheForecast>(b.forecasts.map((f) => [`${f.regionId}/${forecastDay(f)}`, f]));
  const forecast = p.map((_, i) => (region[i] ? fcByKey.get(`${region[i]}/${dayOf(time[i])}`) : undefined));
  const matches = p.map((s, i) =>
    forecast[i] && Number.isFinite(s.slopeDeg) ? matchingProblems(s, forecast[i]!.problems) : [],
  );
  const danger = matches.map((m, i) => (m.length ? forecast[i]!.dangerLevel : 0));
  return {
    time,
    temp: at('temperature'),
    wind: at('windSpeed'),
    gust: at('windGust'),
    dir: at('windDirection'),
    fl: at('freezingLevel'),
    snow: at('snowfall', true),
    rain: at('rain', true),
    danger,
    forecast,
    matches,
  };
}
