// Italy's place names (Istituto Geografico Militare), live: IGMI's names as a WFS, `toponimi-simplex`. Open, no key,
// CC BY 4.0. Asked by the Worker for the search field (docs/PLAN-search.md).
//
// Only the Italian name (`defaultspellingofname`) can be searched: a filter on `names`, where South Tyrol's German
// spellings are, takes 7 to 15 seconds. `southtyrol.ts` finds those. No heights, and no municipality.
import type { LatLon, Place, PlaceKind, PlaceQuery, PlaceSearch } from '@whitelark/core';
import { PlaceSearchError, USER_AGENT } from '../common/http';
import { FEW, loosely } from '../common/placeNames';

const BASE = 'https://igmi.esercito.difesa.it/porta-magna/wfs/toponimi-simplex';
/** The most from one request. The service sorts nothing, so a common word needs many to have the right one in it. */
const COUNT = 200;

type Coordinates = number[] | Coordinates[];
export type IgmiName = {
  geometry: { type: string; coordinates: Coordinates } | null;
  properties: {
    defaultspellingofname: string;
    localtype: string;
    names?: { language: string; SpellingOfName: string }[];
    localId?: string;
  };
};
export type IgmiAnswer = { features?: IgmiName[] };

/** IGMI's types (`localtype`) in our words, by how they start; the first that fits. A type not here is left out. */
const KIND: [string, PlaceKind][] = [
  ["Localita' significative: monti", 'peak'],
  ["Localita' significative: colli", 'peak'],
  ["Localita' significative: creste", 'ridge'],
  ["Localita' significative: passi", 'pass'],
  ["Localita' significative: valli", 'valley'],
  ["Localita' significative: area geografica", 'area'],
  ["Localita' significative: isole", 'area'],
  ["Localita' significative: promontori", 'area'],
  ["Localita' significative: case sparse", 'farm'],
  ["Localita' significative: nucleo abitato", 'village'],
  ["Localita' significative: località", 'village'],
  ["Localita' significative: inferiore a 1000 abitanti", 'village'],
  ["Localita' significative: superiore a 1000 abitanti", 'village'],
  // Bigger places, and the capitals of provinces and regions.
  ["Localita' significative: ", 'town'],
  ['Ghiacciaio', 'glacier'],
  ["Specchio d'acqua", 'lake'],
  ['Invaso artificiale', 'lake'],
  ['Elemento idrico', 'river'],
  ['Edificio: rifugio montano', 'hut'],
  ['Elemento di trasporto a fune', 'transport'],
];
/** What is asked for: the types above, without the thousands of schools, stations and power plants. */
const TYPES = [
  "Localita' significative*",
  'Ghiacciaio*',
  "Specchio d'acqua*",
  'Invaso artificiale*',
  'Elemento idrico*',
  'Edificio: rifugio montano*',
  'Elemento di trasporto a fune*',
];
/** A place that is a mountain hut, by its name: many are only houses or place names in the data. */
const HUT = /^(rifugio|rif\.|bivacco|biv\.|capanna)[\s.]/i;

/** Words that stay small in a name IGMI writes in capitals (as our map does it: `tidy_name`, build_igmi_map.py). */
const SMALL = new Set(
  'di del dei delle della dello degli da dal dalla de al alla alle allo ai in su sul sulla e il la le lo l d dell all nell sull dall'.split(
    ' ',
  ),
);

/** "COLLE DEI VEYS" → "Colle dei Veys"; a name in mixed letters stays as it is. */
export function tidyName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name !== name.toUpperCase()) return name;
  const parts = name.toLowerCase().split(/([\s'’"(.\-/]+)/);
  return parts
    .map((w, i) => {
      // After a dot, two or three letters are the end of a shortened word ("M.te"), more are a word ("S.Giuseppe").
      const small = i > 0 && (parts[i - 1] === '.' ? w.length === 2 || w.length === 3 : SMALL.has(w));
      return small ? w : w.slice(0, 1).toUpperCase() + w.slice(1);
    })
    .join('');
}

/** The type's own word: "Localita' significative: passi, selle, valichi" → "passi"; a river's order says nothing. */
const shortType = (type: string) => {
  const [wide, narrow] = type.split(': ');
  return (narrow && !wide.startsWith('Elemento idrico') ? narrow : wide).split(',')[0];
};

/**
 * Where a name points: the middle of an area's box, or the middle point of a line (a river's box may miss it).
 * IGMI's shape for a summit is a small box by it, not the summit: its middle is 93 m from the summit at the median, and
 * within 300 m for nine in ten (779 of South Tyrol's summits, whose exact points the province gives, 2026-12-22).
 */
export function middle(g: { type: string; coordinates: Coordinates }): LatLon | undefined {
  const points: number[][] = [];
  const walk = (c: Coordinates) => {
    if (typeof c[0] === 'number') points.push(c as number[]);
    else for (const x of c as Coordinates[]) walk(x);
  };
  walk(g.coordinates);
  if (!points.length) return undefined;
  if (g.type.endsWith('LineString')) {
    const [lon, lat] = points[Math.floor(points.length / 2)];
    return { lat, lon };
  }
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity;
  for (const [x, y] of points) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  return { lat: (south + north) / 2, lon: (west + east) / 2 };
}

export function placesFromIgmi(a: IgmiAnswer): Place[] {
  return (a.features ?? []).flatMap((f): Place[] => {
    const p = f.properties,
      type = p.localtype ?? '';
    const kind = KIND.find(([start]) => type.startsWith(start))?.[1],
      at = f.geometry && middle(f.geometry);
    if (!kind || !at || !p.defaultspellingofname) return [];
    const name = tidyName(p.defaultspellingofname);
    const alt = [...new Set((p.names ?? []).map((n) => tidyName(n.SpellingOfName)))].filter((n) => n && n !== name);
    return [
      {
        id: `igmi:${p.localId ?? `${name}@${at.lat},${at.lon}`}`,
        name,
        alt: alt.length ? alt : undefined,
        kind: HUT.test(name) ? 'hut' : kind,
        sourceKind: shortType(type),
        at,
        source: 'igmi-names',
      },
    ];
  });
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const like = (field: string, value: string) =>
  `<PropertyIsLike wildCard="*" singleChar="." escapeChar="!" matchCase="false"><ValueReference>${field}</ValueReference><Literal>${xml(value)}</Literal></PropertyIsLike>`;
const filter = (name: string) =>
  `<Filter xmlns="http://www.opengis.net/fes/2.0"><And>${like('defaultspellingofname', name)}<Or>${TYPES.map((t) =>
    like('localtype', t),
  ).join('')}</Or></And></Filter>`;

export class IgmiPlaces implements PlaceSearch {
  readonly id = 'igmi-names';
  constructor(private readonly userAgent = USER_AGENT) {}

  async search({ text, signal }: PlaceQuery): Promise<Place[]> {
    // `*`, `.` and `!` have a meaning in the filter. A dot fits any one letter, a dot too, so it may stay.
    const t = text.replace(/[*!]/g, ' ').trim().replace(/\s+/g, ' ');
    if (!t) return [];
    const ask = async (name: string) => {
      const url = `${BASE}?${new URLSearchParams({
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typenames: 'igm_topo:toponimi',
        count: String(COUNT),
        outputFormat: 'application/vnd.geo+json',
        filter: filter(name),
      })}`;
      const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent } });
      if (!res.ok) throw new PlaceSearchError(res.status, `IGMI: ${res.status}`);
      return placesFromIgmi((await res.json()) as IgmiAnswer);
    };
    const unique = (lists: Place[][]) => [...new Map(lists.flat().map((p) => [p.id, p])).values()];
    // The names that start with the text, on their own, so that a common word can't crowd them out.
    // Italian accents stand on a word's last letter: a vowel there may have one (forli → Forlì).
    const open = t.replace(/[aeiou]$/i, '.');
    const found = unique(await Promise.all([ask(`${open}*`), ask(`* ${open}*`)]));
    const loose = found.length < FEW ? loosely(t, '.', '*') : undefined;
    return loose ? unique([found, await ask(`*${loose}*`)]) : found;
  }
}
