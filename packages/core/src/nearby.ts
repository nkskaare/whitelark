// The observations worth a look near a point or along a route: recent and near ones first. A fresh observation a bit
// further away beats an old one next door; both count equally at their limits (`radiusM`, `maxAgeH`).
import type { LatLon, Observation } from './domain';
import { distanceM } from './route';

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
