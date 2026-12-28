// Elevation profile along a route: samples every ~25 m, each with terrain from the elevation tiles
// (online or the offline pack). Recomputed when the route or the elevation source changes.
import { skipToken, useQuery } from '@tanstack/react-query';
import { useSettled } from '../data/useSettled';
import { densify, type LatLon, type ProfilePoint } from '@whitelark/core';
import { terrainAt } from '../map/analysisProtocol';

export type RouteProfilePoint = ProfilePoint & { slopeDeg: number; aspectDeg: number };

/** The terrain along a line; NaN where there is none to be had. */
export async function profileOf(points: LatLon[]): Promise<RouteProfilePoint[]> {
  const samples = densify(points);
  const terrain = await Promise.all(samples.map((s) => terrainAt(s.lat, s.lon).catch(() => undefined)));
  return samples.map((s, i) => ({
    ...s,
    elevation: terrain[i]?.elevation ?? NaN,
    slopeDeg: terrain[i]?.slopeDeg ?? NaN,
    aspectDeg: terrain[i]?.aspectDeg ?? NaN,
  }));
}

/** `of`: which route it is. Its last profile stays while a changed one is worked out; another route's never shows. */
export function useRouteProfile(points: LatLon[], of: string, demKey: string): RouteProfilePoint[] | undefined {
  const key = points.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(';');
  // Asked for once the route has held for 120 ms: dragging a point fires many changes. The points go with their key,
  // so that a profile is never kept under the key of other points.
  const settled = useSettled(points.length < 2 ? undefined : { of, key, points }, `${of}/${key}`, 120);
  const ask = settled?.of === of ? settled : undefined;
  return useQuery({
    queryKey: ['route-profile', of, ask?.key, demKey],
    queryFn: ask ? () => profileOf(ask.points) : skipToken,
    placeholderData: (last: RouteProfilePoint[] | undefined, query) =>
      ask && query?.queryKey[1] === of ? last : undefined,
    staleTime: Infinity,
    gcTime: 60e3,
  }).data;
}
