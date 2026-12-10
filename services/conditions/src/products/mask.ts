// Where to fetch weather: cells that touch a built region, by the same border as everything else (regionAt: the
// country's Natural Earth outline and NEAR_KM around it, so skerries and coastal towns are in and open sea is not).
// Sea and land outside the built regions cost calls and show nothing the app uses, so they stay empty.
import { cellSize, regionAt } from '@snowy/core';

export class LandMask {
  constructor(private regions: Set<string>) {}

  /** Is this point in one of the built regions? */
  inside(lat: number, lon: number) {
    return this.regions.has(regionAt({ lat, lon }).id);
  }

  /** Cells already tested: the same cells come up for every group and model. */
  private known = new Map<string, boolean>();

  /** Does the cell around this centre touch a built region? Its centre, corners and edge midpoints are tested. */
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
