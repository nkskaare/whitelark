// MET Norway's Frost API (frost.met.no): observations from MET's stations and the networks it gathers (NVE, Statens
// vegvesen, Bane NOR and others). Needs a client id (free, an e-mail): sent as the basic-auth user name, kept on the
// server. Frost asks for no more than about one request per second on average; we stay far below.
//
//   /sources/v0.jsonld                         stations: name, position, height, owners
//   /observations/availableTimeSeries/v0.jsonld which station measures what (and how well it is placed)
//   /observations/v0.jsonld                    the values
import type {
  BBox,
  Station,
  StationElement,
  StationExposure,
  StationHours,
  StationSource,
  StationValues,
} from '@whitelark/core';
import { HttpError, getJson } from '../common/http';

const BASE = 'https://frost.met.no';

/** Our elements and Frost's element ids for them. */
const ELEMENTS: Partial<Record<StationElement, string>> = {
  temperature: 'air_temperature',
  windSpeed: 'wind_speed',
  windGust: 'max(wind_speed_of_gust PT1H)',
  windDirection: 'wind_from_direction',
  precipitation: 'sum(precipitation_amount PT1H)',
  snowDepth: 'surface_snow_thickness',
  humidity: 'relative_humidity',
};
const BY_FROST = Object.fromEntries(Object.entries(ELEMENTS).map(([k, v]) => [v, k as StationElement]));

/** Quality codes 5 (very uncertain), 6 (model data or automatic correction) and 7 (wrong) are left out. */
const MAX_QUALITY = 4;
/** Sources per request: Frost suggests splitting large requests, e.g. into 100 stations each. */
const BATCH = 100;

const EXPOSURE: Record<string, StationExposure> = {
  '1': 'good',
  '2': 'assumed-good',
  '4': 'assumed-poor',
  '5': 'poor',
};

// ---------- Frost's shapes (only the fields we read) ----------

type FrostSource = {
  id: string;
  name?: string;
  shortName?: string;
  masl?: number;
  stationHolders?: string[];
  countryCode?: string;
  geometry?: { coordinates?: [number, number] };
};
type FrostSeries = { sourceId: string; elementId: string; timeResolution?: string; exposureCategory?: string };
type FrostObs = {
  elementId: string;
  value: number;
  unit?: string;
  timeResolution?: string;
  timeSeriesId?: number;
  qualityCode?: number;
  level?: { levelType?: string; value?: number };
};
type FrostItem = { sourceId: string; referenceTime: string; observations: FrostObs[] };

/** Station id without the sensor system suffix: "SN18700:0" → "SN18700". */
const stationId = (sourceId: string) => sourceId.split(':')[0];

/**
 * A Frost value in our terms, or undefined when it means "nothing to show". Frost's special values: wind direction
 * −3 = no single direction (light and variable); snow depth −1 = no snow or patchy, 0 = under 0.5 cm, −3 = can't be
 * measured; precipitation −1 = none.
 */
export function frostValue(el: StationElement, v: number): number | undefined {
  if (!Number.isFinite(v)) return undefined;
  switch (el) {
    case 'windDirection':
      return v < 0 ? undefined : v % 360;
    case 'snowDepth':
      return v === -3 ? undefined : Math.max(0, v);
    case 'precipitation':
      return Math.max(0, v);
    case 'windSpeed':
    case 'windGust':
    case 'humidity':
      return v < 0 ? undefined : v;
    default:
      return v;
  }
}

/** Rank of a value of the same element and hour, lower wins: hourly before 10-minute values, the main series first. */
const rank = (o: FrostObs) =>
  (o.timeResolution === 'PT1H' ? 0 : o.timeResolution === 'PT10M' ? 10 : 20) + (o.timeSeriesId ?? 0);

/** Frost's observations as hourly values per station: values on the hour only, the best series per element. */
export function hoursFromObservations(items: FrostItem[]): StationHours {
  const best = new Map<string, Map<string, { values: StationValues; rank: Partial<Record<StationElement, number>> }>>();
  for (const it of items) {
    const t = Date.parse(it.referenceTime);
    if (!Number.isFinite(t) || t % 3600e3 !== 0) continue; // 10-minute values: only the one on the hour
    const id = stationId(it.sourceId),
      time = new Date(t).toISOString();
    const byTime = best.get(id) ?? new Map();
    best.set(id, byTime);
    const h = byTime.get(time) ?? { values: {}, rank: {} };
    byTime.set(time, h);
    for (const o of it.observations) {
      const el = BY_FROST[o.elementId];
      if (!el || (o.qualityCode ?? 0) > MAX_QUALITY) continue;
      const r = rank(o),
        v = frostValue(el, o.value);
      if (v === undefined || (h.rank[el] ?? Infinity) <= r) continue;
      h.values[el] = v;
      h.rank[el] = r;
    }
  }
  const out: StationHours = {};
  for (const [id, byTime] of best) {
    const hs = [...byTime].filter(([, h]) => Object.keys(h.values).length).sort(([a], [b]) => a.localeCompare(b));
    if (hs.length) out[id] = hs.map(([time, h]) => ({ time, values: h.values }));
  }
  return out;
}

/** Stations from Frost's sources and time series: only those that measure something we show. */
export function stationsFrom(sources: FrostSource[], series: FrostSeries[]): Station[] {
  const what = new Map<string, { els: Set<StationElement>; exposure?: StationExposure }>();
  for (const s of series) {
    const el = BY_FROST[s.elementId];
    if (!el) continue;
    const id = stationId(s.sourceId),
      w = what.get(id) ?? { els: new Set() };
    w.els.add(el);
    if ((el === 'windSpeed' || !w.exposure) && s.exposureCategory && EXPOSURE[s.exposureCategory])
      w.exposure = EXPOSURE[s.exposureCategory];
    what.set(id, w);
  }
  const out: Station[] = [];
  for (const s of sources) {
    const w = what.get(s.id),
      c = s.geometry?.coordinates;
    if (!w || !c || (s.countryCode && s.countryCode !== 'NO')) continue; // Norway's stations only (others' terms differ)
    out.push({
      id: s.id,
      name: tidyName(s.shortName || s.name || s.id),
      position: { lat: c[1], lon: c[0] },
      elevation: s.masl ?? NaN,
      owners: (s.stationHolders ?? []).map(tidyOwner),
      elements: [...w.els],
      exposure: w.exposure,
      source: 'MET Norway (Frost)',
    });
  }
  return out;
}

/** Frost's names are in capitals ("FINSEVATN"): written as a name ("Finsevatn"). */
export function tidyName(s: string) {
  return s
    .toLowerCase()
    .replace(/(^|[\s\-/(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\s+/g, ' ')
    .trim();
}
const OWNERS: Record<string, string> = {
  'MET.NO': 'MET Norway',
  'STATENS VEGVESEN': 'Statens vegvesen',
  NVE: 'NVE',
  'BANE NOR': 'Bane NOR',
  'NORGES VASSDRAGS- OG ENERGIDIREKTORAT': 'NVE',
};
const tidyOwner = (s: string) => OWNERS[s.toUpperCase()] ?? tidyName(s);

const polygon = (b: BBox) =>
  `POLYGON((${b.west} ${b.south}, ${b.east} ${b.south}, ${b.east} ${b.north}, ${b.west} ${b.north}, ${b.west} ${b.south}))`;
const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export class FrostAdapter implements StationSource {
  readonly id = 'frost';
  constructor(
    private clientId: string,
    private base = BASE,
  ) {}

  private async get<T>(path: string, params: Record<string, string>): Promise<T[]> {
    const url = `${this.base}${path}?${new URLSearchParams(params)}`;
    try {
      const r = await getJson<{ data?: T[] }>(url, {
        headers: { Authorization: `Basic ${btoa(`${this.clientId}:`)}` },
      });
      return r.data ?? [];
    } catch (e) {
      // Frost says "no data" with 404 (nothing found) or 412 (no time series match): not an error for us.
      if (e instanceof HttpError && (e.status === 404 || e.status === 412)) return [];
      throw e;
    }
  }

  async stations(bbox: BBox): Promise<Station[]> {
    const now = new Date(),
      dayAgo = new Date(now.getTime() - 86400e3);
    const [sources, series] = await Promise.all([
      this.get<FrostSource>('/sources/v0.jsonld', { types: 'SensorSystem', geometry: polygon(bbox), validtime: 'now' }),
      this.get<FrostSeries>('/observations/availableTimeSeries/v0.jsonld', {
        elements: Object.values(ELEMENTS).join(','),
        referencetime: `${iso(dayAgo)}/${iso(now)}`,
      }),
    ]);
    return stationsFrom(sources, series);
  }

  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const out: StationHours = {};
    for (let i = 0; i < stationIds.length; i += BATCH) {
      const items = await this.get<FrostItem>('/observations/v0.jsonld', {
        sources: stationIds.slice(i, i + BATCH).join(','),
        elements: Object.values(ELEMENTS).join(','),
        referencetime: `${iso(from)}/${iso(to)}`,
        qualities: '0,1,2,3,4',
      });
      Object.assign(out, hoursFromObservations(items));
    }
    return out;
  }
}
