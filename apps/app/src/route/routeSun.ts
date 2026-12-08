// Direct sun along a route as you walk it: at up to 24 places along the way, their horizon against the sun at the
// time you pass (Munter timing from the time slider). Terrain and the slope's facing; cloud aside.
import { useEffect, useState } from 'react';
import { skyAt, sunAtPoint, type PointSky } from '../sunHours';
import type { RouteProfilePoint } from './profile';

const SAMPLES = 24;

export function useRouteSun(profile: RouteProfilePoint[] | undefined, time: number[] | undefined) {
  const [skies, setSkies] = useState<{ key: string; at: number[]; sky: PointSky[] }>();
  const key = profile && profile.length > 1 ? `${profile.length}/${profile[0].lat},${profile[0].lon}/${profile[profile.length - 1].lat}` : '';
  useEffect(() => {
    if (!profile || profile.length < 2) return setSkies(undefined);
    let live = true;
    const n = Math.min(SAMPLES, profile.length);
    const at = Array.from({ length: n }, (_, i) => Math.round((i * (profile.length - 1)) / (n - 1)));
    Promise.all(at.map((i) => skyAt(profile[i].lat, profile[i].lon)))
      .then((sky) => live && setSkies({ key, at, sky }))
      .catch(() => undefined);
    return () => { live = false; };
  }, [key]);
  if (!skies || skies.key !== key || !time || !profile) return undefined;
  // Each step along the profile takes the sun of the nearest sampled place at the time it is passed.
  let sun = 0, total = 0;
  for (let k = 0; k < time.length - 1; k++) {
    const dt = (time[k + 1] - time[k]) / 3600e3;
    let s = 0;
    while (s < skies.at.length - 1 && Math.abs(skies.at[s + 1] - k) <= Math.abs(skies.at[s] - k)) s++;
    if (sunAtPoint(skies.sky[s], (time[k] + time[k + 1]) / 2).lit) sun += dt;
    total += dt;
  }
  return { sun, total };
}
