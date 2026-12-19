// Elevation profile along a route: samples every ~25 m, each with terrain from the elevation tiles
// (online or the offline pack). Recomputed when the route or the elevation source changes.
import { keepPreviousData, skipToken, useQuery } from '@tanstack/react-query';
import { useSettled } from '../data/useSettled';
import { densify, type LatLon, type ProfilePoint } from '@whitelark/core';
import { terrainAt } from '../map/analysisProtocol';

export type RouteProfilePoint = ProfilePoint & { slopeDeg: number; aspectDeg: number };

export function useRouteProfile(points: LatLon[], demKey: string): RouteProfilePoint[] | undefined {
  const key = points.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(';');
  // Asked for once the route has held for 120 ms: dragging a point fires many changes.
  const ask = useSettled(points.length < 2 ? undefined : points, key, 120);
  return useQuery({
    queryKey: ['route-profile', ask && key, demKey],
    queryFn: ask
      ? async () => {
          const samples = densify(ask);
          const terrain = await Promise.all(samples.map((s) => terrainAt(s.lat, s.lon).catch(() => undefined)));
          return samples.map((s, i) => ({
            ...s,
            elevation: terrain[i]?.elevation ?? NaN,
            slopeDeg: terrain[i]?.slopeDeg ?? NaN,
            aspectDeg: terrain[i]?.aspectDeg ?? NaN,
          }));
        }
      : skipToken,
    // The last profile stays while the next is worked out.
    placeholderData: ask ? keepPreviousData : undefined,
    staleTime: Infinity,
    gcTime: 60e3,
  }).data;
}
