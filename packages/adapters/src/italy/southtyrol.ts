// South Tyrol's place names (Provincia autonoma di Bolzano), live: the province's WFS (GeoServer),
// `p_bz-GeographicalNames`: summits and passes as points, towns, hamlets and lakes as areas. CC0, no key. Each has its
// German, Italian and often Ladin name, most summits their height. Asked by the Worker next to IGMI, which finds only
// Italian names (docs/PLAN-search.md).
import type { Place, PlaceKind, PlaceQuery, PlaceSearch } from '@whitelark/core';
import { PlaceSearchError, USER_AGENT } from '../common/http';
import { FEW, loosely } from '../common/placeNames';
import { middle } from './igmi';

const BASE = 'https://geoservices1.civis.bz.it/geoserver/ows';
const COUNT = 60;

export type SouthTyrolName = {
  geometry: { type: string; coordinates: Parameters<typeof middle>[0]['coordinates'] } | null;
  properties: {
    ID: number;
    NAME_DE?: string | null;
    NAME_IT?: string | null;
    NAME_LLD?: string | null;
    MUNIC_DE?: string | null;
    MUNIC_IT?: string | null;
    ELEVATION?: number | null;
    CAT_DE?: string | null;
  };
};
export type SouthTyrolAnswer = { features?: SouthTyrolName[] };

/** The province's categories (`CAT_DE`) in our words. A category not here (the districts) is left out. */
const KIND: Record<string, PlaceKind> = {
  Gipfel: 'peak',
  'Joch, Scharte, Pass': 'pass',
  'See, -n': 'lake',
  Stadt: 'town',
  'Ortschaft, -en': 'village',
  'Weiler, Höfegruppe': 'farm',
};

/** The Italian names are shortened as on a map ("P.so dell´Ortles"): the common short forms written out. */
const LONG: [RegExp, string][] = [
  [/^P\.so /, 'Passo '],
  [/^M\. ?/, 'Monte '],
  [/^C\. ?/, 'Cima '],
  [/^P\.ta /, 'Punta '],
  [/^F\.la /, 'Forcella '],
];
const tidy = (raw: string | null | undefined): string | undefined => {
  const name = raw?.trim().replace(/´/g, "'");
  if (!name) return undefined;
  const short = LONG.find(([re]) => re.test(name));
  return short ? name.replace(short[0], short[1]) : name;
};

export function placesFromSouthTyrol(a: SouthTyrolAnswer): Place[] {
  return (a.features ?? []).flatMap((f): Place[] => {
    const p = f.properties,
      kind = KIND[p.CAT_DE ?? ''],
      at = f.geometry && middle(f.geometry);
    const [name, ...alt] = new Set([p.NAME_DE, p.NAME_IT, p.NAME_LLD].map(tidy).filter((n) => n !== undefined));
    if (!kind || !at || !name) return [];
    const where = [...new Set([p.MUNIC_DE, p.MUNIC_IT].filter(Boolean))].join(' / ');
    return [
      {
        id: `p_bz:${p.ID}`,
        name,
        alt: alt.length ? alt : undefined,
        kind,
        sourceKind: p.CAT_DE!,
        at,
        heightM: p.ELEVATION || undefined,
        context: where || undefined,
        source: 'southtyrol-names',
      },
    ];
  });
}

export class SouthTyrolPlaces implements PlaceSearch {
  readonly id = 'southtyrol-names';
  constructor(private readonly userAgent = USER_AGENT) {}

  async search({ text, signal }: PlaceQuery): Promise<Place[]> {
    // `%`, `_` and `\` have a meaning in the filter; a quote is written twice.
    const t = text
      .replace(/[%_\\]/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
    if (!t) return [];
    const ask = async (layer: string, name: string) => {
      const value = name.replace(/['’]/g, "''");
      const url = `${BASE}?${new URLSearchParams({
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typeNames: `p_bz-GeographicalNames:${layer}`,
        count: String(COUNT),
        srsName: 'EPSG:4326',
        outputFormat: 'application/json',
        cql_filter: ['NAME_DE', 'NAME_IT', 'NAME_LLD'].map((f) => `${f} ILIKE '%${value}%'`).join(' OR '),
      })}`;
      const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
      if (!res.ok) throw new PlaceSearchError(res.status, `South Tyrol: ${res.status}`);
      return placesFromSouthTyrol((await res.json()) as SouthTyrolAnswer);
    };
    const both = async (name: string) => (await Promise.all([ask('Points', name), ask('Polygons', name)])).flat();
    const found = await both(t);
    const loose = found.length < FEW ? loosely(t, '_', '%') : undefined;
    if (!loose) return found;
    const ids = new Set(found.map((p) => p.id));
    return [...found, ...(await both(loose)).filter((p) => !ids.has(p.id))];
  }
}
