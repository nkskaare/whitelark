// Munter timing and the conditions along a route, from the time slider's time. Shared by the route card (stats,
// legs) and the profile under the timeline.
import { useMemo } from 'react';
import {
  legStats,
  munterHours,
  pausesH,
  routeStats,
  withPauses,
  type AreaBundle,
  type Route,
  type WeatherGrid,
} from '@whitelark/core';
import { conditionsAlong } from './along';
import type { RouteProfilePoint } from './profile';

export type RouteTiming = ReturnType<typeof useRouteTiming>;

export function useRouteTiming(
  route: Route | undefined,
  profile: RouteProfilePoint[] | undefined,
  bundle: AreaBundle | undefined,
  grid: WeatherGrid | undefined,
  start: number,
) {
  const pace = route?.pace,
    points = route?.points;
  /** Moving only: what a leg takes. */
  const moving = useMemo(() => (profile && pace ? munterHours(profile, pace) : undefined), [profile, pace]);
  const hours = useMemo(
    () => (profile && moving && points ? withPauses(profile, moving, points) : undefined),
    [profile, moving, points],
  );
  const legs = useMemo(() => (profile && moving ? legStats(profile, moving) : []), [profile, moving]);
  const along = useMemo(
    () => (profile && hours && bundle && grid ? conditionsAlong(bundle, grid, profile, hours, start) : undefined),
    [bundle, grid, profile, hours, start],
  );
  const legEnds = useMemo(() => {
    if (!profile) return [];
    const ends = [0];
    for (let i = 1; i < profile.length; i++)
      if (i === profile.length - 1 || profile[i + 1].leg !== profile[i].leg) ends.push(i);
    return ends;
  }, [profile]);
  const stats = profile && hours ? routeStats(profile, hours) : undefined;
  return { hours, legs, along, legEnds, stats, start, pauses: points ? pausesH(points) : 0 };
}

export const km = (m: number) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
/** Hours as 4:05, rounded to the minute first, so that 2.999 is 3:00. */
export const hm = (h: number) => {
  const min = Math.round(h * 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
};
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const dayClock = (ms: number, ref: number) =>
  new Date(ms).toDateString() === new Date(ref).toDateString()
    ? clock(ms)
    : `${new Date(ms).toLocaleDateString('en-GB', { weekday: 'short' })} ${clock(ms)}`;
