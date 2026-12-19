// Sun at one point through time, for the timeline: the point's horizon (terrain all around, 15 km) against the
// sun's path, the slope's own facing, and cloud cover. The same bands and colours as the sun layer on the map.
import { sunPosition, sunValue, sunContrast, sunColor, twilightValue, type Rgba, type Scale } from '@whitelark/core';
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { queryClient } from './data/query';
import { useSettled } from './data/useSettled';
import { HORIZON_STEPS, pointHorizon } from './map/analysisProtocol';

export type PointSky = { lat: number; lon: number; tan: Float32Array; slopeDeg: number; aspectDeg: number };
export type SunSeries = { start: number; step: number; colours: Rgba[] };

const R = Math.PI / 180;
export const SUN_SERIES_STEP = 10 * 60e3;

/** Band value (SUN_BANDS) for a point at a time, and whether it is in direct sun. */
export function sunAtPoint(p: PointSky, t: number) {
  const sun = sunPosition(t, p.lat, p.lon);
  if (sun.altitude <= 0) return { v: twilightValue(sun.altitude), lit: false }; // night, or twilight's shade
  const a = Math.round((sun.azimuth / 360) * HORIZON_STEPS) % HORIZON_STEPS;
  const blocked = Math.tan(sun.altitude * R) < p.tan[a];
  const sl = p.slopeDeg * R,
    z = (90 - sun.altitude) * R;
  const inc = Math.cos(z) * Math.cos(sl) + Math.sin(z) * Math.sin(sl) * Math.cos((sun.azimuth - p.aspectDeg) * R);
  const full = Math.sin((sun.altitude + 30) * R);
  return { v: sunValue(inc, full, blocked && inc > 0), lit: inc > 0 && !blocked };
}

/** Every 10 minutes from start to end: the colour (band × cloud contrast). */
export function sunSeries(
  p: PointSky,
  start: number,
  end: number,
  scale: Scale,
  cloudAt: (t: number) => number,
): SunSeries {
  const step = SUN_SERIES_STEP,
    colours: Rgba[] = [];
  for (let t = start; t <= end; t += step) {
    const cover = cloudAt(t);
    colours.push(sunColor(scale, sunAtPoint(p, t).v, Number.isFinite(cover) ? sunContrast(cover / 100) : 1));
  }
  return { start, step, colours };
}

/** Hours of direct sun (terrain and the slope's facing; cloud aside) between two times. */
export function sunHours(p: PointSky, from: number, to: number) {
  let n = 0;
  for (let t = from + SUN_SERIES_STEP / 2; t < to; t += SUN_SERIES_STEP) if (sunAtPoint(p, t).lit) n++;
  return (n * SUN_SERIES_STEP) / 3600e3;
}

/** Local midnight before t. */
export const dayStart = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** A place's horizon, slope and aspect (to ~10 m): worked out once per place and kept a while. */
const skyQuery = (lat: number, lon: number) =>
  queryOptions({
    queryKey: ['sky', lat.toFixed(4), lon.toFixed(4)],
    // Never cancelled: the route's sun may wait on the same place (as before).
    queryFn: () => pointHorizon(lat, lon, new AbortController().signal).then((h): PointSky => ({ ...h, lat, lon })),
    staleTime: Infinity,
    gcTime: 30 * 60e3,
  });
export const skyAt = (lat: number, lon: number) => queryClient.fetchQuery(skyQuery(lat, lon));

/** The horizon of a place, once it is known; asked for once the place has held for 150 ms. */
export function useSky(at?: { lat: number; lon: number }) {
  const key = at ? `${at.lat.toFixed(4)},${at.lon.toFixed(4)}` : '';
  const ask = useSettled(at, key, 150);
  const sky = useQuery(ask ? skyQuery(ask.lat, ask.lon) : { queryKey: ['sky', ''], queryFn: skipToken }).data;
  return sky && at && Math.abs(sky.lat - at.lat) < 1e-4 && Math.abs(sky.lon - at.lon) < 1e-4 ? sky : undefined;
}

/** Hours as the timeline writes them: 4½, 0, 10. */
export const fmtHours = (h: number) => {
  const r = Math.round(h * 2) / 2;
  return `${Math.floor(r) || (r % 1 ? '' : 0)}${r % 1 ? '½' : ''}`;
};
