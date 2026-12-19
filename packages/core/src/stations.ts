// Weather stations: what was measured, hour by hour, next to the models. Our own vocabulary: the adapters translate
// each network's element names, units, quality codes and special values into this.
import { STATION_LIST_KEY, stationDayKey } from './bucket';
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
export const STATION_ELEMENTS: StationElement[] = [
  'temperature',
  'windSpeed',
  'windGust',
  'windDirection',
  'precipitation',
  'snowDepth',
  'snowWater',
  'humidity',
];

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
    for (const s of list)
      if (!out.slice(0, before).some((o) => distanceM(o.position, s.position) <= withinM)) out.push(s);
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
      for (const [k, v] of Object.entries(hs[i].values) as [StationElement, number][])
        if (o[k] === undefined && Number.isFinite(v)) o[k] = { v, time: hs[i].time };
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
  let sum = 0,
    have = 0;
  for (let k = 0; k < hours; k++) {
    const i = Math.round((end - k * HOUR - t0) / HOUR);
    const v = i >= 0 && i < vs.length ? vs[i] : null;
    if (v != null && Number.isFinite(v)) {
      sum += v;
      have++;
    }
  }
  return have >= hours * 0.75 ? sum : NaN;
}

export const inBBox = (p: LatLon, b: BBox) =>
  p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

export type NearbyStation = { station: Station; distanceM: number; alongM?: number };

/** Stations within `radiusM` of a point or a route, nearest first. */
export function nearbyStations(
  stations: Station[],
  target: LatLon | LatLon[],
  { radiusM = 15000, limit = 4 } = {},
): NearbyStation[] {
  const line = Array.isArray(target) ? target : undefined;
  if (line && !line.length) return [];
  const out: NearbyStation[] = [];
  for (const s of stations) {
    const d = line
      ? distanceToLine(s.position, line)
      : { distanceM: distanceM(s.position, target as LatLon), alongM: undefined };
    if (d.distanceM <= radiusM)
      out.push({ station: s, distanceM: d.distanceM, ...(d.alongM != null ? { alongM: d.alongM } : {}) });
  }
  return out.sort((a, b) => a.distanceM - b.distanceM).slice(0, limit);
}

/** The station list as stored: when it was made, from which networks. */
export type StationList = { builtAt: string; networks?: string[]; stations: Station[] };
/** One UTC day of values. `whole`: the networks asked for the whole day after it ended; without, maybe only some hours. */
export type StationDay = { day: string; updatedAt: string; hours: StationHours; whole?: string[] };

const DAY = 24 * HOUR;
export const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * The stations' files in the bucket, read: the list, and the values by day. `read` gets a stored JSON file (unpacked)
 * or undefined. Past days never change and are kept; today's is read again after a minute, the list after ten.
 * The builder writes the files (services/conditions); the Worker serves these reads (services/edge).
 */
export class StationFiles {
  private days = new Map<string, { at: number; file: StationDay | undefined }>();
  private list?: { at: number; list: StationList | undefined };
  constructor(private read: <T>(key: string) => Promise<T | undefined>) {}

  async stations(): Promise<StationList | undefined> {
    if (!this.list || Date.now() - this.list.at > 10 * 60e3)
      this.list = { at: Date.now(), list: await this.read<StationList>(STATION_LIST_KEY) };
    return this.list.list;
  }

  async day(day: string): Promise<StationDay | undefined> {
    const c = this.days.get(day),
      today = day >= utcDay(Date.now() - HOUR);
    if (c && (!today || Date.now() - c.at < 60e3)) return c.file;
    const file = await this.read<StationDay>(stationDayKey(day));
    this.remember(day, file);
    return file;
  }

  /** A day just written, so the next read needn't fetch it. */
  remember(day: string, file: StationDay | undefined) {
    this.days.set(day, { at: Date.now(), file });
    if (this.days.size > 40) this.days.delete(this.days.keys().next().value!);
  }

  /** All hours from `from` to `to` (ms), of all stations. */
  async hours(from: number, to: number): Promise<StationHours> {
    const out: StationHours = {};
    for (let d = Date.parse(utcDay(from)); d <= to; d += DAY) {
      const f = await this.day(utcDay(d));
      for (const [id, hs] of Object.entries(f?.hours ?? {})) {
        const keep = hs.filter((h) => {
          const t = Date.parse(h.time);
          return t >= from && t <= to;
        });
        if (keep.length) (out[id] ??= []).push(...keep);
      }
    }
    return out;
  }

  /** The latest value per station and element, at most 6 hours old. */
  async latest(now = Date.now()) {
    return latestValues(await this.hours(now - 6 * HOUR, now + HOUR), now);
  }

  /** Every station's values in the hour ending at `t`. */
  async at(t: number): Promise<Record<string, StationValues>> {
    const out: Record<string, StationValues> = {};
    for (const [id, hs] of Object.entries(await this.hours(t, t))) out[id] = hs[0].values;
    return out;
  }

  /** One station, hour by hour, over the `hours` ending at `end`. */
  async series(station: Station, end: number, hours: number): Promise<StationSeries> {
    const from = end - (hours - 1) * HOUR;
    const hs = (await this.hours(from, end))[station.id] ?? [];
    const values: StationSeries['values'] = {};
    for (const el of station.elements) values[el] = new Array(hours).fill(null);
    for (const h of hs) {
      const i = Math.round((Date.parse(h.time) - from) / HOUR);
      for (const el of STATION_ELEMENTS) if (h.values[el] !== undefined && values[el]) values[el]![i] = h.values[el]!;
    }
    return { station, from: new Date(from).toISOString(), hours, values };
  }
}
