// SLF's IMIS stations: about 200 automatic stations high in the Swiss Alps (1 250–3 350 m), open data (CC BY 4.0,
// credit SLF), from SLF's measurement API:
//
//   https://measurement-api.slf.ch/public/api/imis/stations                    the stations
//   https://measurement-api.slf.ch/public/api/imis/measurements                the last day of every station, half-hourly
//   https://measurement-api.slf.ch/public/api/imis/measurements-precipitation  the same, precipitation every 10 minutes
//
// Snow stations (SNOW_FLAT, SNOW_SLOPE, FLOWCAPT) stand on a flat study plot and measure snow depth, temperature,
// humidity and wind there; wind stations (WIND) stand on ridges and summits, for the wind that moves the snow. Values
// carry the end of their period (the 15:30 row is 15:00–15:30). Units are ours already: cm, °C, %, m/s, degrees, mm.
// A round is two calls for all stations (3–4 MB).
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { getJson } from '../common/http';

const BASE = 'https://measurement-api.slf.ch/public/api/imis';

export type ImisStation = {
  code: string;
  label: string;
  lon: number;
  lat: number;
  elevation: number;
  country_code: string;
  type: string;
};
export type ImisMeasurement = {
  station_code: string;
  measure_date: string;
  HS?: number | null;
  TA_30MIN_MEAN?: number | null;
  RH_30MIN_MEAN?: number | null;
  VW_30MIN_MEAN?: number | null;
  VW_30MIN_MAX?: number | null;
  DW_30MIN_MEAN?: number | null;
};
export type ImisPrecipitation = { station_code: string; measure_date: string; RR_10MIN_SUM?: number | null };

/** What each kind of station measures, of our elements. */
const ELEMENTS: Record<string, StationElement[]> = {
  WIND: ['temperature', 'windSpeed', 'windGust', 'windDirection', 'humidity'],
  SNOW: ['temperature', 'windSpeed', 'windGust', 'windDirection', 'humidity', 'snowDepth'],
};
const KIND_NAME: Record<string, string> = {
  WIND: 'wind station',
  SNOW_FLAT: 'snow station',
  SNOW_SLOPE: 'snow station on a slope',
  FLOWCAPT: 'snow station with drift sensor',
};

export function stationsFromImis(list: ImisStation[], bbox: BBox, withPrecipitation = new Set<string>()): Station[] {
  return list.flatMap((s) => {
    if (!(s.lat >= bbox.south && s.lat <= bbox.north && s.lon >= bbox.west && s.lon <= bbox.east)) return [];
    const elements = [...ELEMENTS[s.type === 'WIND' ? 'WIND' : 'SNOW']];
    if (withPrecipitation.has(s.code)) elements.push('precipitation');
    return [
      {
        id: `IMIS:${s.code}`,
        name: `${s.label} (SLF ${KIND_NAME[s.type] ?? 'station'})`,
        position: { lat: s.lat, lon: s.lon },
        // The name says which kind: a wind station's wind is the ridge's, a snow station's the study plot's. No exposure
        // rating: SLF gives none (ours is WMO's siting class).
        elevation: s.elevation,
        owners: ['SLF'],
        elements,
        source: 'SLF (IMIS)',
      },
    ];
  });
}

const HOUR = 3600e3;
const ceilHour = (t: number) => Math.ceil(t / HOUR) * HOUR;
const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Half-hourly rows (and 10-minute precipitation) as hours: the hour ending at T is the periods ending in (T − 1 h, T].
 * Means for temperature, humidity and wind (direction as a vector mean), the highest gust, snow depth at T, the sum of
 * precipitation when all six 10-minute periods are in. Inside the span only.
 */
export function hoursFromImis(
  rows: ImisMeasurement[],
  precip: ImisPrecipitation[] = [],
  from = -Infinity,
  to = Infinity,
): StationHours {
  type Acc = {
    t: number[];
    rh: number[];
    u: number[];
    v: number[];
    speed: number[];
    gust: number[];
    hs?: number;
    rr: number[];
  };
  const acc = new Map<string, Map<number, Acc>>();
  const at = (code: string, t: number) => {
    let s = acc.get(code);
    if (!s) acc.set(code, (s = new Map()));
    let a = s.get(t);
    if (!a) s.set(t, (a = { t: [], rh: [], u: [], v: [], speed: [], gust: [], rr: [] }));
    return a;
  };
  for (const r of rows) {
    const end = Date.parse(r.measure_date),
      hour = ceilHour(end);
    if (!Number.isFinite(end) || hour < from || hour > to) continue;
    const a = at(r.station_code, hour);
    if (finite(r.TA_30MIN_MEAN)) a.t.push(r.TA_30MIN_MEAN);
    if (finite(r.RH_30MIN_MEAN)) a.rh.push(r.RH_30MIN_MEAN);
    if (finite(r.VW_30MIN_MEAN) && r.VW_30MIN_MEAN >= 0) {
      a.speed.push(r.VW_30MIN_MEAN);
      if (finite(r.DW_30MIN_MEAN) && r.VW_30MIN_MEAN > 0) {
        const d = (r.DW_30MIN_MEAN * Math.PI) / 180;
        a.u.push(r.VW_30MIN_MEAN * Math.sin(d));
        a.v.push(r.VW_30MIN_MEAN * Math.cos(d));
      }
    }
    if (finite(r.VW_30MIN_MAX) && r.VW_30MIN_MAX >= 0) a.gust.push(r.VW_30MIN_MAX);
    if (end === hour && finite(r.HS) && r.HS >= 0) a.hs = r.HS;
  }
  for (const p of precip) {
    const end = Date.parse(p.measure_date),
      hour = ceilHour(end);
    if (!Number.isFinite(end) || hour < from || hour > to || !finite(p.RR_10MIN_SUM)) continue;
    at(p.station_code, hour).rr.push(Math.max(0, p.RR_10MIN_SUM));
  }
  const out: StationHours = {};
  for (const [code, hours] of acc) {
    const list = [...hours]
      .sort((a, b) => a[0] - b[0])
      .flatMap(([t, a]) => {
        const values: StationValues = {};
        if (a.t.length) values.temperature = Math.round(mean(a.t) * 10) / 10;
        if (a.rh.length) values.humidity = Math.round(mean(a.rh));
        if (a.speed.length) values.windSpeed = Math.round(mean(a.speed) * 10) / 10;
        if (a.gust.length) values.windGust = Math.round(Math.max(...a.gust) * 10) / 10;
        // No direction in calm air: the vector mean of near-zero winds says nothing.
        if (a.u.length && (values.windSpeed ?? 0) >= 0.5)
          values.windDirection = Math.round(((Math.atan2(mean(a.u), mean(a.v)) * 180) / Math.PI + 360) % 360);
        if (a.hs !== undefined) values.snowDepth = Math.round(a.hs);
        if (a.rr.length === 6) values.precipitation = Math.round(a.rr.reduce((x, y) => x + y, 0) * 10) / 10;
        return Object.keys(values).length ? [{ time: new Date(t).toISOString(), values }] : [];
      });
    if (list.length) out[`IMIS:${code}`] = list;
  }
  return out;
}

export class ImisAdapter implements StationSource {
  readonly id = 'imis';
  constructor(private base = BASE) {}

  async stations(bbox: BBox): Promise<Station[]> {
    const [list, precip] = await Promise.all([
      getJson<ImisStation[]>(`${this.base}/stations`),
      getJson<ImisPrecipitation[]>(`${this.base}/measurements-precipitation`).catch(() => []),
    ]);
    return stationsFromImis(list, bbox, new Set(precip.map((p) => p.station_code)));
  }

  /** The last day of all stations (the API's span); a span that ended before it gets nothing. */
  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const mine = new Set(stationIds.filter((s) => s.startsWith('IMIS:')));
    if (!mine.size || to.getTime() < Date.now() - 26 * HOUR) return {};
    const [rows, precip] = await Promise.all([
      getJson<ImisMeasurement[]>(`${this.base}/measurements`),
      getJson<ImisPrecipitation[]>(`${this.base}/measurements-precipitation`),
    ]);
    const all = hoursFromImis(rows, precip, from.getTime(), to.getTime());
    return Object.fromEntries(Object.entries(all).filter(([id]) => mine.has(id)));
  }
}
