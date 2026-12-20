// swisstopo's place names (swissNAMES3D), live: geo.admin.ch's SearchServer, `origins=gazetteer`. Free, no key, fair
// use; it asks for a User-Agent with the application's name and a contact, which the Worker sends
// (docs/PLAN-search.md). Its own order is weak (for "Matterhorn" three gondolas come before the peak): the app ranks.
import type { Place, PlaceKind, PlaceQuery, PlaceSearch } from '@whitelark/core';
import { PlaceSearchError, USER_AGENT } from '../common/http';

const BASE = 'https://api3.geo.admin.ch/rest/services/api/SearchServer';
/** The API's most. */
const LIMIT = 50;

export type GeoAdminResult = {
  id: number;
  attrs: { label: string; objectclass?: string; lat: number; lon: number; origin?: string };
};
export type GeoAdminAnswer = { results?: GeoAdminResult[] };

/** The kind word in the label's `<i>…</i>`, in our words. A word not here is 'other'. */
const KIND: Record<string, PlaceKind> = {};
const kinds = (kind: PlaceKind, words: string) => {
  for (const w of words.split(',')) KIND[w.trim()] = kind;
};
kinds('peak', 'Alpiner Gipfel, Hauptgipfel, Gipfel, Felskopf, Huegel, Haupthuegel');
kinds('ridge', 'Grat, Felsen');
kinds('pass', 'Pass, Strassenpass');
kinds('glacier', 'Gletscher');
kinds('valley', 'Tal, Graben, Haupttal');
kinds('area', 'Gebiet, Massiv, Landschaftsname, Alpines Gebiet');
kinds('lake', 'See, Seeteil');
kinds('river', 'Fliessgewaesser');
kinds('village', 'Ort');
kinds(
  'transport',
  'Gondelbahn, Luftseilbahn, Sesselbahn, Skilift, Standseilbahn, Übrige Bahnen, Uebrige Bahnen, Haltestelle Bahn, Haltestelle Bus',
);

/** Classes nobody outdoors searches for: single houses (a copy of each building), streets, land-use areas. */
const LEFT_OUT = new Set(['tlm_gebaeude', 'TLM_STRASSE', 'TLM_NUTZUNGSAREAL']);
/** A building that is a mountain hut, by its name. */
const HUT = /h(ü|ue)tte|cabane|capanna|chamanna|rifugio|refuge|biwak|bivacco|bivouac/i;

const unescape = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

/**
 * The label: `<i>Alpiner Gipfel</i> <b>Piz Bernina</b> (GR) - Pontresina`. Border peaks carry their names in several
 * languages, the later ones after `|` (`Matterhorn Mont Cervin|Monte Cervino`).
 */
export function parseLabel(label: string): { kind?: string; names: string[]; canton?: string; place?: string } {
  const m = /^(?:<i>(.*?)<\/i>\s*)?<b>(.*?)<\/b>\s*(?:\(([^)]*)\))?\s*(?:-\s*(.*))?$/.exec(label.trim());
  if (!m) return { names: [unescape(label.replace(/<[^>]+>/g, '').trim())] };
  return {
    kind: m[1] ? unescape(m[1]) : undefined,
    names: unescape(m[2])
      .split('|')
      .map((n) => n.trim())
      .filter(Boolean),
    canton: m[3] || undefined,
    place: m[4]?.trim() || undefined,
  };
}

export function placesFromGeoAdmin(a: GeoAdminAnswer): Place[] {
  const out: Place[] = [];
  for (const r of a.results ?? []) {
    if (r.attrs.objectclass && LEFT_OUT.has(r.attrs.objectclass)) continue;
    const l = parseLabel(r.attrs.label);
    const [name, ...alt] = l.names;
    if (!name) continue;
    const word = l.kind ?? '';
    let kind: PlaceKind = KIND[word] ?? 'other';
    if (kind === 'other' && r.attrs.objectclass === 'TLM_GEBAEUDE' && HUT.test(name)) kind = 'hut';
    if (kind === 'other' && r.attrs.objectclass === 'TLM_UEBRIGE_BAHN') kind = 'transport';
    out.push({
      id: `geoadmin:${r.id}`,
      name,
      alt: alt.length ? alt : undefined,
      kind,
      sourceKind: word || (r.attrs.objectclass ?? ''),
      at: { lat: r.attrs.lat, lon: r.attrs.lon },
      context: [l.place, l.canton].filter(Boolean).join(', ') || undefined,
      source: 'geoadmin-names',
    });
  }
  return out;
}

export class GeoAdminPlaces implements PlaceSearch {
  readonly id = 'geoadmin-names';
  constructor(private readonly userAgent = USER_AGENT) {}

  async search({ text, signal }: PlaceQuery): Promise<Place[]> {
    // At most ten words (the API's rule).
    const t = text.trim().split(/\s+/).slice(0, 10).join(' ');
    if (!t) return [];
    const url = `${BASE}?${new URLSearchParams({
      searchText: t,
      type: 'locations',
      origins: 'gazetteer',
      sr: '4326',
      limit: String(LIMIT),
    })}`;
    const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
    if (!res.ok) throw new PlaceSearchError(res.status, `geo.admin.ch: ${res.status}`);
    return placesFromGeoAdmin((await res.json()) as GeoAdminAnswer);
  }
}
