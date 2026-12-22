// Where the heights come from (docs/PLAN-terrain.md): one file per terrain source, as the base maps have (maps/). A
// source says who makes it, its terms, its tiles and the area it is used in; index.ts lists them, finest first, and
// resolves which draw a tile. The code that fetches and blends them is apps/app/src/map/terrainFetch.ts.
import type { Provider, Terms } from '../maps/types';
import type { Shape } from '../shapes';
import type { TileSource } from '../tileSources';

export interface TerrainSource {
  readonly id: string;
  readonly name: string;
  readonly provider: Provider;
  /** Credit, on the map, in the settings and in offline packs. */
  readonly attribution: string;
  readonly terms: Terms;
  /**
   * Heights as Terrarium pictures: red × 256 + green + blue / 256 − 32768 metres, lossless (PNG or WebP). `minzoom` and
   * `maxzoom` are the source's own; a tile it lacks is enlarged from a coarser one. Or plain numbers (`heights`), which
   * the app makes such pictures of.
   */
  readonly tiles: TileSource;
  /** Where it is used; none: the whole world. */
  readonly area?: TerrainArea;
}

/** A country's outline, or a shape drawn for the terrain. */
export type TerrainOutline = Shape & { name: string };

export type TerrainArea = {
  outlines: TerrainOutline[];
  /**
   * Used alone to `from` km outside the outlines, then faded into the next source until `to` km. Two terrain models never
   * agree exactly: a hard change would draw a step, and the slope layer a steep line that isn't there.
   */
  fadeKm: { from: number; to: number };
};
