// Routes: points on the map, sampled along their length, timed with a pace model. Pure functions: no map, no DOM.
// Elevation comes from outside (the app samples its elevation tiles), so this works with any terrain source.

import type { LatLon } from './domain';

export type Route = {
  id: string;
  name: string;
  points: LatLon[];
  /** Munter pace, see below. Per route: a group of beginners and a fast pair plan differently. */
  pace: Pace;
};

const R_EARTH = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat),
    dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}

export type RouteSample = LatLon & {
  /** Metres from the start. */
  d: number;
  /** Index of the leg (point i → i+1) this sample is on. */
  leg: number;
};

/** Points along the route every `step` metres (and at every route point), at most `maxSamples`. */
export function densify(points: LatLon[], step = 25, maxSamples = 1500): RouteSample[] {
  if (points.length === 0) return [];
  const legs = points.slice(1).map((p, i) => distanceM(points[i], p));
  const total = legs.reduce((s, x) => s + x, 0);
  const st = Math.max(step, total / maxSamples);
  const out: RouteSample[] = [{ ...points[0], d: 0, leg: 0 }];
  let d0 = 0;
  legs.forEach((len, i) => {
    const a = points[i],
      b = points[i + 1];
    const n = Math.max(1, Math.ceil(len / st));
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, d: d0 + len * f, leg: i });
    }
    d0 += len;
  });
  return out;
}

/**
 * The Munter method, the standard pace model in ski touring: effort units per hour, where 1 unit = 1 km horizontal or
 * 100 m of climbing (uphill) / 200 m of descent (downhill). Typical rates: 4 skinning up, 10 skiing down, 4 on foot.
 */
export type Pace = { up: number; down: number };
export const MUNTER_SKI: Pace = { up: 4, down: 10 };

export type ProfilePoint = RouteSample & { elevation: number };

/** Hours from the start to every sample. */
export function munterHours(p: ProfilePoint[], pace: Pace): number[] {
  const out = [0];
  for (let i = 1; i < p.length; i++) {
    const km = (p[i].d - p[i - 1].d) / 1000;
    const dz = p[i].elevation - p[i - 1].elevation;
    const hours = Number.isFinite(dz)
      ? dz >= 0
        ? (km + dz / 100) / pace.up
        : (km + -dz / 200) / pace.down
      : km / pace.up;
    out.push(out[i - 1] + hours);
  }
  return out;
}

export type RouteStats = {
  distance: number;
  ascent: number;
  descent: number;
  minElevation: number;
  maxElevation: number;
  hours: number;
};

/** Climb and descent with a small hysteresis, so elevation-model noise doesn't add up to phantom metres. */
export function routeStats(p: ProfilePoint[], hours: number[], from = 0, to = p.length - 1, noise = 3): RouteStats {
  let ascent = 0,
    descent = 0,
    ref = p[from]?.elevation ?? NaN,
    lo = Infinity,
    hi = -Infinity;
  for (let i = from; i <= to; i++) {
    const z = p[i].elevation;
    if (!Number.isFinite(z)) continue;
    lo = Math.min(lo, z);
    hi = Math.max(hi, z);
    if (!Number.isFinite(ref)) ref = z;
    if (z - ref > noise) (ascent += z - ref), (ref = z);
    else if (ref - z > noise) (descent += ref - z), (ref = z);
  }
  return {
    distance: (p[to]?.d ?? 0) - (p[from]?.d ?? 0),
    ascent: Math.round(ascent),
    descent: Math.round(descent),
    minElevation: Math.round(lo),
    maxElevation: Math.round(hi),
    hours: (hours[to] ?? 0) - (hours[from] ?? 0),
  };
}

/** Stats per leg (route point to route point). A leg starts at the last sample of the leg before. */
export function legStats(p: ProfilePoint[], hours: number[]): RouteStats[] {
  const legs: RouteStats[] = [];
  for (let i = 1; i < p.length; ) {
    const leg = p[i].leg;
    let j = i;
    while (j + 1 < p.length && p[j + 1].leg === leg) j++;
    legs.push(routeStats(p, hours, i - 1, j));
    i = j + 1;
  }
  return legs;
}

/** Douglas–Peucker in metres (local flat projection): keeps the shape, drops the thousands of GPS points. */
export function simplify(points: LatLon[], toleranceM = 15, maxPoints = 300): LatLon[] {
  if (points.length <= 2) return points;
  const lat0 = rad(points[0].lat);
  const xy = points.map((p) => [rad(p.lon) * Math.cos(lat0) * R_EARTH, rad(p.lat) * R_EARTH]);
  const run = (tol: number) => {
    const keep = new Uint8Array(points.length);
    keep[0] = keep[points.length - 1] = 1;
    const stack: [number, number][] = [[0, points.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const [ax, ay] = xy[a],
        [bx, by] = xy[b];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      let worst = -1,
        wd = 0;
      for (let i = a + 1; i < b; i++) {
        const dd = Math.abs((bx - ax) * (ay - xy[i][1]) - (ax - xy[i][0]) * (by - ay)) / len;
        if (dd > wd) (wd = dd), (worst = i);
      }
      if (worst >= 0 && wd > tol) (keep[worst] = 1), stack.push([a, worst], [worst, b]);
    }
    return points.filter((_, i) => keep[i]);
  };
  let tol = toleranceM,
    out = run(tol);
  while (out.length > maxPoints) out = run((tol *= 1.6));
  return out;
}

// ---------- GPX ----------

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([-0-9.eE+]+)["']`))?.[1];

/** Track, route or waypoints from a GPX file (first one found, in that order). Recorded tracks are simplified. */
export function parseGpx(text: string): { name?: string; points: LatLon[] } {
  const raw = text.match(/<name>\s*(?:<!\[CDATA\[)?([^<\]]*)/)?.[1]?.trim();
  const name =
    raw?.replace(
      /&(lt|gt|amp|quot|apos);/g,
      (_, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e as string]!,
    ) || undefined;
  for (const kind of ['trkpt', 'rtept', 'wpt']) {
    const pts = [...text.matchAll(new RegExp(`<${kind}\\b[^>]*>`, 'g'))]
      .map((m) => ({ lat: Number(attr(m[0], 'lat')), lon: Number(attr(m[0], 'lon')) }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (pts.length) return { name, points: kind === 'trkpt' ? simplify(pts) : pts };
  }
  throw new Error('No track, route or waypoints in this GPX file');
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

/** GPX 1.1 with the route points as a route, and (if given) the sampled profile as a track with elevations and times. */
export function toGpx(route: Route, profile?: { p: ProfilePoint[]; times?: number[] }): string {
  const rte = route.points.map((p) => `    <rtept lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"/>`).join('\n');
  const trk = profile
    ? `  <trk><name>${esc(route.name)}</name><trkseg>\n` +
      profile.p
        .map(
          (s, i) =>
            `    <trkpt lat="${s.lat.toFixed(6)}" lon="${s.lon.toFixed(6)}">` +
            (Number.isFinite(s.elevation) ? `<ele>${s.elevation.toFixed(0)}</ele>` : '') +
            (profile.times ? `<time>${new Date(profile.times[i]).toISOString()}</time>` : '') +
            '</trkpt>',
        )
        .join('\n') +
      '\n  </trkseg></trk>\n'
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Whitelark" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(route.name)}</name></metadata>
  <rte><name>${esc(route.name)}</name>
${rte}
  </rte>
${trk}</gpx>
`;
}
