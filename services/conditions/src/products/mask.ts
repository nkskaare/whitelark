// Where to fetch weather: cells that touch a built region, by the same border as everything else (regionAt: the
// country's Natural Earth outline and NEAR_KM around it, so skerries and coastal towns are in and open sea is not).
// Sea and land outside the built regions cost calls and show nothing the app uses, so they stay empty.
import { BASE_LEVEL, cellCentre, cellOf, cellSize, regionAt, tileBBox, type TileId } from '@whitelark/core';

export class LandMask {
  constructor(private regions: Set<string>) {}

  /** Is this point in one of the built regions? */
  inside(lat: number, lon: number) {
    return this.regions.has(regionAt({ lat, lon }).id);
  }

  /** Cells already tested: the same cells come up for every group and model. */
  private known = new Map<string, boolean>();

  /**
   * Does the cell around this centre touch a built region? Its centre, corners and edge midpoints are tested (and
   * remembered). Below BASE_LEVEL (9 km) there are too many cells for that: a cell counts when its 9 km cell does and
   * its centre is in a region (the 10 km margin around the coast covers a 1 km cell's corners).
   */
  covers(lat: number, lon: number, level: number): boolean {
    if (level < BASE_LEVEL) {
      const { i, j } = cellOf(lat, lon, BASE_LEVEL),
        c = cellCentre(i, j, BASE_LEVEL);
      return this.covers(c.lat, c.lon, BASE_LEVEL) && this.inside(lat, lon);
    }
    const key = `${level}/${lat.toFixed(3)}/${lon.toFixed(3)}`;
    const hit = this.known.get(key);
    if (hit !== undefined) return hit;
    const { dLat, dLon } = cellSize(level);
    let yes = false;
    for (const fy of [-0.5, 0, 0.5])
      for (const fx of [-0.5, 0, 0.5]) if (!yes && this.inside(lat + fy * dLat, lon + fx * dLon)) yes = true;
    this.known.set(key, yes);
    return yes;
  }

  /** Does any 9 km cell (BASE_LEVEL) under or around this tile touch a built region? (A finer tile lies in a few.) */
  touches(id: TileId): boolean {
    const b = tileBBox(id),
      lo = cellOf(b.south, b.west, BASE_LEVEL),
      hi = cellOf(b.north, b.east, BASE_LEVEL);
    for (let j = lo.j; j <= hi.j; j++)
      for (let i = lo.i; i <= hi.i; i++) {
        const c = cellCentre(i, j, BASE_LEVEL);
        if (this.covers(c.lat, c.lon, BASE_LEVEL)) return true;
      }
    return false;
  }
}
