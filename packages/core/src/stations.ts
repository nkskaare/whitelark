// Weather stations: what was measured, hour by hour, next to the models. Our own vocabulary: the adapters translate
// each network's element names, units, quality codes and special values into this.
import type { BBox, LatLon } from './domain';
import { distanceM } from './route';
import { distanceToLine } from './nearby';

/** What a station can measure, in the same units as the forecast (WeatherVariable), so the two share graphs. */
export type StationElement =
  | 'temperature' // °C
  | 'windSpeed' // m/s, mean over the hour (or the last 10 minutes of it)
  | 'windGust' // m/s, the strongest gust in the hour
  | 'windDirection' // degrees the wind comes from; absent in light and variable wind
  | 'precipitation' // mm in the hour
  | 'snowDepth' // cm
  | 'snowWater' // mm of water in the snowpack (snow pillows)
  | 'humidity'; // %
export const STATION_ELEMENTS: StationElement[] = ['temperature', 'windSpeed', 'windGust', 'windDirection', 'precipitation', 'snowDepth', 'snowWater', 'humidity'];

/**
 * How well the station is placed for what it measures (WMO's exposure category, as MET gives it): a wind sensor in a
 * sheltered valley says little about the ridge above.
 */
export type StationExposure = 'good' | 'assumed-good' | 'assumed-poor' | 'poor';
export const EXPOSURE_TEXT: Record<StationExposure, string> = {
  good: 'well placed (meets WMO siting rules)',
  'assumed-good': 'placement not rated, assumed good',
  'assumed-poor': 'placement not rated, assumed poor',
  poor: 'poorly placed: values may not stand for the area around',
};

export type Station = {
  id: string;
  name: string;
  position: LatLon;
  /** m above sea level. */
  elevation: number;
  /** Who runs it (MET, Statens vegvesen, NVE …). */
  owners: string[];
  elements: StationElement[];
  /** For wind, where the network rates it. */
  exposure?: StationExposure;
  /** The network the data comes from, for the credit line. */
  source: string;
  /** The station's page at its source, where there is one. */
  url?: string;
};

/**
 * Stations from several networks as one list: the first network's stations first; a station of a later network within
 * `withinM` of one already in the list is the same station reported twice (Frost carries many of Statens vegvesen's
 * and NVE's stations) and is left out.
 */
export function mergeStations(lists: Station[][], withinM = 300): Station[] {
  const out: Station[] = [];
  for (const list of lists) {
    const before = out.length;
    for (const s of list) if (!out.slice(0, before).some((o) => distanceM(o.position, s.position) <= withinM)) out.push(s);
  }
  return out;
}

/** Values of one station in one hour (the hour ending at `time`). Missing = not measured or not trusted. */
export type StationValues = Partial<Record<StationElement, number>>;

/** Hourly values of many stations: hours[stationId] = [{ time, values }], oldest first. */
export type StationHours = Record<string, { time: string; values: StationValues }[]>;

/** Hourly series of one station over a span, with nulls where nothing came: values[element][hour]. */
export type StationSeries = {
  station: Station;
  /** The first hour (ISO); one step per hour from there. */
  from: string;
  hours: number;
  values: Partial<Record<StationElement, (number | null)[]>>;
};

/** The latest value of each element per station, with the hour it was measured. */
export type StationLatest = Record<string, Partial<Record<StationElement, { v: number; time: string }>>>;

const HOUR = 3600e3;

/** The latest values, at most `maxAgeH` old at `now`, from an hourly series of many stations. */
export function latestValues(hours: StationHours, now: number, maxAgeH = 6): StationLatest {
  const out: StationLatest = {};
  for (const [id, hs] of Object.entries(hours)) {
    const o: StationLatest[string] = {};
    for (let i = hs.length - 1; i >= 0; i--) {
      const t = Date.parse(hs[i].time);
      if (t > now + HOUR) continue;
      if (now - t > maxAgeH * HOUR) break;
      for (const [k, v] of Object.entries(hs[i].values) as [StationElement, number][]) if (o[k] === undefined && Number.isFinite(v)) o[k] = { v, time: hs[i].time };
    }
    if (Object.keys(o).length) out[id] = o;
  }
  return out;
}

/** The sum of an element over the `hours` ending at `end` (precipitation over a window); NaN if more than a quarter is missing. */
export function sumOver(series: StationSeries, el: StationElement, end: number, hours: number): number {
  const vs = series.values[el];
  if (!vs) return NaN;
  const t0 = Date.parse(series.from);
  let sum = 0, have = 0;
  for (let k = 0; k < hours; k++) {
    const i = Math.round((end - k * HOUR - t0) / HOUR);
    const v = i >= 0 && i < vs.length ? vs[i] : null;
    if (v != null && Number.isFinite(v)) { sum += v; have++; }
  }
  return have >= hours * 0.75 ? sum : NaN;
}

export const inBBox = (p: LatLon, b: BBox) => p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

export type NearbyStation = { station: Station; distanceM: number; alongM?: number };

/** Stations within `radiusM` of a point or a route, nearest first. */
export function nearbyStations(stations: Station[], target: LatLon | LatLon[], { radiusM = 15000, limit = 4 } = {}): NearbyStation[] {
  const line = Array.isArray(target) ? target : undefined;
  if (line && !line.length) return [];
  const out: NearbyStation[] = [];
  for (const s of stations) {
    const d = line ? distanceToLine(s.position, line) : { distanceM: distanceM(s.position, target as LatLon), alongM: undefined };
    if (d.distanceM <= radiusM) out.push({ station: s, distanceM: d.distanceM, ...(d.alongM != null ? { alongM: d.alongM } : {}) });
  }
  return out.sort((a, b) => a.distanceM - b.distanceM).slice(0, limit);
}
