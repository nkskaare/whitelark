// Ready-made routes from others (docs/PLAN-routes.md): one type for every source, the port each source fills, and what
// turns such a route into one of the user's own. Nothing here knows any source: each has its adapter
// (packages/adapters), which maps to these types. A route's line may come in parts, so joinParts() finds the one to follow.
import type { BBox, LatLon } from './domain';
import type { ReportMark } from './report';
import {
  BESIDE,
  distanceM,
  esc,
  gpxFile,
  MUNTER_FOOT,
  MUNTER_SKI,
  PACE_BIKE,
  PACE_MTB,
  PACE_RUN,
  simplify,
  type Pace,
  type Route,
} from './route';

/** What you do on it. */
export type Activity =
  | 'ski-tour' //   on skins, off the tracks
  | 'ski-track' //  marked or groomed cross-country
  | 'snowshoe'
  | 'hike'
  | 'run'
  | 'bike' //       on roads and cycle paths
  | 'mtb' //        mountain biking
  | 'paddle'
  | 'climb'
  | 'other';
export const ACTIVITIES = [
  'ski-tour',
  'ski-track',
  'snowshoe',
  'hike',
  'run',
  'bike',
  'mtb',
  'paddle',
  'climb',
  'other',
] as const satisfies Activity[];

export type RouteMeta = {
  /** A route may suit several: the first is the main one. */
  activities: Activity[];
  /** Months it is meant for, 1–12, only where the source (or the user) says so. See routeSeason(). */
  months?: number[];
  /** The source's own grade, never converted to another scale. The scale's name and what it means are the adapter's words. */
  grade?: { value: string; scale: string; about?: string };
  shape?: 'one-way' | 'there-and-back' | 'loop';
  marked?: boolean;
  groomed?: boolean;
  target?: { name: string; elevation?: number };
  /** What the source says, in metres and hours (`hours`: the whole way). The app works out its own from the terrain. */
  stated?: { ascent?: number; descent?: number; upHours?: number; downHours?: number; hours?: number };
  /** The source's own text, never translated. */
  description?: string;
  /** Shared by a person, and reported by several others as this. */
  reported?: ReportMark[];
};

/** Where a route comes from, and what may be done with it. */
export type RouteCredit = {
  /** The source registry's id, or 'user' for one a person shared. */
  source: string;
  /** Its id there, to ask for it again. */
  sourceId?: string;
  author?: string;
  /** The id others know a person by who shared one: their tag may change. */
  authorId?: string;
  /** When that person shared it, ISO 8601. */
  shared?: string;
  licence: string;
  attribution: string;
  /** The page about this route. */
  url?: string;
};

export type LibraryRoute = {
  /** `<source>:<id there>`. */
  id: string;
  /** Absent when the source has none (the adapter leaves out words that only say so). */
  name?: string;
  /** In parts, as the source gives it. */
  lines: LatLon[][];
  /** Asked for by box, these are only the parts near it: `byId` has them all. */
  partial?: true;
  meta: RouteMeta;
  credit: RouteCredit;
  /** Shared by a person: how many others gave it a heart. */
  hearts?: number;
};

/** The source of routes people share, among the others (`credit.source`). Not in the source registry: a copy may not have it. */
export const SHARED_SOURCE = 'user';
/**
 * From a mapping agency, a club or a road authority, not shared by a person. The one place that knows: official routes and
 * people's are the same in all else, and what does differ (their weight, how long they are kept) follows from this.
 */
export const isOfficial = (from: Pick<RouteCredit, 'source'>) => from.source !== SHARED_SOURCE;

/** From this many hearts a route counts as much as an official one. */
const MANY_HEARTS = 50;
/**
 * 0 to 1: how much a route counts, and how strongly it is drawn. Official ones as the most popular of people's. By its own hearts
 * alone, not the routes around it, so that it looks the same everywhere. The first hearts count for the most.
 */
export const routeWeight = (r: Pick<LibraryRoute, 'credit' | 'hearts'>) =>
  isOfficial(r.credit) ? 1 : Math.min(1, Math.log1p(r.hearts ?? 0) / Math.log1p(MANY_HEARTS));

/** Seconds an answer about a source's routes may be kept: a day, but one a person shared may be taken down. */
export const routesKeptS = (source: string) => (isOfficial({ source }) ? 86_400 : 300);

/** Port: ready-made routes. One adapter per upstream API, and one for our own database of those people share. */
export interface RouteSource {
  readonly id: string;
  /** Every route that touches the box; whole, or marked `partial`. */
  inBox(q: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]>;
  /** One whole route, by its id at the source (`credit.sourceId`). */
  byId(q: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined>;
}

const WINTER = [12, 1, 2, 3, 4, 5],
  SUMMER = [6, 7, 8, 9, 10];
/** The months an activity is usual in our mountains. None for those that differ too much from place to place. */
const USUAL: Partial<Record<Activity, number[]>> = {
  'ski-tour': WINTER,
  'ski-track': WINTER,
  snowshoe: WINTER,
  hike: SUMMER,
  run: SUMMER,
  bike: SUMMER,
  mtb: SUMMER,
  paddle: SUMMER,
};

/**
 * The months of a route, for the season filter: the source's, or else those usual for its activities. `stated` tells
 * them apart, as the app must: usual months are our guess, and never say that a route is open or safe. Undefined when
 * neither is known: such a route belongs to every season.
 */
export function routeSeason(meta: RouteMeta): { months: number[]; stated: boolean } | undefined {
  if (meta.months?.length) return { months: [...meta.months].sort((a, b) => a - b), stated: true };
  const usual = new Set<number>();
  for (const a of meta.activities) {
    const months = USUAL[a];
    if (!months) return undefined;
    for (const m of months) usual.add(m);
  }
  return usual.size ? { months: [...usual].sort((a, b) => a - b), stated: false } : undefined;
}

export type Season = 'winter' | 'summer';
/** May and November are in neither: they come before and after either one. */
const SEASONS: Record<Season, number[]> = { winter: [12, 1, 2, 3, 4], summer: [6, 7, 8, 9, 10] };

/** Whether a route belongs to a season: some of its months are in it, or nothing says that it has another. */
export function inSeason(meta: RouteMeta, season: Season): boolean {
  const seasons = seasonsOf(meta);
  return !seasons.length || seasons.includes(season);
}

/** The seasons a route's months are in; none when nothing says so. */
export function seasonsOf(meta: RouteMeta): Season[] {
  const months = routeSeason(meta)?.months ?? [];
  return (['winter', 'summer'] as const).filter((s) => months.some((m) => SEASONS[s].includes(m)));
}

// ---------- For the map ----------

/** The map asks for routes by square: web map tiles at this zoom, about 13 km wide in the Alps and 9 km in Norway. */
export const ROUTE_ZOOM = 11;
/** How far a line on the map may lie from the source's own, in metres. */
const MAP_TOLERANCE_M = 8;

/** A route as the map draws it: fewer points, and coordinates to about a metre. Opening one asks for the whole line. */
export const thinForMap = (r: LibraryRoute): LibraryRoute => ({
  ...r,
  lines: r.lines.map((l) =>
    simplify(l, MAP_TOLERANCE_M, Infinity).map((p) => ({ lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5) })),
  ),
});

// ---------- Parts into one line ----------

export type JoinedParts = {
  /** The line to follow. */
  line: LatLon[];
  /** The rest: variants, side branches, and parts that don't meet the line. */
  rest: LatLon[][];
  /** Some parts don't meet the others: the source's line has a gap. We never bridge it. */
  gap: boolean;
};

/** Part i of the graph: from node a to node b. */
type Edge = { points: LatLon[]; a: number; b: number; length: number };

const lengthOf = (l: LatLon[]) => l.reduce((s, p, i) => (i ? s + distanceM(l[i - 1], p) : 0), 0);

/**
 * One line to follow from a route's parts, which come in any order and direction and may branch. Parts meet where
 * their ends lie within `toleranceM`, also an end on the middle of another part.
 *
 * - A plain line, a loop, or a loop with a way in (a lollipop) is followed whole.
 * - With branches, the line runs between the two ends farthest apart, the shortest way: the branches are in `rest`.
 * - Of parts that don't meet, the longest group is taken.
 *
 * It runs the way most of its length was drawn.
 */
export function joinParts(parts: LatLon[][], toleranceM = 5): JoinedParts {
  const lines = distinct(parts.filter((p) => p.length > 1));
  if (!lines.length) return { line: [], rest: [], gap: false };
  if (lines.length === 1) return { line: lines[0], rest: [], gap: false };

  const near = nearness(lines[0][0], toleranceM);
  const nodes: LatLon[] = [];
  const nodeAt = (p: LatLon) => {
    const i = nodes.findIndex((n) => near(n, p));
    return i >= 0 ? i : nodes.push(p) - 1;
  };
  const edges: Edge[] = splitWhereMet(lines, near).map((points) => ({
    points,
    a: nodeAt(points[0]),
    b: nodeAt(points[points.length - 1]),
    length: lengthOf(points),
  }));

  const groups = connected(edges, nodes.length);
  const longest = groups.reduce((best, g) => (total(edges, g) > total(edges, best) ? g : best));
  const walk = wholeWalk(edges, longest) ?? farthestWalk(edges, longest);
  const used = new Set(walk.map((s) => s.edge));
  // The direction most of its length was drawn in.
  const forward = walk.reduce((s, w) => s + (w.reversed ? -1 : 1) * edges[w.edge].length, 0) >= 0;
  const steps = forward ? walk : walk.map((s) => ({ ...s, reversed: !s.reversed })).reverse();
  const line: LatLon[] = [];
  for (const s of steps) {
    const pts = s.reversed ? [...edges[s.edge].points].reverse() : edges[s.edge].points;
    line.push(...(line.length ? pts.slice(1) : pts));
  }
  return { line, rest: edges.filter((_, i) => !used.has(i)).map((e) => e.points), gap: groups.length > 1 };
}

type Near = (a: LatLon, b: LatLon) => boolean;
/** Whether two points lie within `m` metres: flat around `at`, since it is asked for every point of every part. */
function nearness(at: LatLon, m: number): Near {
  const perLat = 111_195,
    perLon = perLat * Math.cos((at.lat * Math.PI) / 180);
  return (a, b) => {
    const dy = (a.lat - b.lat) * perLat;
    if (dy > m || dy < -m) return false;
    const dx = (a.lon - b.lon) * perLon;
    return dx * dx + dy * dy <= m * m;
  };
}

/** Each part once: sources repeat one, sometimes the other way round. */
function distinct(parts: LatLon[][]): LatLon[][] {
  const seen = new Set<string>();
  return parts.filter((p) => {
    const there = p.map((q) => `${q.lat.toFixed(6)},${q.lon.toFixed(6)}`),
      key = there.join(' ');
    if (seen.has(key)) return false;
    seen.add(key).add(there.reverse().join(' '));
    return true;
  });
}

/** Parts cut where another part ends on their middle, so that every meeting is at an end. */
function splitWhereMet(parts: LatLon[][], near: Near): LatLon[][] {
  const ends = parts.flatMap((p, part) => [p[0], p[p.length - 1]].map((at) => ({ at, part })));
  return parts.flatMap((p, part) => {
    const cuts = new Set<number>();
    for (const e of ends) {
      if (e.part === part || near(e.at, p[0]) || near(e.at, p[p.length - 1])) continue;
      // Several points in a row may be near enough: the nearest one.
      let best = -1,
        bestD = Infinity;
      for (let i = 1; i < p.length - 1; i++) {
        if (!near(e.at, p[i])) continue;
        const d = distanceM(e.at, p[i]);
        if (d < bestD) (best = i), (bestD = d);
      }
      if (best > 0) cuts.add(best);
    }
    const at = [0, ...[...cuts].sort((a, b) => a - b), p.length - 1];
    return at.slice(1).map((to, i) => p.slice(at[i], to + 1));
  });
}

const total = (edges: Edge[], group: number[]) => group.reduce((s, i) => s + edges[i].length, 0);

/** The edges in groups that hang together. */
function connected(edges: Edge[], nodeCount: number): number[][] {
  const root = Array.from({ length: nodeCount }, (_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const e of edges) root[find(e.a)] = find(e.b);
  const groups = new Map<number, number[]>();
  edges.forEach((e, i) => {
    const r = find(e.a);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });
  return [...groups.values()];
}

type Step = { edge: number; reversed: boolean };

/** For each node, the ways on from it. */
function waysFrom(edges: Edge[], group: number[]): Map<number, (Step & { to: number })[]> {
  const ways = new Map<number, (Step & { to: number })[]>();
  const add = (from: number, w: Step & { to: number }) => ways.set(from, [...(ways.get(from) ?? []), w]);
  for (const edge of group) {
    const { a, b } = edges[edge];
    add(a, { edge, reversed: false, to: b });
    add(b, { edge, reversed: true, to: a });
  }
  return ways;
}

/**
 * Every part once, in one go, where the shape is one to follow whole: a line, a loop, a lollipop. Not where two
 * branches meet twice (a variant round a hill): walking up one and down the other is not the route.
 */
function wholeWalk(edges: Edge[], group: number[]): Step[] | undefined {
  const ways = waysFrom(edges, group);
  const odd = [...ways].filter(([, w]) => w.length % 2);
  const start = odd.find(([, w]) => w.length === 1)?.[0];
  if (odd.length > 2 || (odd.length === 2 && start === undefined)) return undefined;
  // Hierholzer: walk until stuck, and put each step in place on the way back.
  const used = new Set<number>(),
    out: Step[] = [],
    stack: { node: number; by?: Step }[] = [{ node: start ?? edges[group[0]].a }];
  while (stack.length) {
    const { node, by } = stack[stack.length - 1];
    const next = ways.get(node)?.find((w) => !used.has(w.edge));
    if (next) {
      used.add(next.edge);
      stack.push({ node: next.to, by: { edge: next.edge, reversed: next.reversed } });
    } else {
      stack.pop();
      if (by) out.push(by);
    }
  }
  return out.reverse();
}

/** The shortest way between the two ends that are farthest apart along the lines. */
function farthestWalk(edges: Edge[], group: number[]): Step[] {
  const ways = waysFrom(edges, group);
  const loose = [...ways].filter(([, w]) => w.length === 1).map(([n]) => n);
  const ends = loose.length > 1 ? loose : [...ways.keys()];
  let best: Step[] = [],
    bestD = -1;
  for (const from of ends) {
    // Dijkstra; a route has at most a few hundred nodes, so the nearest open one is simply looked up.
    const dist = new Map([[from, 0]]),
      by = new Map<number, Step & { from: number }>(),
      open = new Set([from]);
    while (open.size) {
      let node = -1;
      for (const n of open) if (node < 0 || dist.get(n)! < dist.get(node)!) node = n;
      open.delete(node);
      for (const w of ways.get(node) ?? []) {
        const d = dist.get(node)! + edges[w.edge].length;
        if (d >= (dist.get(w.to) ?? Infinity)) continue;
        dist.set(w.to, d);
        by.set(w.to, { edge: w.edge, reversed: w.reversed, from: node });
        open.add(w.to);
      }
    }
    for (const to of ends) {
      const d = dist.get(to) ?? -1;
      if (d <= bestD) continue;
      bestD = d;
      best = [];
      for (let s = by.get(to); s; s = by.get(s.from)) best.unshift({ edge: s.edge, reversed: s.reversed });
    }
  }
  return best;
}

// ---------- Into the user's own ----------

/** Others go on foot. */
const PACES: Partial<Record<Activity, Pace>> = {
  'ski-tour': MUNTER_SKI,
  'ski-track': MUNTER_SKI,
  bike: PACE_BIKE,
  mtb: PACE_MTB,
  run: PACE_RUN,
};
/** The usual pace. A route nobody has said the activity of counts as a ski tour. */
export const paceOf = (a?: Activity): Pace => (a ? (PACES[a] ?? MUNTER_FOOT) : MUNTER_SKI);

/** One of the user's own routes as another activity, or none: with that one's pace, unless they had set their own. */
export function withActivity(r: Route, activity?: Activity): Route {
  const was = paceOf(r.meta?.activities[0]),
    untouched = r.pace.up === was.up && r.pace.down === was.down;
  return {
    ...r,
    pace: untouched ? paceOf(activity) : r.pace,
    meta: activity && { ...r.meta, activities: [activity] },
  };
}

/**
 * A library route as one of the user's own, to look at, change and save: the line to follow, thinned like an imported
 * track, with its credit kept. `gap` and `rest` say what the line leaves out (joinParts).
 */
export function openLibraryRoute(r: LibraryRoute, id: string): { route: Route } & Pick<JoinedParts, 'rest' | 'gap'> {
  const { line, rest, gap } = joinParts(r.lines);
  const route: Route = {
    id,
    name: r.name ?? 'Unnamed route',
    points: simplify(line),
    pace: paceOf(r.meta.activities[0]),
    meta: r.meta,
    from: r.credit,
  };
  return { route, rest, gap };
}

/**
 * A library route as GPX, with every point the source gives: the line to follow as a track, and what lies beside it
 * (side branches, parts across a gap) as a second one. No heights: the sources we have give none.
 */
export function libraryGpx(r: LibraryRoute): string {
  const { line, rest } = joinParts(r.lines),
    { grade, description, activities } = r.meta;
  const name = r.name ?? 'Unnamed route';
  const about = [grade && `${grade.scale}: ${grade.value}.`, description].filter(Boolean).join(' ');
  const track = (title: string, desc: string, parts: LatLon[][]) =>
    `  <trk>
    <name>${esc(title)}</name>${desc && `\n    <desc>${esc(desc)}</desc>`}
    <type>${esc(activities[0])}</type>
${parts
  .map(
    (p) =>
      `    <trkseg>\n${p.map((q) => `      <trkpt lat="${q.lat.toFixed(6)}" lon="${q.lon.toFixed(6)}"/>`).join('\n')}\n    </trkseg>\n`,
  )
  .join('')}  </trk>
`;
  return gpxFile(
    name,
    r.credit,
    track(name, about, [line]) + (rest.length ? track(`${name} (beside)`, BESIDE, rest) : ''),
  );
}
