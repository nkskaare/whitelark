// Place search (docs/PLAN-search.md): what a place is in our words, the port each live search API fills, and the
// ranking. No source ranks well for us (Kartverket has no location bias, geo.admin.ch puts gondolas before peaks), so
// the app ranks what the sources give: by how well the name matches, what kind of place it is, and how far it is.
import type { BBox, LatLon } from './domain';
import { distanceM } from './route';

/** What a place is, in our words. The source's own word stays alongside (`sourceKind`). */
export type PlaceKind =
  // terrain
  | 'peak'
  | 'ridge'
  | 'pass'
  | 'glacier'
  | 'valley'
  | 'area'
  // water
  | 'lake'
  | 'river'
  // where people are
  | 'hut'
  | 'farm'
  | 'village'
  | 'town'
  // the rest
  | 'transport'
  | 'other';

export type Place = {
  /** Stable: the source's id and its own id, `ssr:313058`, `geoadmin:149915`. */
  id: string;
  name: string;
  /** Other spellings and languages: matched too, never translated. */
  alt?: string[];
  kind: PlaceKind;
  /** The source's word for it, as it comes (`Fjell`, `Alpiner Gipfel`), shown in parentheses. */
  sourceKind: string;
  at: LatLon;
  /** Height where the source gives one. */
  heightM?: number;
  /** Where it is, as the source says: municipality, county or canton. */
  context?: string;
  /** The source registry's id, for the credit. */
  source: string;
};

export type PlaceQuery = {
  text: string;
  signal?: AbortSignal;
};

/** Port: a live place-name search. One adapter per upstream API. */
export interface PlaceSearch {
  readonly id: string;
  search(q: PlaceQuery): Promise<Place[]>;
}

/** The kind in the app's words, for the list. */
export const PLACE_KIND_NAMES: Record<PlaceKind, string> = {
  peak: 'Peak',
  ridge: 'Ridge',
  pass: 'Pass',
  glacier: 'Glacier',
  valley: 'Valley',
  area: 'Area',
  lake: 'Lake',
  river: 'River',
  hut: 'Hut',
  farm: 'Farm',
  village: 'Village',
  town: 'Town',
  transport: 'Lift or stop',
  other: 'Place',
};

/**
 * The same text for comparing: lower case, accents folded, and the Nordic and German letters written out the way
 * people type them without them (ø → o, æ → ae, ß → ss), a hyphen as a space (Val-d'Isère). `map[i]` is the index in the original of normalized char i.
 */
export function normalizeWithMap(text: string): { text: string; map: number[] } {
  let out = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i].toLowerCase();
    const folded =
      FOLD[c] ??
      c
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[\s_]+/g, ' ');
    for (const f of folded) {
      out += f;
      map.push(i);
    }
  }
  return { text: out, map };
}

const FOLD: Record<string, string> = {
  '-': ' ',
  '’': "'",
  ø: 'o',
  æ: 'ae',
  ß: 'ss',
  đ: 'd',
  ŋ: 'n',
  ł: 'l',
  œ: 'oe',
  ŧ: 't',
};

export const normalize = (text: string) => normalizeWithMap(text.trim().replace(/\s+/g, ' ')).text;

/** How well a name matches, best first. `fuzzy`: the source found it, but none of the words start the same. */
/** `fuzzy`: a near spelling (a typo or two, `FUZZY`); `none`: not like the name at all (left out of the list). */
export type MatchQuality = 'exact' | 'start' | 'word' | 'words' | 'fuzzy' | 'none';

export type NameMatch = { quality: MatchQuality; spelling: string; from: number; to: number; alt: boolean };

const WORD_START = /[\s\-'’/(.,]/;

/** How the query matches one spelling, with the matched letters' place in it (from–to, in the original). */
export function matchName(query: string, spelling: string): Omit<NameMatch, 'alt'> {
  const q = normalize(query);
  const { text: n, map } = normalizeWithMap(spelling);
  const span = (at: number, len: number) => ({
    from: map[at] ?? 0,
    to: at + len - 1 < map.length ? map[at + len - 1] + 1 : spelling.length,
  });
  if (!q) return { quality: 'none', spelling, from: 0, to: 0 };
  if (n === q) return { quality: 'exact', spelling, from: 0, to: spelling.length };
  if (n.startsWith(q)) return { quality: 'start', spelling, ...span(0, q.length) };
  for (let i = n.indexOf(q, 1); i > 0; i = n.indexOf(q, i + 1)) {
    if (WORD_START.test(n[i - 1])) return { quality: 'word', spelling, ...span(i, q.length) };
  }
  const words = n.split(/[\s\-'’/(.,]+/).filter(Boolean);
  if (q.split(' ').every((w) => words.some((x) => x.startsWith(w)))) {
    return { quality: 'words', spelling, from: 0, to: 0 };
  }
  return { quality: near(q, n, words) ? 'fuzzy' : 'none', spelling, from: 0, to: 0 };
}

/** Letters wrong, missing or extra that still count as a typo: one per four letters typed, at least one. */
const FUZZY = (q: string) => Math.max(1, Math.floor(q.length / 4));

/**
 * Inside a word (the end of a compound, "piggen" in Galdhøpiggen), or a typo away from the name, one of its words, or
 * the name's start as long as the query.
 */
function near(q: string, n: string, words: string[]): boolean {
  if (q.length >= 4 && n.includes(q)) return true;
  const most = FUZZY(q);
  return [n, n.slice(0, q.length), ...words].some((s) => Math.abs(s.length - q.length) <= most && edits(q, s, most));
}

/** At most `most` single-letter edits between a and b (Levenshtein). */
function edits(a: string, b: string, most: number): boolean {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...row) > most) return false;
    prev = row;
  }
  return prev[b.length] <= most;
}

const ORDER: MatchQuality[] = ['exact', 'start', 'word', 'words', 'fuzzy', 'none'];

/** The best match among a place's spellings; the main name wins a tie. */
export function matchPlace(query: string, p: Pick<Place, 'name' | 'alt'>): NameMatch {
  let best: NameMatch = { ...matchName(query, p.name), alt: false };
  for (const a of p.alt ?? []) {
    const m = matchName(query, a);
    if (ORDER.indexOf(m.quality) < ORDER.indexOf(best.quality)) best = { ...m, alt: true };
  }
  return best;
}

/**
 * The parts of a hit's score, as data so they can be tuned without code. One set for every sport (decision 10): places
 * people travel to and from weigh more than small ones.
 */
export const RANK = {
  match: { exact: 100, start: 80, word: 60, words: 45, fuzzy: 20, none: 0 } satisfies Record<MatchQuality, number>,
  /** Taken off when only an alternative spelling matched. */
  altPenalty: 8,
  /** Times the kind's weight (0–1). */
  kind: 30,
  kindWeight: {
    peak: 1,
    hut: 0.95,
    town: 0.95,
    pass: 0.9,
    glacier: 0.85,
    village: 0.85,
    lake: 0.8,
    ridge: 0.75,
    valley: 0.75,
    area: 0.7,
    river: 0.55,
    farm: 0.5,
    transport: 0.45,
    other: 0.3,
  } satisfies Record<PlaceKind, number>,
  /** Off for distance from the view, outside it: per tenfold of the distance in km, at most `distanceMax`. */
  distance: 9,
  distanceMax: 30,
};

export type PlaceHit = { place: Place; match: NameMatch; score: number; distanceM?: number };

const inBox = (p: LatLon, b: BBox) => p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

/** A place's score for a query, seen from the map's centre (and view: nothing off inside it). */
export function scorePlace(query: string, p: Place, near?: LatLon, view?: BBox): PlaceHit {
  const match = matchPlace(query, p);
  let score = RANK.match[match.quality] - (match.alt ? RANK.altPenalty : 0) + RANK.kind * RANK.kindWeight[p.kind];
  const d = near ? distanceM(near, p.at) : undefined;
  if (d !== undefined && !(view && inBox(p.at, view))) {
    score -= Math.min(RANK.distanceMax, RANK.distance * Math.log10(1 + d / 1000));
  }
  return { place: p, match, score, distanceM: d };
}

/** Kinds that can be the same thing told twice, and how far apart two reports of it may lie. */
const GROUP: Record<PlaceKind, [string, number]> = {
  peak: ['terrain', 500],
  ridge: ['terrain', 1000],
  pass: ['terrain', 1000],
  // Not terrain: a peak and the glacier on it often share a name (Gran Paradiso), and are two places.
  glacier: ['ice', 2000],
  valley: ['terrain', 5000],
  area: ['terrain', 5000],
  lake: ['water', 2000],
  river: ['water', 5000],
  hut: ['settlement', 500],
  farm: ['settlement', 500],
  village: ['settlement', 2000],
  town: ['settlement', 2000],
  transport: ['transport', 500],
  other: ['other', 200],
};

/**
 * One list from several answers: the same id once, and the same place told twice (an equal name, a kind of the same
 * group, close enough) once, the first kept. Any of their spellings may be the equal one ("Ortler, Ortles" and
 * "Ortles"). Order is kept.
 */
export function mergePlaces(lists: Place[][]): Place[] {
  const out: { place: Place; names: Set<string> }[] = [],
    ids = new Set<string>();
  for (const p of lists.flat()) {
    if (ids.has(p.id)) continue;
    ids.add(p.id);
    const [group, within] = GROUP[p.kind],
      names = new Set([p.name, ...(p.alt ?? [])].map(normalize));
    const twin = out.find(
      ({ place: q, names: known }) =>
        GROUP[q.kind][0] === group &&
        [...names].some((n) => known.has(n)) &&
        distanceM(p.at, q.at) <= Math.max(within, GROUP[q.kind][1]),
    );
    if (!twin) out.push({ place: p, names });
  }
  return out.map((o) => o.place);
}

/** Merged and ranked, best first; places whose name is nothing like the query (the APIs' loose guesses) left out. */
export function rankPlaces(query: string, lists: Place[][], near?: LatLon, view?: BBox): PlaceHit[] {
  return mergePlaces(lists)
    .map((p) => scorePlace(query, p, near, view))
    .filter((h) => h.match.quality !== 'none')
    .sort((a, b) => b.score - a.score);
}
