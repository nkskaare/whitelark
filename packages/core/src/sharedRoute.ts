// Routes people share (docs/PLAN-sharing.md): what is sent, what must be in it, and cutting off the ends of a line, as a
// recording often starts at home. Used by the app and the accounts Worker.
import type { LatLon } from './domain';
import type { Avatar } from './profile';
import type { ReportMark, ReportReason } from './report';
import { distanceM } from './route';
import { ACTIVITIES, ROUTE_ZOOM, type Activity, type LibraryRoute, type RouteMeta } from './routeLibrary';

/** The words of a shared route: these can be changed afterwards, its line can't. */
export type SharedWords = { name: string; activity: Activity; months?: number[]; description?: string };
/** A route to share. `origin`: the id of the user's own route it is a copy of, told to nobody else. */
export type ShareDraft = SharedWords & { origin: string; points: LatLon[] };
/** One of the user's own shared routes, as others will see it. */
export type SharedRoute = ShareDraft & {
  id: string;
  /** When, ISO 8601. */
  shared: string;
  /** Not shown to others: hidden by reports until a moderator has looked, or taken down by one; with why, and their words. */
  state?: 'hidden' | 'down';
  why?: ReportReason;
  note?: string;
  /** Said on its card, until the description is changed. */
  marks?: ReportMark[];
};

export const SHARE_LIMITS = { name: 100, description: 2000, points: 2000, id: 100, routes: 200, squares: 300 } as const;
/** Where shared routes come from, among the sources of ready-made ones (`credit.source`). Not in the source registry: a copy may not have them. */
export const SHARED_SOURCE = 'user';
export const SHARE_LICENCE = 'CC BY 4.0';

/** As the other ready-made routes. */
export function sharedAsLibrary(
  r: Omit<SharedRoute, 'origin'>,
  author: { id?: string; tag?: string } = {},
): LibraryRoute {
  const { id, name, activity, months, description, points, marks, shared } = r;
  const meta: RouteMeta = {
    activities: [activity],
    ...(months && { months }),
    ...(description && { description }),
    ...(marks && { reported: marks }),
  };
  return {
    id: `${SHARED_SOURCE}:${id}`,
    name,
    lines: [points],
    meta,
    credit: {
      source: SHARED_SOURCE,
      sourceId: id,
      ...(author.tag && { author: `@${author.tag}` }),
      ...(author.id && { authorId: author.id }),
      shared,
      licence: SHARE_LICENCE,
      attribution: 'Whitelark',
    },
  };
}

// ---------- What others see ----------

/** On a person's page: enough for the list, and to open it. */
export type PersonRoute = Omit<SharedWords, 'description'> & {
  id: string;
  shared: string;
  hearts: number;
  /** Its first point. */
  at: LatLon;
};
/** Someone who shares routes, by the id others know them by. */
export type Person = {
  id: string;
  tag?: string;
  avatar?: Avatar;
  /** On all their routes, but for their own. */
  hearts: number;
  routes: PersonRoute[];
};

/** A route from someone's page, to open: its line is still to be asked for. */
export const personRouteAsLibrary = ({ at, hearts, ...r }: PersonRoute, by: Person): LibraryRoute => ({
  ...sharedAsLibrary({ ...r, points: [at] }, by),
  lines: [],
  partial: true,
  hearts,
});

/** The map squares (web map tiles at ROUTE_ZOOM) a line goes through, each once. */
export function routeSquares(line: LatLon[]): [x: number, y: number][] {
  const n = 2 ** ROUTE_ZOOM;
  const flat = line.map(({ lat, lon }) => ({
    x: ((lon + 180) / 360) * n,
    y: ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n,
  }));
  const found = new Map<string, [number, number]>();
  const add = (x: number, y: number) => {
    const at = [x, y].map((v) => Math.max(0, Math.min(n - 1, Math.floor(v)))) as [number, number];
    found.set(at.join('/'), at);
  };
  flat.forEach((b, i) => {
    add(b.x, b.y);
    const a = flat[i - 1];
    if (!a) return;
    // Where the piece crosses from one square into the next; between two crossings it is inside one.
    const cuts = [0, 1];
    for (const [from, to] of [
      [a.x, b.x],
      [a.y, b.y],
    ] as const)
      for (let v = Math.floor(Math.min(from, to)) + 1; v < Math.max(from, to); v++) cuts.push((v - from) / (to - from));
    cuts.sort((p, q) => p - q);
    for (let c = 1; c < cuts.length; c++) {
      const mid = (cuts[c - 1] + cuts[c]) / 2;
      add(a.x + (b.x - a.x) * mid, a.y + (b.y - a.y) * mid);
    }
  });
  return [...found.values()];
}

// ---------- The ends ----------

/** How much to cut from an end, in metres. Never the same: a fixed distance would point back to the house. */
export const randomCut = (random: () => number = Math.random) => Math.round(250 + random() * 250);

/** From where the line is first `m` metres away from its start, as the crow flies. */
function cutStart(line: LatLon[], m: number): LatLon[] | undefined {
  const home = line[0];
  if (!home || !m) return line;
  const out = line.findIndex((p) => distanceM(home, p) >= m);
  if (out < 0) return undefined;
  // Where the piece from the point before crosses that circle.
  const a = line[out - 1],
    b = line[out];
  const at = (f: number) => ({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f });
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (distanceM(home, at(mid)) >= m) hi = mid;
    else lo = mid;
  }
  return hi < 1 ? [at(hi), ...line.slice(out)] : line.slice(out);
}

/** The line without its first and last metres; undefined when too little would be left. */
export function cutEnds(line: LatLon[], start: number, end: number): LatLon[] | undefined {
  const from = cutStart(line, start),
    back = from && cutStart([...from].reverse(), end);
  return back && back.length > 1 ? back.reverse() : undefined;
}

// ---------- As it came over the network ----------

export const isActivity = (v: unknown): v is Activity => ACTIVITIES.includes(v as Activity);

/** Without what can't be seen, or turns the text around it. */
const clean = (s: string, keepLines = false) =>
  s
    .normalize('NFC')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\p{Cc}/gu, (c) => (keepLines && c === '\n' ? c : ' '))
    .trim();

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= SHARE_LIMITS.id;

export function readSharedWords(v: unknown): SharedWords | undefined {
  if (!isObject(v) || typeof v.name !== 'string' || !isActivity(v.activity)) return;
  const name = clean(v.name);
  if (!name || name.length > SHARE_LIMITS.name) return;
  const words: SharedWords = { name, activity: v.activity };
  if (v.months !== undefined) {
    if (!Array.isArray(v.months) || !v.months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12)) return;
    if (v.months.length) words.months = [...new Set(v.months as number[])].sort((a, b) => a - b);
  }
  if (v.description !== undefined) {
    if (typeof v.description !== 'string') return;
    const description = clean(v.description, true);
    if (description.length > SHARE_LIMITS.description) return;
    if (description) words.description = description;
  }
  return words;
}

/** A route to share, with nothing else along (no times, no heights); undefined when it isn't one. */
export function readShareDraft(v: unknown): ShareDraft | undefined {
  const words = readSharedWords(v);
  if (!words || !isObject(v) || !isId(v.origin) || !Array.isArray(v.points)) return;
  if (v.points.length < 2 || v.points.length > SHARE_LIMITS.points) return;
  const points: LatLon[] = [];
  for (const p of v.points) {
    if (!isObject(p) || typeof p.lat !== 'number' || typeof p.lon !== 'number') return;
    if (!(Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180)) return;
    points.push({ lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5) }); // to about a metre
  }
  // One over half the world, or round its back, is no route.
  if (routeSquares(points).length > SHARE_LIMITS.squares) return;
  return { ...words, origin: v.origin, points };
}
