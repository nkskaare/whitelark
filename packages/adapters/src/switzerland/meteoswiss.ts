// MeteoSwiss's automatic weather stations (SwissMetNet) as open data (CC BY 4.0, credit MeteoSwiss), from the federal
// geodata service:
//
//   https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_meta_stations.csv        the stations (Latin-1)
//   https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_meta_datainventory.csv   what each station measures
//   https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/<abbr>/ogd-smn_<abbr>_h_now.csv   one station, the last day, hourly
//
// Semicolon-separated CSV. Times are UTC, "dd.mm.yyyy HH:MM", and an hour's value is labelled with the hour's end
// (the 19:00 row is in at 19:28 and doesn't change: 18–19 UTC). One file per station, so a round is one call per
// station (about 160), all small static files. Older days than the last one are not filled in.
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { HttpError, getText } from '../common/http';

const BASE = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn';

/** MeteoSwiss's parameter short names for our elements, all hourly, already in our units. */
export const PARAMETERS: Partial<Record<StationElement, string>> = {
  temperature: 'tre200h0', // 2 m, hourly mean, °C
  windSpeed: 'fkl010h0', // 10 m, hourly mean, m/s
  windDirection: 'dkl010h0', // hourly mean, degrees
  windGust: 'fkl010h1', // one-second gust, hourly maximum, m/s
  precipitation: 'rre150h0', // hourly total, mm
  humidity: 'ure200h0', // 2 m, hourly mean, %
  snowDepth: 'htoauths', // automatic, on the hour, cm
};
const ELEMENT_OF = new Map(Object.entries(PARAMETERS).map(([e, p]) => [p!, e as StationElement]));

/** Rows of a semicolon-separated file as objects keyed by the header. */
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = lines[0].split(';');
  return lines.slice(1).map((l) => {
    const cells = l.split(';');
    return Object.fromEntries(head.map((h, k) => [h, (cells[k] ?? '').trim()]));
  });
}

/** "10.12.2026 19:00" (UTC) → ISO. */
export function isoTime(s: string): string | undefined {
  const m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00.000Z` : undefined;
}

/** The stations inside the box, each with the elements it measures now (inventory rows with no end date). */
export function stationsFromMeteoSwiss(stationsCsv: string, inventoryCsv: string, bbox: BBox): Station[] {
  const measures = new Map<string, StationElement[]>();
  for (const r of parseCsv(inventoryCsv)) {
    const el = ELEMENT_OF.get(r.parameter_shortname);
    if (!el || r.data_till) continue;
    const list = measures.get(r.station_abbr) ?? [];
    if (!list.includes(el)) list.push(el);
    measures.set(r.station_abbr, list);
  }
  return parseCsv(stationsCsv).flatMap((r) => {
    const lat = Number(r.station_coordinates_wgs84_lat),
      lon = Number(r.station_coordinates_wgs84_lon);
    const elements = measures.get(r.station_abbr) ?? [];
    if (!elements.length || !(lat >= bbox.south && lat <= bbox.north && lon >= bbox.west && lon <= bbox.east))
      return [];
    return [
      {
        id: `MCH:${r.station_abbr}`,
        name: r.station_name,
        position: { lat, lon },
        elevation: Number(r.station_height_masl) || NaN,
        owners: (r.station_dataowner || 'MeteoSwiss')
          .split(',')
          .map((o) => (o.trim() === 'MeteoSchweiz' ? 'MeteoSwiss' : o.trim())),
        elements,
        source: 'MeteoSwiss',
        url: r.station_url_en || undefined,
      },
    ];
  });
}

/** One station's hourly file as hours, inside the span. Amounts and depths never below zero. */
export function hoursFromMeteoSwiss(
  csv: string,
  from = -Infinity,
  to = Infinity,
): { time: string; values: StationValues }[] {
  return parseCsv(csv).flatMap((r) => {
    const time = isoTime(r.reference_timestamp);
    const t = time ? Date.parse(time) : NaN;
    if (!time || t < from || t > to) return [];
    const values: StationValues = {};
    for (const [p, el] of ELEMENT_OF) {
      const raw = r[p];
      if (raw === undefined || raw === '') continue;
      const v = Number(raw);
      if (!Number.isFinite(v)) continue;
      values[el] = el === 'precipitation' || el === 'snowDepth' ? Math.max(0, v) : v;
    }
    return Object.keys(values).length ? [{ time, values }] : [];
  });
}

export class MeteoSwissAdapter implements StationSource {
  readonly id = 'meteoswiss';
  constructor(
    private base = BASE,
    private concurrency = 6,
  ) {}

  async stations(bbox: BBox): Promise<Station[]> {
    const [stations, inventory] = await Promise.all([
      getText(`${this.base}/ogd-smn_meta_stations.csv`, {}, 2, 'latin1'),
      getText(`${this.base}/ogd-smn_meta_datainventory.csv`, {}, 2, 'latin1'),
    ]);
    return stationsFromMeteoSwiss(stations, inventory, bbox);
  }

  /** The last day of each station asked for; a span that ended before it gets nothing. */
  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const mine = stationIds.filter((s) => s.startsWith('MCH:'));
    if (!mine.length || to.getTime() < Date.now() - 26 * 3600e3) return {};
    const out: StationHours = {};
    let next = 0;
    const work = async () => {
      while (next < mine.length) {
        const id = mine[next++],
          abbr = id.slice(4).toLowerCase();
        try {
          const csv = await getText(`${this.base}/${abbr}/ogd-smn_${abbr}_h_now.csv`);
          const hs = hoursFromMeteoSwiss(csv, from.getTime(), to.getTime());
          if (hs.length) out[id] = hs;
        } catch (e) {
          if (!(e instanceof HttpError && e.status === 404)) throw e; // a station without a file today: skipped
        }
      }
    };
    await Promise.all(Array.from({ length: this.concurrency }, work));
    return out;
  }
}
