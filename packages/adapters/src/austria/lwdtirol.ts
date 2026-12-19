// The stations of Tirol's avalanche warning service (LWD Tirol) and hydrology office (HD Tirol): about 220 stations,
// many high in the mountains, as one open-government GeoJSON (Land Tirol, CC BY 4.0):
//
//   https://wiski.tirol.gv.at/lawine/produkte/ogd.geojson
//
// A snapshot: each station's latest values with their time (`date`, mostly the full hour). No series behind it, so
// the hours build up round by round; past days stay empty. Times carry their zone (+01:00). Wind stations stand on ridges and summits, snow stations
// below them, often in pairs sharing a `plot` name (Hafelekar ISEE1, Seegrube ISEE2): ids from `LWD-Nummer`, `plot`
// where there is none. Wind in km/h (to m/s here); temperature °C, humidity %, snow depth cm.
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { getJson } from '../common/http';

const OGD = 'https://wiski.tirol.gv.at/lawine/produkte/ogd.geojson';

export type TirolFeature = {
  geometry: { coordinates: [number, number, number?] };
  properties: Record<string, string | number | null | undefined> & {
    name: string;
    plot: string;
    operator: string;
    date?: string;
  };
};
export type TirolOgd = { features: TirolFeature[] };

/** OGD keys → our elements, with the factor to our unit. */
const KEYS: [string, StationElement, number][] = [
  ['LT', 'temperature', 1],
  ['RH', 'humidity', 1],
  ['WG', 'windSpeed', 1 / 3.6],
  ['WG_BOE', 'windGust', 1 / 3.6],
  ['WR', 'windDirection', 1],
  ['HS', 'snowDepth', 1],
];

const idOf = (p: TirolFeature['properties']) => `LWDT:${p['LWD-Nummer'] ?? p.plot}`;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function stationsFromTirol(doc: TirolOgd, bbox: BBox): Station[] {
  return doc.features.flatMap((f) => {
    const [lon, lat, elevation] = f.geometry.coordinates,
      p = f.properties;
    if (!(lat >= bbox.south && lat <= bbox.north && lon >= bbox.west && lon <= bbox.east)) return [];
    const elements = KEYS.filter(([k]) => num(p[k])).map(([, e]) => e);
    if (!elements.length) return [];
    return [
      {
        id: idOf(p),
        name: String(p.name),
        position: { lat, lon },
        elevation: elevation ?? NaN,
        owners: String(p.operator).split('/'),
        elements,
        source: 'LWD Tirol',
      },
    ];
  });
}

const HOUR = 3600e3;

/** Each station's snapshot as its nearest hour (12:50 and 13:10 → 13:00), if that hour is in the span. */
export function hoursFromTirol(doc: TirolOgd, from = -Infinity, to = Infinity): StationHours {
  const out: StationHours = {};
  for (const f of doc.features) {
    const p = f.properties,
      t = Date.parse(String(p.date ?? ''));
    if (!Number.isFinite(t)) continue;
    const hour = Math.round(t / HOUR) * HOUR;
    if (hour < from || hour > to) continue;
    const values: StationValues = {};
    for (const [k, e, factor] of KEYS) {
      const v = p[k];
      if (num(v) && !(e !== 'temperature' && v < 0)) values[e] = Math.round(v * factor * 10) / 10;
    }
    if (values.windDirection != null) values.windDirection = Math.round(values.windDirection);
    if (values.snowDepth != null) values.snowDepth = Math.round(values.snowDepth);
    if (values.humidity != null) values.humidity = Math.min(100, Math.round(values.humidity));
    if (Object.keys(values).length) out[idOf(p)] = [{ time: new Date(hour).toISOString(), values }];
  }
  return out;
}

export class LwdTirolAdapter implements StationSource {
  readonly id = 'lwd-tirol';
  constructor(private url = OGD) {}

  async stations(bbox: BBox): Promise<Station[]> {
    return stationsFromTirol(await getJson<TirolOgd>(this.url), bbox);
  }

  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const mine = new Set(stationIds.filter((s) => s.startsWith('LWDT:')));
    if (!mine.size || to.getTime() < Date.now() - 3 * HOUR) return {};
    const all = hoursFromTirol(await getJson<TirolOgd>(this.url), from.getTime(), to.getTime());
    return Object.fromEntries(Object.entries(all).filter(([id]) => mine.has(id)));
  }
}
