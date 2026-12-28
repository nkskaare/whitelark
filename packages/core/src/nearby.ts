// The observations worth a look near a point or along a route: recent and near ones first. A fresh observation a bit
// further away beats an old one next door; both count equally at their limits (`radiusM`, `maxAgeH`). And the routes
// near a point (`nearbyRoutes`), the nearest first.
import type { LatLon, Observation } from './domain';
import { distanceM, type Route } from './route';
import { libraryId } from './sync';
import type { LibraryRoute } from './routeLibrary';

export type NearbyObservation = {
  obs: Observation;
  /** From the point, or from the nearest part of the route (m). */
  distanceM: number;
  /** Along the route to the nearest part (m); only for routes. */
  alongM?: number;
  ageH: number;
};

const M_PER_DEG = 111320;

/** Distance from p to the segment a–b, and how far along it the nearest point is (flat projection; fine at km scale). */
function toSegment(p: LatLon, a: LatLon, b: LatLon) {
  const cos = Math.cos((p.lat * Math.PI) / 180);
  const ax = (a.lon - p.lon) * cos * M_PER_DEG,
    ay = (a.lat - p.lat) * M_PER_DEG;
  const bx = (b.lon - p.lon) * cos * M_PER_DEG,
    by = (b.lat - p.lat) * M_PER_DEG;
  const dx = bx - ax,
    dy = by - ay,
    l2 = dx * dx + dy * dy;
  const f = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { d: Math.hypot(ax + dx * f, ay + dy * f), f };
}

/** Distance from p to a line through `pts`, and how far along it. */
export function distanceToLine(p: LatLon, pts: LatLon[]): { distanceM: number; alongM: number } {
  if (pts.length === 1) return { distanceM: distanceM(p, pts[0]), alongM: 0 };
  let best = { distanceM: Infinity, alongM: 0 },
    run = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = distanceM(pts[i - 1], pts[i]),
      { d, f } = toSegment(p, pts[i - 1], pts[i]);
    if (d < best.distanceM) best = { distanceM: d, alongM: run + f * seg };
    run += seg;
  }
  return best;
}

/**
 * Observations within `radiusM` of a point or a route and at most `maxAgeH` old at `now`, best first: ranked by
 * distance / radius + age / max age.
 */
export function nearbyObservations(
  obs: Observation[],
  target: LatLon | LatLon[],
  now: number,
  { radiusM = Array.isArray(target) ? 5000 : 10000, maxAgeH = 7 * 24, limit = 5 } = {},
): NearbyObservation[] {
  const line = Array.isArray(target) ? target : undefined;
  if (line && !line.length) return [];
  const out: (NearbyObservation & { score: number })[] = [];
  for (const o of obs) {
    const ageH = (now - Date.parse(o.time)) / 3.6e6;
    if (!(ageH <= maxAgeH) || ageH < -1) continue;
    const d = line
      ? distanceToLine(o.position, line)
      : { distanceM: distanceM(o.position, target as LatLon), alongM: undefined };
    if (d.distanceM > radiusM) continue;
    out.push({
      obs: o,
      distanceM: d.distanceM,
      ...(d.alongM != null ? { alongM: d.alongM } : {}),
      ageH: Math.max(0, ageH),
      score: d.distanceM / radiusM + Math.max(0, ageH) / maxAgeH,
    });
  }
  return out
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ score: _, ...n }) => n);
}

/** `mine`: one of the user's own, else a ready-made one. */
export type NearbyRoute = { distanceM: number } & (
  | { mine: Route; found?: undefined }
  | { found: LibraryRoute; mine?: undefined }
);

/**
 * The routes that pass within `radiusM` of a point, the nearest first: at most `limit` of the user's own and as many
 * ready-made ones, or theirs would drown where many trails meet. A ready-made one the user has a copy of is there
 * once, as theirs. One that came in several parts (`partial`, a part per map square) is as near as its nearest part.
 */
export function nearbyRoutes(
  mine: Route[],
  found: LibraryRoute[],
  target: LatLon,
  { radiusM = 5000, limit = 5 } = {},
): NearbyRoute[] {
  const off = (lines: LatLon[][]) =>
    Math.min(...lines.filter((l) => l.length).map((l) => distanceToLine(target, l).distanceM));
  const copied = new Set(mine.map((r) => libraryId(r.from)));
  const nearest = new Map<string, NearbyRoute>();
  const add = (id: string, r: NearbyRoute) => {
    if (r.distanceM <= radiusM && r.distanceM < (nearest.get(id)?.distanceM ?? Infinity)) nearest.set(id, r);
  };
  for (const r of mine) add(r.id, { mine: r, distanceM: off([r.points]) });
  for (const r of found) if (!copied.has(r.id)) add(r.id, { found: r, distanceM: off(r.lines) });
  const sorted = [...nearest.values()].sort((a, b) => a.distanceM - b.distanceM);
  const most = (own: boolean) => sorted.filter((r) => !!r.mine === own).slice(0, limit);
  const kept = new Set([...most(true), ...most(false)]);
  return sorted.filter((r) => kept.has(r));
}
