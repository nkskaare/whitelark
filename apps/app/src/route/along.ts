// Conditions along a route at each sample's arrival time: weather from the forecast model (place + time), and
// whether the slope there matches an avalanche problem in that day's forecast for its region.
import {
  dayOf, matchingProblems, pointInRing, sampleAt,
  type AreaBundle, type AvalancheForecast, type WeatherGrid,
} from '@snowy/core';
import type { RouteProfilePoint } from './profile';

export type Along = {
  /** Arrival time per sample, ms. */
  time: number[];
  temp: number[]; wind: number[]; gust: number[]; dir: number[]; fl: number[]; snow: number[]; rain: number[];
  /** Danger level where the slope (≥ 30°) matches a problem that day, else 0. */
  danger: number[];
};

export function conditionsAlong(b: AreaBundle, grid: WeatherGrid, p: RouteProfilePoint[], hours: number[], start: number): Along {
  const time = hours.map((h) => start + h * 3600e3);
  const at = (v: Parameters<typeof sampleAt>[1], amount = false) => p.map((s, i) => sampleAt(grid, v, time[i], s.lat, s.lon, amount));
  const region = p.map((s) => b.regions.find((r) => pointInRing(s.lon, s.lat, r.polygon))?.id);
  const fcByKey = new Map<string, AvalancheForecast>(b.forecasts.map((f) => [`${f.regionId}/${f.validFrom.slice(0, 10)}`, f]));
  const danger = p.map((s, i) => {
    const fc = region[i] && fcByKey.get(`${region[i]}/${dayOf(time[i])}`);
    if (!fc || !Number.isFinite(s.slopeDeg)) return 0;
    return matchingProblems(s, fc.problems).length ? fc.dangerLevel : 0;
  });
  return {
    time,
    temp: at('temperature'), wind: at('windSpeed'), gust: at('windGust'), dir: at('windDirection'),
    fl: at('freezingLevel'), snow: at('snowfall', true), rain: at('rain', true), danger,
  };
}
