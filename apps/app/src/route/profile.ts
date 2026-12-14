// Elevation profile along a route: samples every ~25 m, each with terrain from the elevation tiles
// (online or the offline pack). Recomputed when the route or the elevation source changes.
import { useEffect, useState } from 'react';
import { densify, type LatLon, type ProfilePoint } from '@whitelark/core';
import { terrainAt } from '../map/analysisProtocol';

export type RouteProfilePoint = ProfilePoint & { slopeDeg: number; aspectDeg: number };

export function useRouteProfile(points: LatLon[], demKey: string): RouteProfilePoint[] | undefined {
  const [profile, setProfile] = useState<RouteProfilePoint[]>();
  const key = points.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(';');
  useEffect(() => {
    let live = true;
    if (points.length < 2) return void setProfile(undefined);
    // Short delay: dragging a point fires many changes.
    const timer = setTimeout(async () => {
      const samples = densify(points);
      const terrain = await Promise.all(samples.map((s) => terrainAt(s.lat, s.lon).catch(() => undefined)));
      if (!live) return;
      setProfile(samples.map((s, i) => ({
        ...s,
        elevation: terrain[i]?.elevation ?? NaN,
        slopeDeg: terrain[i]?.slopeDeg ?? NaN,
        aspectDeg: terrain[i]?.aspectDeg ?? NaN,
      })));
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, demKey]);
  return profile;
}
