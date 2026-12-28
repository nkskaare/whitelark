// Climb and time of the user's routes, for their list: worked out from the terrain along each, once, as the route card
// does it, and remembered on the device until the route's points, pauses or pace change.
import { useEffect, useState } from 'react';
import { munterHours, pausesH, routeStats, type Route } from '@whitelark/core';
import { profileOf } from './profile';

export type RouteSummary = { ascent: number; descent: number; hours: number };
type Kept = Record<string, RouteSummary & { of: string }>;

const KEY = 'whitelark.route.summaries';
const read = (): Kept => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Kept;
  } catch {
    return {};
  }
};

/** Changes with what the numbers are made from: a short hash, as a GPX track has many points. */
function versionOf({ points, pace }: Route): string {
  let h = 5381;
  for (const c of points.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(';'))
    h = (h * 33 + c.charCodeAt(0)) | 0;
  const rest = pausesH(points);
  return `${points.length}/${h}/${pace.up}/${pace.down}${rest ? `/${rest}` : ''}`;
}

/** One route at a time, while the list shows. Without terrain (offline) a route has none, and is tried again next time. */
export function useRouteSummaries(routes: Route[]): (r: Route) => RouteSummary | undefined {
  const [kept, setKept] = useState(read);
  useEffect(() => {
    let stop = false;
    (async () => {
      let all = Object.fromEntries(Object.entries(read()).filter(([id]) => routes.some((r) => r.id === id)));
      for (const r of routes) {
        const of = versionOf(r);
        if (r.points.length < 2 || all[r.id]?.of === of) continue;
        const profile = await profileOf(r.points);
        if (stop) return;
        if (profile.some((p) => !Number.isFinite(p.elevation))) continue;
        const { ascent, descent, hours } = routeStats(profile, munterHours(profile, r.pace));
        all = { ...all, [r.id]: { of, ascent, descent, hours: hours + pausesH(r.points) } };
        localStorage.setItem(KEY, JSON.stringify(all));
        setKept(all);
      }
    })();
    return () => {
      stop = true;
    };
  }, [routes]);
  return (r) => (kept[r.id]?.of === versionOf(r) ? kept[r.id] : undefined);
}
