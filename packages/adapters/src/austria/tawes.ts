// GeoSphere Austria's TAWES stations: about 285 automatic weather stations across Austria, up to 3 437 m, open data
// (CC BY 4.0, credit GeoSphere Austria), from GeoSphere's Data Hub:
//
//   https://dataset.api.hub.geosphere.at/v1/station/historical/tawes-v1-10min/metadata   the stations and parameters
//   https://dataset.api.hub.geosphere.at/v1/station/historical/tawes-v1-10min?parameters=…&station_ids=…&start=…&end=…
//
// The "historical" set reaches to the last 10 minutes and three months back, so one call gives every station's last
// hours (about 3 s for 3 hours, 10 s for a day). Values every 10 minutes, each for the 10 minutes ending at its time
// (precipitation says so: "der letzten 10 Minuten"). Units are ours already: °C, %, m/s, degrees, mm, cm. Snow depth
// at about 115 stations.
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { getJson } from '../common/http';

const BASE = 'https://dataset.api.hub.geosphere.at/v1/station/historical/tawes-v1-10min';

/** TAWES parameters → our elements. */
const PARAMS: Record<string, StationElement> = {
  TL: 'temperature',
  RF: 'humidity',
  FF: 'windSpeed',
  FFX: 'windGust',
  DD: 'windDirection',
  RR: 'precipitation',
  SCHNEE: 'snowDepth',
};

export type TawesStation = {
  id: string;
  name: string;
  state?: string;
  lat: number;
  lon: number;
  altitude: number;
  is_active: boolean;
};
export type TawesMetadata = { stations: TawesStation[] };
export type TawesData = {
  timestamps: string[];
  features: { properties: { station: string; parameters: Record<string, { data: (number | null)[] }> } }[];
};

/** GeoSphere writes names in capitals (ST. ANTON/ARLBERG): as a name is usually written. */
const nameCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s/.\-(])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());

/** Active stations in the box; their elements are those with a value in `recent` (the last hours), else all. */
export function stationsFromTawes(meta: TawesMetadata, bbox: BBox, recent?: TawesData): Station[] {
  const has = new Map<string, StationElement[]>();
  for (const f of recent?.features ?? []) {
    has.set(
      f.properties.station,
      Object.entries(f.properties.parameters)
        .filter(([p, v]) => PARAMS[p] && v.data.some((x) => x != null))
        .map(([p]) => PARAMS[p]),
    );
  }
  return meta.stations.flatMap((s) => {
    if (!s.is_active || !(s.lat >= bbox.south && s.lat <= bbox.north && s.lon >= bbox.west && s.lon <= bbox.east))
      return [];
    const elements = recent ? (has.get(s.id) ?? []) : Object.values(PARAMS);
    if (!elements.length) return [];
    return [
      {
        id: `TAWES:${s.id}`,
        name: nameCase(s.name),
        position: { lat: s.lat, lon: s.lon },
        elevation: s.altitude,
        owners: ['GeoSphere Austria'],
        elements,
        source: 'GeoSphere Austria (TAWES)',
      },
    ];
  });
}

const HOUR = 3600e3;
const ceilHour = (t: number) => Math.ceil(t / HOUR) * HOUR;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * 10-minute values as hours: the hour ending at T is the six periods ending in (T − 1 h, T]. Means for temperature,
 * humidity and wind (direction as a vector mean, none in calm air), the highest gust, snow depth at T, precipitation
 * summed when all six periods are in. Inside the span only.
 */
export function hoursFromTawes(doc: TawesData, from = -Infinity, to = Infinity): StationHours {
  const times = doc.timestamps.map((t) => Date.parse(t));
  const out: StationHours = {};
  for (const f of doc.features) {
    const p = f.properties.parameters,
      at = (k: string, i: number) => p[k]?.data[i] ?? null;
    const byHour = new Map<number, number[]>();
    times.forEach((t, i) => {
      const h = ceilHour(t);
      if (Number.isFinite(t) && h >= from && h <= to) byHour.set(h, [...(byHour.get(h) ?? []), i]);
    });
    const list = [...byHour]
      .sort((a, b) => a[0] - b[0])
      .flatMap(([h, idx]) => {
        const vals = (k: string) => idx.map((i) => at(k, i)).filter((v): v is number => v != null);
        const values: StationValues = {};
        const t = vals('TL'),
          rh = vals('RF'),
          ff = vals('FF').filter((v) => v >= 0),
          gust = vals('FFX').filter((v) => v >= 0);
        if (t.length) values.temperature = round(mean(t));
        if (rh.length) values.humidity = Math.round(mean(rh));
        if (ff.length) values.windSpeed = round(mean(ff));
        if (gust.length) values.windGust = round(Math.max(...gust));
        const uv = idx.flatMap((i) => {
          const s = at('FF', i),
            d = at('DD', i);
          return s != null && d != null && s > 0
            ? [[s * Math.sin((d * Math.PI) / 180), s * Math.cos((d * Math.PI) / 180)]]
            : [];
        });
        if (uv.length && (values.windSpeed ?? 0) >= 0.5) {
          values.windDirection = Math.round(
            ((Math.atan2(mean(uv.map((x) => x[0])), mean(uv.map((x) => x[1]))) * 180) / Math.PI + 360) % 360,
          );
        }
        const last = idx.find((i) => times[i] === h);
        const hs = last === undefined ? null : at('SCHNEE', last);
        if (hs != null && hs >= 0) values.snowDepth = Math.round(hs);
        const rr = vals('RR');
        if (rr.length === 6) values.precipitation = round(rr.reduce((a, b) => a + Math.max(0, b), 0));
        return Object.keys(values).length ? [{ time: new Date(h).toISOString(), values }] : [];
      });
    if (list.length) out[`TAWES:${f.properties.station}`] = list;
  }
  return out;
}

/** The Data Hub's time format: minutes, UTC, no zone. */
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16);

export class TawesAdapter implements StationSource {
  readonly id = 'tawes';
  constructor(private base = BASE) {}

  private data(ids: string[], from: number, to: number) {
    const q = `parameters=${Object.keys(PARAMS).join(',')}&station_ids=${ids.join(',')}&start=${stamp(from)}&end=${stamp(to)}&output_format=geojson`;
    return getJson<TawesData>(`${this.base}?${q}`);
  }

  async stations(bbox: BBox): Promise<Station[]> {
    const meta = await getJson<TawesMetadata>(`${this.base}/metadata`);
    const active = meta.stations.filter((s) => s.is_active).map((s) => s.id);
    // What each station measures: what it reported in the last three hours.
    const recent = await this.data(active, Date.now() - 3 * HOUR, Date.now()).catch(() => undefined);
    return stationsFromTawes(meta, bbox, recent);
  }

  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const ids = stationIds.filter((s) => s.startsWith('TAWES:')).map((s) => s.slice(6));
    if (!ids.length) return {};
    // The first hour needs the periods from an hour before it.
    const doc = await this.data(ids, ceilHour(from.getTime()) - HOUR + 10 * 60e3, Math.min(to.getTime(), Date.now()));
    return hoursFromTawes(doc, from.getTime(), to.getTime());
  }
}
