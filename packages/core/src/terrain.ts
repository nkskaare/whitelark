// Pure terrain analysis over an elevation raster. No map library, no DOM:
// the same code can later move to a shader or a native renderer.
import { ASPECTS, type Aspect, type AvalancheProblem, type ElevationBand } from './domain';

export type ElevationRaster = {
  width: number;
  height: number;
  /** Metres, row-major. */
  data: Float32Array;
  /** Ground distance per pixel, metres. */
  pixelSizeM: number;
};

export type TerrainCell = { slopeDeg: number; aspectDeg: number; elevation: number };

/** Slope and aspect per pixel (Horn's method, edges clamped). Aspect: 0 = north, clockwise. */
export function analyseTerrain(r: ElevationRaster): { slope: Float32Array; aspect: Float32Array } {
  const { width: w, height: h, data, pixelSizeM: s } = r;
  const slope = new Float32Array(w * h);
  const aspect = new Float32Array(w * h);
  const at = (x: number, y: number) =>
    data[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x + 1, y - 1);
      const d = at(x - 1, y), f = at(x + 1, y);
      const g = at(x - 1, y + 1), hh = at(x, y + 1), i = at(x + 1, y + 1);
      const dzdx = (c + 2 * f + i - (a + 2 * d + g)) / (8 * s); // + east
      const dzdy = (g + 2 * hh + i - (a + 2 * b + c)) / (8 * s); // + south
      const k = y * w + x;
      slope[k] = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
      // Downslope direction: the side the slope faces.
      const deg = (Math.atan2(dzdx, -dzdy) * 180) / Math.PI; // 0 = north
      aspect[k] = (deg + 180 + 360) % 360;
    }
  }
  return { slope, aspect };
}

export function aspectSector(aspectDeg: number): Aspect {
  return ASPECTS[Math.round(aspectDeg / 45) % 8];
}

export function inBand(elevation: number, band: ElevationBand): boolean {
  switch (band.kind) {
    case 'all': return true;
    case 'above': return elevation >= band.m;
    case 'below': return elevation <= band.m;
    case 'between': return elevation >= band.lower && elevation <= band.upper;
    case 'outside': return elevation <= band.lower || elevation >= band.upper;
  }
}

/** Avalanche terrain starts around 30°. Returns matching problems for one cell. */
export function matchingProblems(cell: TerrainCell, problems: AvalancheProblem[], minSlope = 30) {
  if (cell.slopeDeg < minSlope) return [];
  const sector = aspectSector(cell.aspectDeg);
  return problems.filter((p) => p.aspects.includes(sector) && inBand(cell.elevation, p.elevation));
}

/** Classic slope-angle classes used on ski touring maps. */
export function slopeClass(slopeDeg: number): 0 | 1 | 2 | 3 | 4 {
  if (slopeDeg < 27) return 0;
  if (slopeDeg < 30) return 1;
  if (slopeDeg < 35) return 2;
  if (slopeDeg < 40) return 3;
  return 4;
}
