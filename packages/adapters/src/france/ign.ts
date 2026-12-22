// France's place names (IGN's BD TOPO), live: the Géoplateforme's geocoding, index `poi`. Free, no key, 50 requests a
// second per address, Licence Ouverte 2.0. Asked by the Worker for the search field (docs/PLAN-search.md). It ignores
// accents and finds the start of a word by itself. It also finds a place by its municipality's name (every summit in
// Val-d'Isère for "val d'isere"), and gives no heights; the app ranks, and leaves those out.
import type { Place, PlaceKind, PlaceQuery, PlaceSearch } from '@whitelark/core';
import { PlaceSearchError, USER_AGENT } from '../common/http';

const BASE = 'https://data.geopf.fr/geocodage/search';
/** The API's most. */
const LIMIT = 50;
/** The API refuses shorter texts. */
const MIN = 3;

export type IgnPlace = {
  geometry: { coordinates: [number, number] };
  properties: {
    name: string[];
    category: string[];
    city?: string[];
    depcode?: string[];
    extrafields?: { cleabs?: string };
  };
};
export type IgnAnswer = { features?: IgnPlace[] };

/** BD TOPO's categories in our words. The API gives each place several, wide and narrow; the first one here counts. */
const KIND: Record<string, PlaceKind> = {};
const kinds = (kind: PlaceKind, categories: string[]) => {
  for (const c of categories) KIND[c] = kind;
};
kinds('peak', ['sommet', 'pic', 'volcan']);
kinds('ridge', ['crête', 'escarpement', 'rochers']);
kinds('pass', ['col', 'isthme']);
kinds('glacier', ['glacier, névé']);
kinds('valley', ['vallée', 'gorge', 'cirque', 'dépression', 'ravine']);
kinds('area', ['montagne', 'plaine', 'bois', 'ile', 'cap', 'lieu-dit non habité']);
kinds('lake', ['lac', "plan d'eau", 'retenue', 'retenue-barrage', 'mare', 'lagune']);
kinds('river', ["cours d'eau", 'source', 'résurgence']);
kinds('hut', ['refuge']);
kinds('farm', ['grange', 'habitat temporaire']);
kinds('village', ['lieu-dit habité']);
kinds('town', ['commune']);
kinds('transport', [
  'télécabine, téléphérique',
  'transport par câble',
  'gare téléphérique',
  'gare voyageurs uniquement',
  'gare voyageurs et fret',
  'altiport',
]);
kinds('other', ['grotte', 'gouffre', 'croix', 'site skiable', "site d'escalade", 'site de vol libre', 'camping']);

/**
 * The places people outdoors look for, asked for on their own too: a common word ("blanc", "chamo") gives 50 hamlets
 * and streets before the first summit. A category with a comma in its name can't be asked for.
 */
const OUTDOORS = 'sommet,pic,col,montagne,crête,refuge,lac,commune';

/** The answer as places; schools, churches, car parks, town districts and the like (no kind in the table) left out. */
export function placesFromIgn(a: IgnAnswer): Place[] {
  return (a.features ?? []).flatMap((f): Place[] => {
    const p = f.properties,
      [name, ...alt] = p.name,
      category = p.category.find((c) => KIND[c]);
    if (!name || !category) return [];
    const [lon, lat] = f.geometry.coordinates;
    return [
      {
        id: `ign:${p.extrafields?.cleabs ?? `${name}@${lat},${lon}`}`,
        name,
        alt: alt.length ? alt : undefined,
        kind: KIND[category],
        sourceKind: category,
        at: { lat, lon },
        // With the department's number, which tells the many Saint-Gervais apart (a municipality has no other).
        context: [p.city?.[0], p.depcode?.[0] && `dép. ${p.depcode[0]}`].filter(Boolean).join(', ') || undefined,
        source: 'ign-names',
      },
    ];
  });
}

export class IgnPlaces implements PlaceSearch {
  readonly id = 'ign-names';
  constructor(private readonly userAgent = USER_AGENT) {}

  async search({ text, signal }: PlaceQuery): Promise<Place[]> {
    // The text must start with a letter or a number. A last word of one or two letters after others finds nothing
    // ("aiguille du mi"): left out until it is longer.
    const t = text
      .replace(/^[^\p{L}\p{N}]+/u, '')
      .trim()
      .replace(/\s+\S{1,2}$/, '');
    if (t.length < MIN) return [];
    const ask = async (params: Record<string, string>) => {
      const url = `${BASE}?${new URLSearchParams({ q: t, index: 'poi', limit: String(LIMIT), ...params })}`;
      const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
      if (!res.ok) throw new PlaceSearchError(res.status, `Géoplateforme: ${res.status}`);
      return placesFromIgn((await res.json()) as IgnAnswer);
    };
    const [outdoors, all] = await Promise.all([ask({ category: OUTDOORS }), ask({})]);
    const ids = new Set(outdoors.map((p) => p.id));
    return [...outdoors, ...all.filter((p) => !ids.has(p.id))];
  }
}
