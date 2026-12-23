// Routes from the Province of Bolzano's WFS (GeoServer, GeoJSON), live: South Tyrol's hiking trails and mountain bike
// routes, and Tirol's bike routes, which the province publishes for its neighbour. CC0, no key (docs/PLAN-routes.md).
// Asked by the Worker. Whole routes, also where the box cuts them.
import type { Activity, BBox, LibraryRoute, RouteMeta, RouteSource } from '@whitelark/core';
import { linesOf, type LineGeometry } from '../common/geojson';
import { LiveSourceError, USER_AGENT } from '../common/http';

const BASE = 'https://geoservices1.civis.bz.it/geoserver/ows';

type Properties = Record<string, string | number | null | undefined>;
export type BolzanoRoute = { geometry: LineGeometry; properties: Properties };
type Read = { name?: string; meta: RouteMeta; url?: string };
type Kind = {
  id: string;
  layer: string;
  /** The field with a route's id. */
  key: string;
  attribution: string;
  /** Undefined for one that is not to be shown. */
  read: (p: Properties) => Read | undefined;
};

const text = (v: Properties[string]) => String(v ?? '').trim() || undefined;
const metres = (v: Properties[string]) => (Number(v) > 0 ? Number(v) : undefined);

/** Both sets grade by the last letter: leicht, mittelschwierig, schwer. */
const GRADES: Record<string, string> = { L: 'Easy', M: 'Medium', S: 'Difficult' };
const grade = (code: Properties[string], scale: string): Pick<RouteMeta, 'grade'> | undefined => {
  const value = GRADES[/_([LMS])$/.exec(text(code) ?? '')?.[1] ?? ''];
  return value
    ? { grade: { value, scale, about: 'Easy, medium or difficult, as the region grades its mountain bike routes.' } }
    : undefined;
};

/** Trails known by their number only are signed with it. */
function hikingTrail(p: Properties): Read {
  // Some have only a full stop.
  const code = [text(p.CODE)].find((c) => c && /[\p{L}\d]/u.test(c)),
    named = [text(p.NAME)].find((n) => n && /\p{L}/u.test(n));
  return {
    name: named && code ? `${code} ${named}` : (named ?? (code && `Trail ${code}`)),
    meta: { activities: ['hike'] },
  };
}

function southTyrolBike(p: Properties): Read {
  return {
    // As on the signs there: German and Italian.
    name: [...new Set([text(p.MTB_NAME_DE), text(p.MTB_NAME_IT)].filter(Boolean))].join(' / ') || undefined,
    meta: { activities: ['mtb'], ...grade(p.MTB_DIFF, 'South Tyrol mountain bike grade') },
    url: text(p.MTB_LINK_DE),
  };
}

const TIROL_ACTIVITY: Record<string, Activity> = {
  Mountainbikestrecke: 'mtb',
  'Single Trail': 'mtb',
  Radroute: 'bike',
  Themenradweg: 'bike',
};
function tirolBike(p: Properties): Read | undefined {
  // In Tirol one may ride only the routes opened for bikes: a closed one is no route.
  if (p.STATUS !== 'offen') return undefined;
  const time = /^(\d+)h:(\d+)min/.exec(text(p.RUNNING_TIME) ?? ''),
    hours = time ? Number(time[1]) + Number(time[2]) / 60 : 0;
  const ascent = metres(p.UPHILL_METERS),
    descent = metres(p.DOWNHILL_METERS),
    description = text(p.ROUTE_DESC);
  return {
    name: text(p.ROUTE_NAME),
    meta: {
      activities: [TIROL_ACTIVITY[text(p.ROUTE_TYPE) ?? ''] ?? 'bike'],
      ...grade(p.OBJECT, 'Tirol mountain bike grade'),
      ...((ascent || descent || hours) && {
        stated: { ...(ascent && { ascent }), ...(descent && { descent }), ...(hours && { hours }) },
      }),
      ...(description && { description }),
    },
  };
}

export type BolzanoKind = 'southtyrol-hiking' | 'southtyrol-mountainbiking' | 'tirol-cycling';
const PROVINCE = '© Autonome Provinz Bozen – Südtirol';
const KINDS: Record<BolzanoKind, Omit<Kind, 'id'>> = {
  'southtyrol-hiking': { layer: 'Routes-HikingTrails', key: 'ID', attribution: PROVINCE, read: hikingTrail },
  'southtyrol-mountainbiking': { layer: 'Routes-MTB', key: 'MTB_ID', attribution: PROVINCE, read: southTyrolBike },
  'tirol-cycling': {
    layer: 'Routes-Cycleways-Tyrol',
    key: 'ID',
    attribution: `Land Tirol, ${PROVINCE}`,
    read: tirolBike,
  },
};

export function routeFromBolzano(kind: BolzanoKind, f: BolzanoRoute): LibraryRoute | undefined {
  const { key, attribution, read } = KINDS[kind],
    lines = linesOf(f.geometry),
    r = read(f.properties),
    sourceId = text(f.properties[key]);
  if (!lines.length || !r || !sourceId) return undefined;
  return {
    id: `${kind}:${sourceId}`,
    ...(r.name && { name: r.name }),
    lines,
    meta: r.meta,
    credit: { source: kind, sourceId, licence: 'CC0', attribution, ...(r.url && { url: r.url }) },
  };
}

export class BolzanoRoutes implements RouteSource {
  constructor(
    readonly id: BolzanoKind,
    private readonly userAgent = USER_AGENT,
  ) {}

  private async ask(what: Record<string, string>, signal?: AbortSignal): Promise<LibraryRoute[]> {
    const q = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: `p_bz-TransportNetwork:${KINDS[this.id].layer}`,
      srsName: 'EPSG:4326',
      outputFormat: 'application/json',
      ...what,
    });
    const res = await fetch(`${BASE}?${q}`, {
      signal,
      headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
    });
    if (!res.ok) throw new LiveSourceError(res.status, `Bolzano: ${res.status}`);
    const answer = (await res.json()) as { features?: BolzanoRoute[] };
    return (answer.features ?? []).flatMap((f) => routeFromBolzano(this.id, f) ?? []);
  }

  inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]> {
    // This way of naming the system puts latitude first.
    return this.ask({ bbox: `${box.south},${box.west},${box.north},${box.east},urn:ogc:def:crs:EPSG::4326` }, signal);
  }

  async byId({ id, signal }: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined> {
    if (!/^\d+$/.test(id)) return undefined;
    return (await this.ask({ cql_filter: `${KINDS[this.id].key}=${id}` }, signal))[0];
  }
}
