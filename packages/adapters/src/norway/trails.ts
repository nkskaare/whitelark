// Norway's foot trails, ski tracks and cycle routes (Kartverket's "Tur- og friluftsruter", from DNT, municipalities and ski clubs),
// live: a WFS that answers GML only. Open, no key, CC BY 4.0 (docs/PLAN-routes.md). Asked by the Worker.
//
// The service has pieces of path, not routes: a piece says which routes go along it, and may be in several. Pieces are put
// together by route number. A box holds only the pieces in it, so those routes are `partial`; `byId` asks for them all.
import type { Activity, BBox, LatLon, LibraryRoute, RouteMeta, RouteSource } from '@whitelark/core';
import { LiveSourceError, USER_AGENT } from '../common/http';
import { findAll, parseXml, textOf, type XmlNode } from '../common/xml';

const BASE = 'https://wfs.geonorge.no/skwms1/wfs.turogfriluftsruter';
const APP = 'http://skjema.geonorge.no/SOSI/produktspesifikasjon/TurOgFriluftsruter/20171210';
const CRS = 'urn:ogc:def:crs:EPSG::4258';

/** The three sets, each a source of its own: ski tracks answer in a moment, foot trails in a city take up to 26 seconds. */
export type TrailKind = 'foot' | 'ski' | 'bike';
type Kind = { id: string; type: string; info: string; infoType: string; activity: Activity };
const KINDS: Record<TrailKind, Kind> = {
  foot: { id: 'norway-foot-trails', type: 'Fotrute', info: 'fotruteInfo', infoType: 'FotruteInfo', activity: 'hike' },
  ski: {
    id: 'norway-ski-tracks',
    type: 'Skiløype',
    info: 'skiløypeInfo',
    infoType: 'SkiløypeInfo',
    activity: 'ski-track',
  },
  bike: {
    id: 'norway-cycling',
    type: 'Sykkelrute',
    info: 'sykkelruteInfo',
    infoType: 'SykkelruteInfo',
    activity: 'bike',
  },
};

/** `gradering`. `I` is on ungraded ones. */
const GRADES: Record<string, string> = { G: 'Green', B: 'Blue', R: 'Red', S: 'Black' };
const GRADE_SCALE = {
  scale: 'Norwegian trail grade',
  about: 'Green is easy, blue medium, red demanding and black for experts. The grade is for good conditions.',
};
/** `sesong`: kept up as a summer or winter route, or all year. */
const MONTHS: Record<string, number[]> = {
  S: [6, 7, 8, 9],
  V: [12, 1, 2, 3, 4],
  H: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};
/** `merking`: marked, not marked, marked for the season (branches in the snow). */
const MARKED: Record<string, boolean> = { JA: true, NEI: false, SM: true };
/** `preparering`: by machine, by snowmobile, or by those who ski there. */
const GROOMED: Record<string, boolean> = { PM: true, PS: true, U: false };
/** Ski tracks for roller skis: asphalt. */
const ROLLER_SKIS = 'RL';
/** Cycle routes off the roads and paths kept for it, and in bike parks. The others are on roads. */
const OFF_ROAD = ['2', '3'];

type Info = {
  number?: string;
  name?: string;
  by?: string;
  grade?: string;
  about?: string;
  offRoad?: boolean;
};
type Piece = { id: string; line: LatLon[]; season?: string; marked?: string; groomed?: string; routes: Info[] };

/** A text of the source, or undefined where it only says that it is unknown. */
const known = (s?: string) => (s && !/^(ukjent|unknown|-)$/i.test(s) ? s : undefined);

/** Who keeps it up: the last of "DNT | DNT Oslo og Omegn". */
const keeper = (s?: string) => known(s?.split('|').at(-1)?.trim());

/** The answer's pieces. Positions are latitude, longitude. */
export function piecesFromGml(kind: TrailKind, xml: string): Piece[] {
  const k = KINDS[kind];
  return findAll(parseXml(xml), k.type).flatMap((n) => {
    const at = (findAll(n, 'posList')[0]?.text.trim() ?? '').split(/\s+/).map(Number);
    const line: LatLon[] = [];
    for (let i = 0; i + 1 < at.length; i += 2) line.push({ lat: at[i], lon: at[i + 1] });
    const id = textOf(n, 'identifikasjon/Identifikasjon/lokalId');
    if (line.length < 2 || !id) return [];
    // One for each route along the piece.
    const routes = findAll(n, k.infoType)
      .filter((c) => textOf(c, 'spesialSkiløypetype') !== ROLLER_SKIS)
      .map(
        (c: XmlNode): Info => ({
          number: textOf(c, 'rutenummer') || undefined,
          name: known(textOf(c, 'rutenavn')),
          by: keeper(textOf(c, 'vedlikeholdsansvarlig')),
          grade: textOf(c, 'gradering'),
          about: textOf(c, 'ruteinformasjon') || undefined,
          offRoad: OFF_ROAD.includes(textOf(c, 'spesialSykkelrutetype') ?? ''),
        }),
      );
    return routes.length || kind !== 'ski'
      ? [
          {
            id,
            line,
            season: textOf(n, 'sesong'),
            marked: textOf(n, 'merking'),
            groomed: textOf(n, 'preparering'),
            routes,
          },
        ]
      : [];
  });
}

/**
 * What makes pieces one route:
 * - `n:<number>` for a number that is used once in the country (`jot23`, `F_20170215_43`);
 * - `k:<number>:<keeper>` for one that many use (36 routes are number 1);
 * - `s:<number>:<name>` for one that says little: only the date it was made (`F_20170606`: three routes in Lom), or
 *   letters (`S`, in Hemsedal);
 * - else each piece alone, `p:<its id>`: some thousands have an area's letters (`osl`) and no name.
 */
function routeKey(r: Info): string | undefined {
  const n = r.number?.toLowerCase();
  if (!n) return undefined;
  const named = r.name && `s:${n}:${r.name.toLowerCase()}`;
  if (!/\d/.test(n)) return named;
  if (/^\p{L}+_\d+$/u.test(n) && named) return named;
  if (/^(\p{L}{2,}\d+\p{L}?|\p{L}+_\d+_.*)$/u.test(n)) return `n:${n}`;
  return `k:${n}:${(r.by ?? '').toLowerCase()}`;
}

/** The one named most often; the first of equals. */
function most(values: (string | undefined)[]): string | undefined {
  const count = new Map<string, number>();
  for (const v of values) if (v) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].reduce<[string, number] | undefined>((a, b) => (a && a[1] >= b[1] ? a : b), undefined)?.[0];
}

/** What the pieces agree on; undefined when they differ. */
function agreed<T>(values: (T | undefined)[]): T | undefined {
  return values.every((v) => v === values[0]) ? values[0] : undefined;
}

/** Pieces put together into routes. `whole`: these are all the pieces there are. */
export function routesFromPieces(kind: TrailKind, pieces: Piece[], whole = false): LibraryRoute[] {
  const { id, activity } = KINDS[kind];
  const groups = new Map<string, { number?: string; of: { piece: Piece; info?: Info }[] }>();
  for (const piece of pieces) {
    const numbered = piece.routes.flatMap((info) => {
      const key = routeKey(info);
      return key ? [{ key, info }] : [];
    });
    const seen = new Set<string>();
    for (const { key, info } of numbered.length ? numbered : [{ key: `p:${piece.id}`, info: piece.routes[0] }]) {
      if (seen.has(key)) continue;
      seen.add(key);
      const g = groups.get(key) ?? { number: info?.number, of: [] };
      if (!groups.has(key)) groups.set(key, g);
      g.of.push({ piece, info });
    }
  }
  return [...groups].map(([key, { number, of }]): LibraryRoute => {
    const grade = agreed(of.map((x) => GRADES[x.info?.grade ?? ''])),
      months = agreed(of.map((x) => MONTHS[x.piece.season ?? ''])),
      marked = agreed(of.map((x) => MARKED[x.piece.marked ?? ''])),
      groomed = agreed(of.map((x) => GROOMED[x.piece.groomed ?? ''])),
      // Without a name, the number it is signed and listed with ("ron18v").
      name = most(of.map((x) => x.info?.name)) ?? (key.startsWith('n:') ? number : undefined),
      author = most(of.map((x) => x.info?.by)),
      description = most(of.map((x) => x.info?.about));
    const meta: RouteMeta = {
      activities: [of.some((x) => x.info?.offRoad) ? 'mtb' : activity],
      ...(months && { months }),
      ...(grade && { grade: { value: grade, ...GRADE_SCALE } }),
      ...(marked !== undefined && { marked }),
      ...(groomed !== undefined && { groomed }),
      ...(description && { description }),
    };
    return {
      id: `${id}:${key}`,
      ...(name && { name }),
      lines: of.map((x) => x.piece.line),
      ...(!whole && !key.startsWith('p:') && { partial: true }),
      meta,
      credit: {
        source: id,
        sourceId: key,
        ...(author && { author }),
        licence: 'CC BY 4.0',
        attribution: '© Kartverket',
      },
    };
  });
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export class NorwayTrails implements RouteSource {
  readonly id: string;
  constructor(
    private readonly kind: TrailKind,
    private readonly userAgent = USER_AGENT,
  ) {
    this.id = KINDS[kind].id;
  }

  private async ask(what: Record<string, string>, signal?: AbortSignal): Promise<Piece[]> {
    const q = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: `app:${KINDS[this.kind].type}`,
      namespaces: `xmlns(app,${APP})`,
      srsName: CRS,
      ...what,
    });
    const res = await fetch(`${BASE}?${q}`, { signal, headers: { 'User-Agent': this.userAgent } });
    const text = await res.text();
    // Errors may come with status 200.
    if (!res.ok || /<(ows:)?ExceptionReport/.test(text.slice(0, 1000)))
      throw new LiveSourceError(res.ok ? 502 : res.status, `Geonorge trails: ${res.status}`);
    return piecesFromGml(this.kind, text);
  }

  async inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]> {
    const bbox = [box.south, box.west, box.north, box.east].map((v) => v.toFixed(6)).join(',');
    return routesFromPieces(this.kind, await this.ask({ bbox: `${bbox},${CRS}` }, signal));
  }

  async byId({ id, signal }: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined> {
    const [, how, value, name] = /^([nksp]):([^:]+)(?::(.*))?$/.exec(id) ?? [];
    if (!value) return undefined;
    const { info, infoType } = KINDS[this.kind];
    // Numbers and names are written with small and big letters: our ids have small ones.
    const is = (path: string, v: string) =>
      `<fes:PropertyIsEqualTo matchCase="false"><fes:ValueReference>${path}</fes:ValueReference>` +
      `<fes:Literal>${escapeXml(v)}</fes:Literal></fes:PropertyIsEqualTo>`;
    const ofInfo = (field: string, v: string) => is(`app:${info}/app:${infoType}/app:${field}`, v);
    const what =
      how === 'p'
        ? is('app:identifikasjon/app:Identifikasjon/app:lokalId', value)
        : how === 's' && name
          ? `<fes:And>${ofInfo('rutenummer', value)}${ofInfo('rutenavn', name)}</fes:And>`
          : ofInfo('rutenummer', value);
    const filter = `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:app="${APP}">${what}</fes:Filter>`;
    const found = routesFromPieces(this.kind, await this.ask({ filter }, signal), true);
    return found.find((r) => r.credit.sourceId === id);
  }
}
