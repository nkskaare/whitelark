// SMHI's open observations (opendata-download-metobs.smhi.se): Sweden's weather stations. Open, no key; CC BY 4.0,
// credit SMHI. Each element is a "parameter" with its own station list:
//
//   /api/version/1.0/parameter/<p>.json                                         the stations that measure it
//   /api/version/1.0/parameter/<p>/station-set/all/period/latest-hour/data.json  the latest hour, every station
//   /api/version/1.0/parameter/<p>/station/<id>/period/latest-day/data.json      the last day, one station
//
// The latest hour of all stations is one call per element, so each round of the service (every 20 minutes) keeps
// the hours coming; older days are not filled in (that would be one call per station and element). Snow depth is
// measured once a day (06 UTC) and has no all-stations call: it is fetched once a day, one call per station.
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { HttpError, getJson } from '../common/http';

const BASE = 'https://opendata-download-metobs.smhi.se/api/version/1.0';

/** SMHI's parameters for our elements: the hourly ones, and snow depth (daily, in metres). */
export const HOURLY: Partial<Record<StationElement, number>> = {
  temperature: 1, // air temperature, on the hour
  windSpeed: 4, // 10-minute mean, on the hour
  windDirection: 3, // 10-minute mean, on the hour
  windGust: 21, // strongest gust in the hour
  precipitation: 7, // sum over the hour
  humidity: 6, // relative humidity, on the hour
};
export const SNOW_DEPTH = 8;
const ELEMENT_OF = new Map<number, StationElement>([
  ...Object.entries(HOURLY).map(([e, p]) => [p!, e as StationElement] as const),
  [SNOW_DEPTH, 'snowDepth'],
]);

/** SMHI's quality codes: G checked and approved, Y suspect or aggregated (kept), others not trusted. */
const TRUSTED = new Set(['G', 'Y']);
const LATE = 2 * 3600e3;

export type SmhiStationList = {
  key: string;
  station: {
    key: string;
    name: string;
    owner?: string;
    latitude: number;
    longitude: number;
    height?: number;
    active?: boolean;
  }[];
};
export type SmhiData = {
  parameter?: { key: string; unit?: string };
  station: { key: string; value?: { date: number; value: string; quality?: string }[] | null }[];
};

/** One station's data (the latest-day call): its values at the top level. */
export type SmhiStationData = {
  parameter?: SmhiData['parameter'];
  station?: { key: string };
  value?: SmhiData['station'][number]['value'];
};
/** As the all-stations shape, so one reader does both. */
export const fromStationData = (d: SmhiStationData, key: string): SmhiData => ({
  parameter: d.parameter,
  station: [{ key, value: d.value }],
});

/** The stations of several parameters as ours: active ones inside the box, each with the elements it measures. */
export function stationsFromSmhi(lists: SmhiStationList[], bbox: BBox): Station[] {
  const byId = new Map<string, Station>();
  for (const list of lists) {
    const el = ELEMENT_OF.get(Number(list.key));
    if (!el) continue;
    for (const s of list.station) {
      const { latitude: lat, longitude: lon } = s;
      if (!s.active || lat < bbox.south || lat > bbox.north || lon < bbox.west || lon > bbox.east) continue;
      const id = `SMHI:${s.key}`;
      const st = byId.get(id) ?? {
        id,
        name: s.name.trim(),
        position: { lat, lon },
        elevation: s.height ?? NaN,
        owners: [s.owner?.trim() || 'SMHI'],
        elements: [],
        source: 'SMHI',
      };
      if (!st.elements.includes(el)) st.elements.push(el);
      byId.set(id, st);
    }
  }
  return [...byId.values()];
}

/** Into our units: snow depth from metres to cm; amounts and depths never below zero. */
function value(el: StationElement, raw: string, unit = ''): number | undefined {
  const v = Number(raw);
  if (raw === '' || !Number.isFinite(v)) return undefined;
  if (el === 'snowDepth') return Math.max(0, /^m/i.test(unit) || unit === '' ? v * 100 : v);
  if (el === 'precipitation') return Math.max(0, v);
  return v;
}

/** Data of several parameters as hours per station (the hour ending at the value's time), trusted values only. */
export function hoursFromSmhi(sets: SmhiData[], wanted?: Set<string>, from = -Infinity, to = Infinity): StationHours {
  const acc = new Map<string, Map<string, StationValues>>();
  for (const set of sets) {
    const el = ELEMENT_OF.get(Number(set.parameter?.key));
    if (!el) continue;
    for (const s of set.station) {
      const id = `SMHI:${s.key}`;
      if (wanted && !wanted.has(id)) continue;
      for (const o of s.value ?? []) {
        if (!TRUSTED.has(o.quality ?? 'G') || o.date < from || o.date > to) continue;
        const v = value(el, o.value, set.parameter?.unit);
        if (v === undefined) continue;
        const hours = acc.get(id) ?? new Map<string, StationValues>();
        acc.set(id, hours);
        const time = new Date(o.date).toISOString();
        hours.set(time, { ...hours.get(time), [el]: v });
      }
    }
  }
  const out: StationHours = {};
  for (const [id, hours] of acc)
    out[id] = [...hours].sort(([a], [b]) => a.localeCompare(b)).map(([time, values]) => ({ time, values }));
  return out;
}

/** Hours of two sources together: values of the same station and hour merged. */
function mergeHours(a: StationHours, b: StationHours): StationHours {
  const out: StationHours = { ...a };
  for (const [id, hs] of Object.entries(b)) {
    const m = new Map((out[id] ?? []).map((h) => [h.time, h.values]));
    for (const h of hs) m.set(h.time, { ...m.get(h.time), ...h.values });
    out[id] = [...m].sort(([x], [y]) => x.localeCompare(y)).map(([time, values]) => ({ time, values }));
  }
  return out;
}

export class SmhiAdapter implements StationSource {
  readonly id = 'smhi';
  /** The UTC day snow depth was last fetched for, and the stations that measure it. */
  private snowDay?: string;
  private snowStations?: Set<string>;

  constructor(
    private base = BASE,
    private concurrency = 4,
  ) {}

  private get<T>(path: string) {
    return getJson<T>(`${this.base}${path}`);
  }

  async stations(bbox: BBox): Promise<Station[]> {
    const params = [...Object.values(HOURLY), SNOW_DEPTH];
    const lists = await Promise.all(params.map((p) => this.get<SmhiStationList>(`/parameter/${p}.json`)));
    const out = stationsFromSmhi(lists, bbox);
    this.snowStations = new Set(out.filter((s) => s.elements.includes('snowDepth')).map((s) => s.id));
    return out;
  }

  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const mine = new Set(stationIds.filter((s) => s.startsWith('SMHI:')));
    // Only the latest hour exists for all stations at once: a span that ended a while ago gets nothing.
    if (!mine.size || to.getTime() < Date.now() - LATE) return {};
    const sets = await Promise.all(
      Object.values(HOURLY).map((p) =>
        this.get<SmhiData>(`/parameter/${p}/station-set/all/period/latest-hour/data.json`),
      ),
    );
    let out = hoursFromSmhi(sets, mine, from.getTime(), to.getTime());

    // Snow depth: once a UTC day, after the 06 UTC reading is in.
    const now = new Date(),
      day = now.toISOString().slice(0, 10);
    if (this.snowDay !== day && now.getUTCHours() >= 8) {
      this.snowDay = day;
      if (!this.snowStations) {
        const list = await this.get<SmhiStationList>(`/parameter/${SNOW_DEPTH}.json`);
        this.snowStations = new Set(list.station.filter((s) => s.active).map((s) => `SMHI:${s.key}`));
      }
      const ids = [...mine].filter((id) => this.snowStations!.has(id));
      const sets: SmhiData[] = [];
      for (let i = 0; i < ids.length; i += this.concurrency) {
        sets.push(
          ...(await Promise.all(
            ids.slice(i, i + this.concurrency).map((id) =>
              this.get<SmhiStationData>(`/parameter/${SNOW_DEPTH}/station/${id.slice(5)}/period/latest-day/data.json`)
                .then((d) => fromStationData(d, id.slice(5)))
                .catch((e): SmhiData => {
                  if (e instanceof HttpError && e.status === 404) return { station: [] };
                  throw e;
                }),
            ),
          )),
        );
      }
      out = mergeHours(out, hoursFromSmhi(sets, mine));
    }
    return out;
  }
}
