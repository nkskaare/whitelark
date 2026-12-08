// The sun: where it is at a time and place, and whether it reaches a piece of terrain (facing it, and not behind a
// ridge). Pure functions; the map adapter feeds them elevation tiles.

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
  const ha = ((gmst * 15 + lon) * RAD - ra); // hour angle
  const phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { azimuth: ((az / RAD) + 360) % 360, altitude: alt / RAD };
}

/** How squarely the sun hits a slope: cos of the angle to the slope's normal, 0 when the slope faces away. */
export function incidence(slopeDeg: number, aspectDeg: number, sun: { azimuth: number; altitude: number }): number {
  if (sun.altitude <= 0) return 0;
  const s = slopeDeg * RAD, z = (90 - sun.altitude) * RAD;
  const c = Math.cos(z) * Math.cos(s) + Math.sin(z) * Math.sin(s) * Math.cos((sun.azimuth - aspectDeg) * RAD);
  return Math.max(0, c);
}

/**
 * Is a point in the shadow of terrain between it and the sun? Walks towards the sun and checks whether the ground
 * rises above the sun's ray. `elevAt` gives terrain height (m) at a distance (m) along the way; NaN where unknown.
 */
export function inShadow(elevAt: (distM: number) => number, z0: number, altitudeDeg: number, maxDistM: number, stepM: number): boolean {
  if (altitudeDeg <= 0) return true;
  const tanA = Math.tan(altitudeDeg * RAD);
  for (let dist = stepM; dist <= maxDistM; dist += stepM * (1 + dist / 4000)) {
    const z = elevAt(dist);
    if (z > z0 + dist * tanA + 2) return true;
  }
  return false;
}
