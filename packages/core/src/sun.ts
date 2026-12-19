// The sun: where it is at a time and place, and whether it reaches a piece of terrain (facing it, and not behind a
// ridge). Pure functions; the map adapter feeds them elevation tiles.

import { scaleColor, type Rgba, type Scale } from './scales';

const RAD = Math.PI / 180;

/**
 * Sun position (NOAA's simplified algorithm, good to about a tenth of a degree).
 * azimuth: degrees clockwise from north. altitude: degrees above the horizon (negative at night).
 */
export function sunPosition(t: number, lat: number, lon: number): { azimuth: number; altitude: number } {
  const d = t / 86400e3 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD; // mean anomaly
  const q = 280.459 + 0.98564736 * d; // mean longitude
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * RAD; // obliquity
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lon) * RAD - ra; // hour angle
  const phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { azimuth: (az / RAD + 360) % 360, altitude: alt / RAD };
}

/** How squarely the sun hits a slope: cos of the angle to the slope's normal, 0 when the slope faces away. */
export function incidence(slopeDeg: number, aspectDeg: number, sun: { azimuth: number; altitude: number }): number {
  if (sun.altitude <= 0) return 0;
  const s = slopeDeg * RAD,
    z = (90 - sun.altitude) * RAD;
  const c = Math.cos(z) * Math.cos(s) + Math.sin(z) * Math.sin(s) * Math.cos((sun.azimuth - aspectDeg) * RAD);
  return Math.max(0, c);
}

/**
 * Is a point in the shadow of terrain between it and the sun? Walks towards the sun and checks whether the ground
 * rises above the sun's ray. `elevAt` gives terrain height (m) at a distance (m) along the way; NaN where unknown.
 */
export function inShadow(
  elevAt: (distM: number) => number,
  z0: number,
  altitudeDeg: number,
  maxDistM: number,
  stepM: number,
): boolean {
  if (altitudeDeg <= 0) return true;
  const tanA = Math.tan(altitudeDeg * RAD);
  for (let dist = stepM; dist <= maxDistM; dist += stepM * (1 + dist / 4000)) {
    const z = elevAt(dist);
    if (z > z0 + dist * tanA + 2) return true;
  }
  return false;
}

/**
 * Sun on the terrain in two dimensions: a band value (which kind of light) and contrast (how much cloud lets the
 * difference show). Band values, each with their own colours in the 'sun' scale:
 * - 0: night (the sun more than TWILIGHT_DEG below the horizon). In twilight (less than that below) every slope
 *   is in shade: the 'away' colours, deep at the start of twilight and lighter towards sunrise (twilightValue).
 * - away 0.12–0.28: the slope faces away from the sun (deepest where it faces straight away).
 * - shadow 0.34–0.46: the slope faces the sun but a ridge blocks it (stronger where the sun would hit squarely).
 * - lit 0.55–1: in direct sun, by how squarely it hits.
 * - diffuse 0.5: the colour every band fades to as cloud thickens: under overcast, sun and shade look alike
 *   (flat light).
 */
export const SUN_BANDS = { night: 0, away: [0.12, 0.28], shadow: [0.34, 0.46], diffuse: 0.5, lit: [0.55, 1] } as const;
/** Civil twilight: the sun up to this far below the horizon still lights the land (no headlamp needed). */
export const TWILIGHT_DEG = 6;
/** The band value with the sun at or below the horizon: night, or in twilight a shade growing lighter to sunrise. */
export function twilightValue(altitudeDeg: number): number {
  if (altitudeDeg <= -TWILIGHT_DEG) return SUN_BANDS.night;
  const q = Math.min(1, (altitudeDeg + TWILIGHT_DEG) / TWILIGHT_DEG);
  return SUN_BANDS.away[0] + (SUN_BANDS.away[1] - SUN_BANDS.away[0]) * q;
}
/** Steps of contrast in the colour table (rows of 256 band values each). */
export const SUN_CONTRAST_STEPS = 16;

/** `inc`: cos of the angle between sun and slope normal (negative facing away); `full`: inc that counts as full sun;
 * `blocked`: in a cast shadow. */
export function sunValue(inc: number, full: number, blocked: boolean): number {
  const B = SUN_BANDS;
  if (inc <= 0) return B.away[1] + (B.away[1] - B.away[0]) * Math.max(-1, inc);
  const q = Math.min(1, inc / full);
  if (blocked) return B.shadow[0] + (B.shadow[1] - B.shadow[0]) * q;
  return B.lit[0] + (B.lit[1] - B.lit[0]) * q;
}

/** How much of the sun/shade contrast cloud cover (0–1) leaves: thin cloud barely matters, overcast flattens it. */
export const sunContrast = (cover: number) => 1 - Math.min(1, Math.max(0, cover)) ** 1.5;

/** The colour for a band value at a contrast: the band's colour faded towards diffuse light (night stays night). */
export function sunColor(scale: Scale, v: number, contrast: number): Rgba {
  const c = scaleColor(scale, v);
  if (v < SUN_BANDS.away[0] || contrast >= 1) return c;
  const d = scaleColor(scale, SUN_BANDS.diffuse),
    t = Math.max(0, contrast);
  return [0, 1, 2, 3].map((i) => Math.round(d[i] + (c[i] - d[i]) * t)) as Rgba;
}

/** The whole sun colour table: SUN_CONTRAST_STEPS rows (contrast 0 → 1) of 256 band values, as RGBA words. */
export function sunTable(scale: Scale): Uint32Array<ArrayBuffer> {
  const n = SUN_CONTRAST_STEPS,
    lut = new Uint32Array(256 * n),
    bytes = new Uint8ClampedArray(lut.buffer);
  for (let r = 0; r < n; r++)
    for (let i = 0; i < 256; i++) bytes.set(sunColor(scale, i / 255, r / (n - 1)), 4 * (r * 256 + i));
  return lut;
}
