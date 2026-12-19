// NVE's HydAPI (hydapi.nve.no): NVE's hydrology stations. For us, the ones that measure snow: snow depth and the
// water in the snowpack (snow pillows), with air temperature and precipitation where the station has them. A free key
// (an e-mail at hydapi.nve.no/Users), sent as the X-API-Key header, kept on the server. NLOD; credit NVE.
//
//   /api/v1/Parameters    parameter ids and names (we pick ours by their English names, so ids need not be known)
//   /api/v1/Stations      stations with their series (parameter, resolutions)
//   /api/v1/Observations  values: StationId and Parameter as comma lists, ResolutionTime=60, ReferenceTime=from/to
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { HttpError, getJson } from '../common/http';

const BASE = 'https://hydapi.nve.no/api/v1';

/** Our elements, found among NVE's parameters by their English names (lower case, first match wins). */
const NAMES: [StationElement, RegExp][] = [
  ['snowDepth', /^snow depth/],
  ['snowWater', /^snow water equivalent|^swe\b/],
  ['temperature', /^air temperature/],
  ['precipitation', /^precipitation/],
];
/** Only stations that measure snow: NVE's others (water level, discharge) say nothing about the mountains. */
const SNOW: StationElement[] = ['snowDepth', 'snowWater'];
/** NVE's corrections that mean "not measured": computed from statistics, from another station, or broken. */
const NOT_MEASURED = new Set([13, 14, 15, 16]);
const BATCH = 20;

type NveParameter = { parameter: number; parameterName?: string; parameterNameEng?: string; unit?: string };
type NveStation = {
  stationId: string;
  stationName?: string;
  latitude?: number;
  longitude?: number;
  masl?: number;
  owner?: string;
  stationStatusName?: string;
  seriesList?: { parameter: number; resolutionList?: { resTime: number; dataToTime?: string | null }[] }[];
};
type NveSeries = {
  stationId: string;
  parameter: number;
  unit?: string;
  observations?: { time: string; value: number | null; correction?: number; quality?: number }[];
};

/** NVE's parameter ids for our elements, from the Parameters list. */
export function parameterIds(params: NveParameter[]): Partial<Record<StationElement, number>> {
  const out: Partial<Record<StationElement, number>> = {};
  for (const [el, re] of NAMES) {
    const p = params.find((x) => re.test((x.parameterNameEng ?? '').toLowerCase().trim()));
    if (p) out[el] = p.parameter;
  }
  return out;
}

/** NVE stations as ours: active ones that measure snow hourly, inside the box. */
export function stationsFromNve(
  stations: NveStation[],
  ids: Partial<Record<StationElement, number>>,
  bbox: BBox,
): Station[] {
  const byId = new Map(Object.entries(ids).map(([el, id]) => [id, el as StationElement]));
  const out: Station[] = [];
  for (const s of stations) {
    const lat = s.latitude,
      lon = s.longitude;
    if (lat == null || lon == null || lat < bbox.south || lat > bbox.north || lon < bbox.west || lon > bbox.east)
      continue;
    if (s.stationStatusName && !/^aktiv/i.test(s.stationStatusName)) continue;
    const els = new Set<StationElement>();
    for (const se of s.seriesList ?? []) {
      const el = byId.get(se.parameter);
      if (el && (se.resolutionList ?? []).some((r) => r.resTime === 60)) els.add(el);
    }
    if (!SNOW.some((e) => els.has(e))) continue;
    out.push({
      id: `NVE:${s.stationId}`,
      name: s.stationName?.trim() || s.stationId,
      position: { lat, lon },
      elevation: s.masl ?? NaN,
      owners: [s.owner?.trim() || 'NVE'],
      elements: [...els],
      source: 'NVE (HydAPI)',
    });
  }
  return out;
}

/** Units into ours: snow depth in cm (NVE gives cm; metres if the unit says m), snow water in mm. */
function value(el: StationElement, v: number, unit = ''): number | undefined {
  if (!Number.isFinite(v)) return undefined;
  const u = unit.toLowerCase();
  if (el === 'snowDepth') return Math.max(0, u === 'm' ? v * 100 : v);
  if (el === 'snowWater') return Math.max(0, u === 'm' ? v * 1000 : v);
  if (el === 'precipitation') return Math.max(0, v);
  return v;
}

/** NVE's hourly series as hours per station; values NVE marks as computed rather than measured are left out. */
export function hoursFromNve(series: NveSeries[], ids: Partial<Record<StationElement, number>>): StationHours {
  const byId = new Map(Object.entries(ids).map(([el, id]) => [id, el as StationElement]));
  const acc = new Map<string, Map<string, StationValues>>();
  for (const s of series) {
    const el = byId.get(s.parameter);
    if (!el) continue;
    const id = `NVE:${s.stationId}`,
      hours = acc.get(id) ?? new Map<string, StationValues>();
    acc.set(id, hours);
    for (const o of s.observations ?? []) {
      if (o.value == null || NOT_MEASURED.has(o.correction ?? 0)) continue;
      const v = value(el, o.value, s.unit);
      if (v === undefined) continue;
      const time = new Date(Date.parse(o.time)).toISOString();
      hours.set(time, { ...hours.get(time), [el]: v });
    }
  }
  const out: StationHours = {};
  for (const [id, hours] of acc)
    if (hours.size)
      out[id] = [...hours].sort(([a], [b]) => a.localeCompare(b)).map(([time, values]) => ({ time, values }));
  return out;
}

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export class HydApiAdapter implements StationSource {
  readonly id = 'nve';
  private ids?: Partial<Record<StationElement, number>>;
  constructor(
    private apiKey: string,
    private base = BASE,
  ) {}

  private async get<T>(path: string, params: Record<string, string> = {}): Promise<T[]> {
    const q = new URLSearchParams(params).toString();
    try {
      const r = await getJson<{ data?: T[] }>(`${this.base}${path}${q ? `?${q}` : ''}`, {
        headers: { 'X-API-Key': this.apiKey },
      });
      return r.data ?? [];
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return [];
      throw e;
    }
  }

  private async parameters() {
    return (this.ids ??= parameterIds(await this.get<NveParameter>('/Parameters')));
  }

  async stations(bbox: BBox): Promise<Station[]> {
    const ids = await this.parameters();
    // "Active" is required; the docs show it as OnlyActive, the API description as a number.
    const list = await this.get<NveStation>('/Stations', { Active: 'OnlyActive' }).catch(() =>
      this.get<NveStation>('/Stations', { Active: '1' }),
    );
    return stationsFromNve(list, ids, bbox);
  }

  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const ids = await this.parameters();
    const params = Object.values(ids).join(',');
    const out: StationHours = {};
    const nve = stationIds.filter((s) => s.startsWith('NVE:')).map((s) => s.slice(4));
    for (let i = 0; i < nve.length; i += BATCH) {
      const series = await this.get<NveSeries>('/Observations', {
        StationId: nve.slice(i, i + BATCH).join(','),
        Parameter: params,
        ResolutionTime: '60',
        ReferenceTime: `${iso(from)}/${iso(to)}`,
      });
      Object.assign(out, hoursFromNve(series, ids));
    }
    return out;
  }
}
