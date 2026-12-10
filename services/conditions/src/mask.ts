// Where to fetch weather: cells that touch a built region's land (its outlines: for Norway Varsom's regions, with and
// without forecasts, which cover the mainland and Svalbard; else the country's outline or the box). Sea and land outside the regions
// cost calls and show nothing the app uses, so they stay empty.
import { cellSize, pointInRing, type BBox } from '@snowy/core';

type Ring = { ring: [number, number][]; bbox: BBox };

export class LandMask {
  private rings: Ring[];

  constructor(rings: [number, number][][]) {
    this.rings = rings.map((ring) => ({
      ring,
      bbox: {
        south: Math.min(...ring.map((p) => p[1])), north: Math.max(...ring.map((p) => p[1])),
        west: Math.min(...ring.map((p) => p[0])), east: Math.max(...ring.map((p) => p[0])),
      },
    }));
  }

  /** Is this point inside one of the regions (on land, roughly: the outlines include some fjords and skerries)? */
  inside(lat: number, lon: number) {
    return this.rings.some(({ ring, bbox: b }) =>
      lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east && pointInRing(lon, lat, ring));
  }

  /** Cells already tested: the same cells come up for every group and model. */
  private known = new Map<string, boolean>();

  /** Does the cell around this centre touch land? Its centre, corners and edge midpoints are tested. */
  covers(lat: number, lon: number, level: number) {
    const key = `${level}/${lat.toFixed(3)}/${lon.toFixed(3)}`;
    const hit = this.known.get(key);
    if (hit !== undefined) return hit;
    const { dLat, dLon } = cellSize(level);
    let yes = false;
    for (const fy of [-0.5, 0, 0.5]) for (const fx of [-0.5, 0, 0.5]) if (!yes && this.inside(lat + fy * dLat, lon + fx * dLon)) yes = true;
    this.known.set(key, yes);
    return yes;
  }
}
