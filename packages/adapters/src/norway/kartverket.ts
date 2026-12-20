// Kartverket's place names (Sentralt stedsnavnregister, SSR), live: api.kartverket.no/stedsnavn/v1/navn. Open, no key,
// CC BY 4.0 ("Alle stadnamn er henta frå SSR ©Kartverket"). Asked by the Worker for the search field
// (docs/PLAN-search.md). The API has no location bias and no heights; the app ranks.
import type { Place, PlaceKind, PlaceQuery, PlaceSearch } from '@whitelark/core';
import { PlaceSearchError, USER_AGENT } from '../common/http';

const BASE = 'https://api.kartverket.no/stedsnavn/v1/navn';
/** At most this many from one request: enough to rank, small enough to answer fast. */
const PER_PAGE = 50;
/** From this many letters, a typo is tried when the start found few. */
const FUZZY_FROM = 5;
const FEW = 5;

export type SsrName = {
  skrivemåte: string;
  navneobjekttype: string;
  navnestatus?: string;
  stedstatus?: string;
  språk?: string;
  stedsnummer: number;
  representasjonspunkt: { nord: number; øst: number };
  kommuner?: { kommunenavn: string }[];
  fylker?: { fylkesnavn: string }[];
};
export type SsrAnswer = { navn?: SsrName[] };

/** SSR's name types (291 of them, `/navneobjekttyper`) in our words. A type not here is 'other'. */
const KIND: Record<string, PlaceKind> = {};
const kinds = (kind: PlaceKind, types: string) => {
  for (const t of types.split(',')) KIND[t.trim()] = kind;
};
kinds('peak', 'Fjell, Topp, Berg, Haug, Høyde, Ås, Nut, Tind, Hammar, Fjell i dagen, Varde');
kinds('ridge', 'Egg, Rygg, Fjellkant, Fjellside, Fjellvegg, Stup, Hylle');
kinds('pass', 'Skar, Fjellovergang, Eid, Sadel');
kinds('glacier', 'Isbre, Fonn, Iskuppel');
kinds('valley', 'Dal, Dalføre, Botn, Juv, Søkk, Senkning, Ur, Skredområde');
kinds(
  'area',
  'Fjellområde, Vidde, Hei, Landskapsområde, Li, Slette, Mo, Utmark, Skogområde, Skog, Myr, Verneområde, Friluftsområde, Halvøy, Nes, Øy, Øygruppe, Holme, Kommune, Fylke',
);
kinds('lake', 'Innsjø, Vann, Tjern, Gruppe av vann, Gruppe av tjern, Del av innsjø, Del av vann, Pytt, Dam');
kinds('river', 'Elv, Bekk, Foss, Stryk, Os, Kilde, Elvesving');
kinds('hut', 'Turisthytte');
kinds('farm', 'Seter/støl, Setervoll, Støls-/setereiendom, Gard, Navnegard, Bruk');
kinds('village', 'Tettsted, Tettbebyggelse, Tettsteddel, Bygdelag (bygd), Grend, Bydel, Poststed');
kinds('town', 'By');
kinds(
  'transport',
  'Alpinanlegg, Skiheis, Fjellheis, Taubane, Stasjon, Holdeplass, Busstasjon, Parkeringsplass, Rasteplass, Flyplass, Ferjekai, Helikopterlandingsplass',
);

/** Name types nobody outdoors searches for: addresses, the sea floor, districts, roads, lines and lights. */
const LEFT_OUT =
  /^(Adressenavn|Matrikkeladressenavn|Adressetilleggsnavn|Grunnkrets|Valgkrets|Skolekrets|Sokn|Statistisk tettsted|Annen administrativ inndeling|Eiendom|Eiendomsteig|Grensemerke|Vegstrekning|Vegkryss|Vegsving|Bakke \(Veg\)|Traktorveg|Kraftledning|Kabel|Rørledning|Kraftgate|Lysbøye|Stake|Båke|Lanterne|Fyrlykt|Sjømerke|Sjøvarde|Enebolig|Boligblokk|Borettslag|Garasje|Kontinentalsokkel|Havområde|Havstrøm|Havdyp|Soneinndeling)| i sjø$/;

/** SSR's answer as places: active names only (historical names of other places left out), one per place. */
export function placesFromKartverket(a: SsrAnswer): Place[] {
  const byPlace = new Map<number, Place>();
  for (const n of a.navn ?? []) {
    if (n.stedstatus && n.stedstatus !== 'aktiv') continue;
    if (n.navnestatus === 'historisk') continue;
    const type = n.navneobjekttype.trim();
    if (LEFT_OUT.test(type)) continue;
    const seen = byPlace.get(n.stedsnummer);
    if (seen) {
      // Another name of the same place (another language or spelling).
      if (seen.name !== n.skrivemåte && !seen.alt?.includes(n.skrivemåte))
        seen.alt = [...(seen.alt ?? []), n.skrivemåte];
      continue;
    }
    const kommune = n.kommuner?.map((k) => k.kommunenavn).join(', '),
      fylke = n.fylker?.map((f) => f.fylkesnavn).join(', ');
    byPlace.set(n.stedsnummer, {
      id: `ssr:${n.stedsnummer}`,
      name: n.skrivemåte,
      kind: KIND[type] ?? 'other',
      sourceKind: type,
      at: { lat: n.representasjonspunkt.nord, lon: n.representasjonspunkt.øst },
      context: [kommune, fylke].filter(Boolean).join(', ') || undefined,
      source: 'kartverket-names',
    });
  }
  return [...byPlace.values()];
}

export class KartverketPlaces implements PlaceSearch {
  readonly id = 'kartverket-names';
  constructor(private readonly userAgent = USER_AGENT) {}

  async search({ text, signal }: PlaceQuery): Promise<Place[]> {
    // `*` and `?` are the API's wildcards; the user's own are left out.
    const t = text.replace(/[*?]/g, ' ').trim().replace(/\s+/g, ' ');
    if (!t) return [];
    const ask = async (params: Record<string, string>) => {
      const url = `${BASE}?${new URLSearchParams({ ...params, treffPerSide: String(PER_PAGE), utkoordsys: '4258' })}`;
      const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
      if (!res.ok) throw new PlaceSearchError(res.status, `Kartverket: ${res.status}`);
      return placesFromKartverket((await res.json()) as SsrAnswer);
    };
    const start = await ask({ sok: `${t}*` });
    // The start and a typo can't be asked together (with fuzzy, `galdhopig*` gives Galholman, Galdhøe, Gald).
    if (start.length >= FEW || t.replace(/\s/g, '').length < FUZZY_FROM) return start;
    const ids = new Set(start.map((p) => p.id));
    return [...start, ...(await ask({ sok: t, fuzzy: 'true' })).filter((p) => !ids.has(p.id))];
  }
}
