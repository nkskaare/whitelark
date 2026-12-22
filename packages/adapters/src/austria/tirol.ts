// Tirol's place names (Land Tirol, "Orts- und Flurnamen Tirol"), live: a layer of the state's own ArcGIS server. Open,
// no key, CC BY 4.0. Summits, passes, glaciers, valleys, waters, villages and huts, with the municipality and often the
// height. Asked by the Worker for the search field (docs/PLAN-search.md).
//
// Only Tirol (North and East Tyrol): Austria has no official live search for the whole country.
import type { Place, PlaceKind, PlaceQuery, PlaceSearch } from '@whitelark/core';
import { PlaceSearchError, USER_AGENT } from '../common/http';
import { FEW, loosely } from '../common/placeNames';

const BASE = 'https://gis.tirol.gv.at/arcgis/rest/services/Service_Public/ogd_basis/MapServer/2/query';
const COUNT = 100;

export type TirolName = {
  geometry: { coordinates: [number, number] } | null;
  properties: {
    GLOBALID: string;
    NAME: string | null;
    /** The type as a code: `GN`, two letters for what it is, 1 (known widely) to 4 (locally), then a detail. */
    OBJEKT: string | null;
    /** The same in words. */
    OBJEKTART: string | null;
    HOEHE?: number | null;
    GEMNAM?: string | null;
  };
};
/** ArcGIS answers a refused query with 200 and an `error`. */
export type TirolAnswer = { features?: TirolName[]; error?: { code: number; message: string } };

/** The two letters of the code in our words. A type not here (spot heights, names outside Tirol) is left out. */
const KIND: Record<string, PlaceKind> = {
  BG: 'peak',
  PA: 'pass',
  GL: 'glacier',
  TL: 'valley',
  GB: 'area', //  mountain ranges
  GF: 'area', //  ridges, slopes, cirques, gullies: one type for all
  FL: 'area', //  pastures, meadows, woods
  RG: 'area',
  HS: 'lake',
  HF: 'river',
  HO: 'river', // waterfalls and springs
  ZO: 'town',
  SD: 'village',
  BW: 'other', // buildings: huts by their name, below
};
/** Buildings nobody outdoors searches for, by the code's last letter: chapels, offices, monuments, power plants … */
const LEFT_OUT = /^GNBW\d[SOGKHW]$/;
/** A building that is a mountain hut, by its name. */
const HUT = /h(ü|ue)tte|biwak|schutzhaus/i;

/** The type's own word: "Berg lokal bedeutend" → "Berg", "Joch, Scharte - außerhalb Tirol" → "Joch, Scharte". */
const shortType = (type: string) =>
  type.split(
    / (?:lokal|regional|überregional|bedeutend|bedeutsam|bekannt|mittelgroß|kleinräumig|großflächig|-)|:| \(/,
  )[0];

export function placesFromTirol(a: TirolAnswer): Place[] {
  return (a.features ?? []).flatMap((f): Place[] => {
    const p = f.properties,
      code = p.OBJEKT ?? '',
      kind = KIND[code.slice(2, 4)],
      name = p.NAME?.trim();
    if (!name || !kind || !f.geometry || LEFT_OUT.test(code)) return [];
    const [lon, lat] = f.geometry.coordinates;
    return [
      {
        id: `tirol:${p.GLOBALID.replace(/[{}]/g, '')}`,
        name,
        kind: kind === 'other' && HUT.test(name) ? 'hut' : kind,
        sourceKind: shortType(p.OBJEKTART ?? ''),
        at: { lat, lon },
        heightM: p.HOEHE || undefined,
        context: p.GEMNAM ?? undefined,
        source: 'tirol-names',
      },
    ];
  });
}

export class TirolPlaces implements PlaceSearch {
  readonly id = 'tirol-names';
  constructor(private readonly userAgent = USER_AGENT) {}

  async search({ text, signal }: PlaceQuery): Promise<Place[]> {
    // `%` and `_` have a meaning in the filter; a quote is written twice.
    const t = text
      .replace(/[%_\\]/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
    if (!t) return [];
    const ask = async (name: string) => {
      const url = `${BASE}?${new URLSearchParams({
        where: `UPPER(NAME) LIKE UPPER('${name.replace(/['’]/g, "''")}')`,
        outFields: 'GLOBALID,NAME,OBJEKT,OBJEKTART,HOEHE,GEMNAM',
        // By type, summits first (GNBG…): of a common word's many hits those are kept.
        orderByFields: 'OBJEKT',
        resultRecordCount: String(COUNT),
        outSR: '4326',
        f: 'geojson',
      })}`;
      const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
      if (!res.ok) throw new PlaceSearchError(res.status, `Tirol: ${res.status}`);
      const answer = (await res.json()) as TirolAnswer;
      if (answer.error) throw new PlaceSearchError(answer.error.code, `Tirol: ${answer.error.message}`);
      return placesFromTirol(answer);
    };
    const unique = (lists: Place[][]) => [...new Map(lists.flat().map((p) => [p.id, p])).values()];
    // The names that start with the text, on their own, so that a common word ("see") can't crowd them out.
    const found = unique(await Promise.all([ask(`${t}%`), ask(`%${t}%`)]));
    const loose = found.length < FEW ? loosely(t, '_', '%') : undefined;
    return loose ? unique([found, await ask(`%${loose}%`)]) : found;
  }
}
