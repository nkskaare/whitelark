// Where to fetch weather: cells that touch a built region, by the same border as everything else (regionAt: the
// country's Natural Earth outline and NEAR_KM around it, so skerries and coastal towns are in and open sea is not).
// Sea and land outside the built regions cost calls and show nothing the app uses, so they stay empty.
import { cellCentre, cellOf, cellSize, regionAt, tileBBox, type TileId } from '@snowy/core';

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
   * remembered). Below level 0 there are too many cells for that: a cell counts when its level-0 cell does and its
   * centre is in a region (the 10 km margin around the coast covers a 1 km cell's corners).
   */
  covers(lat: number, lon: number, level: number): boolean {
    if (level < 0) {
      const { i, j } = cellOf(lat, lon, 0), c = cellCentre(i, j, 0);
      return this.covers(c.lat, c.lon, 0) && this.inside(lat, lon);
    }
    const key = `${level}/${lat.toFixed(3)}/${lon.toFixed(3)}`;
    const hit = this.known.get(key);
    if (hit !== undefined) return hit;
    const { dLat, dLon } = cellSize(level);
    let yes = false;
    for (const fy of [-0.5, 0, 0.5]) for (const fx of [-0.5, 0, 0.5]) if (!yes && this.inside(lat + fy * dLat, lon + fx * dLon)) yes = true;
    this.known.set(key, yes);
    return yes;
  }

  /** Does any level-0 cell under or around this tile touch a built region? (A tile below level 0 lies in a few.) */
  touches(id: TileId): boolean {
    const b = tileBBox(id), lo = cellOf(b.south, b.west, 0), hi = cellOf(b.north, b.east, 0);
    for (let j = lo.j; j <= hi.j; j++) for (let i = lo.i; i <= hi.i; i++) {
      const c = cellCentre(i, j, 0);
      if (this.covers(c.lat, c.lon, 0)) return true;
    }
    return false;
  }
}
