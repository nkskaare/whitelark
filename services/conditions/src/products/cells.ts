// The finest cells around a point or a route: every model and every daily product as small grids, read from the
// finest tiles of each model (1 km for MET Nordic and ICON-CH; made on the spot where the builder didn't). The point card, its graphs and a route's timing need all
// variables of all models at a few cells; fetching whole tiles for that would cost a device ~1 MB.
import { compression } from '../shared/compression';
import {
  BASE_LEVEL, TILE_CELLS, PREBUILT_GROUPS, cellCentre, cellOf, dailyFromTiles, decodeTile, unpackSync,
  type BBox, type ConditionsManifest, type DailyGrid, type TileGrid, type TileGroup, type TileId, type TileVariable, type WeatherGrid,
} from '@whitelark/core';
import type { Context } from '../shared/context';

const GROUPS = PREBUILT_GROUPS; // the aloft group is made when asked for
/** At most this many cells a side (~390 km × 360 km): a long route, not a region. */
export const MAX_CELLS = 48;

export type Cells = { generatedAt: string; weather: WeatherGrid[]; daily: DailyGrid[] };

export class TooLarge extends Error {}

export async function cellsFor(ctx: Context, m: ConditionsManifest, b: BBox): Promise<Cells> {
  /**
   * The box's cells at a level: those whose centres surround it, and one more on each side so a point near an edge
   * still interpolates; the tiles they are in; and a cutter that takes them out of whole tiles (all of one run or day).
   */
  const at = (level: number) => {
    const lo = cellOf(b.south, b.west, level), hi = cellOf(b.north, b.east, level);
    const i0 = lo.i - 1, j0 = lo.j - 1, i1 = hi.i + 1, j1 = hi.j + 1;
    const nx = i1 - i0 + 1, ny = j1 - j0 + 1;
    const sw = cellCentre(i0, j0, level), ne = cellCentre(i1, j1, level);
    const bbox = { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon };
    const N = TILE_CELLS, ids: TileId[] = [];
    for (let y = Math.floor(j0 / N); y <= Math.floor(j1 / N); y++) for (let x = Math.floor(i0 / N); x <= Math.floor(i1 / N); x++) ids.push({ level, x, y });
    const cut = (tiles: { id: TileId; grid: TileGrid }[]): TileGrid | undefined => {
      const full = tiles.filter((t) => t.grid.times.length);
      if (!full.length) return undefined;
      const base = full[0].grid, values: TileGrid['values'] = {};
      for (const { id, grid } of full) {
        for (const [v, steps] of Object.entries(grid.values) as [TileVariable, number[][]][]) {
          const out = (values[v] ??= base.times.map(() => new Array<number>(nx * ny).fill(NaN)));
          for (let j = Math.max(j0, id.y * N); j <= Math.min(j1, id.y * N + N - 1); j++)
            for (let i = Math.max(i0, id.x * N); i <= Math.min(i1, id.x * N + N - 1); i++)
              for (let t = 0; t < steps.length; t++) out[t][(j - j0) * nx + (i - i0)] = steps[t][(j - id.y * N) * N + (i - id.x * N)];
        }
      }
      return { ...base, bbox, nx, ny, values, aloft: undefined };
    };
    return { ids, cut, fits: nx <= MAX_CELLS && ny <= MAX_CELLS };
  };
  const base = at(BASE_LEVEL);
  if (!base.fits) throw new TooLarge(`at most ${MAX_CELLS} × ${MAX_CELLS} cells (about 390 km)`);
  /** Each model at its finest level, coarser where the box is too large for it (a long route); never above BASE_LEVEL. */
  const levelOf = (finest = BASE_LEVEL) => {
    for (let l = finest; l < BASE_LEVEL; l++) {
      const w = at(l);
      if (w.fits) return w;
    }
    return base;
  };

  const weather = (await Promise.all(Object.entries(m.models).map(async ([model, mm]) => {
    const { ids, cut } = levelOf(mm.finest);
    const tiles = await Promise.all(ids.flatMap((id) => GROUPS.map(async (group) => {
      const t = await ctx.tiles.make(model, mm.run, group, id, 'request').catch(() => undefined);
      return t && { id, grid: t.grid as TileGrid };
    })));
    return cut(tiles.filter((t) => !!t)) as WeatherGrid | undefined;
  }))).filter((g): g is WeatherGrid => !!g);

  const daily = (await Promise.all(Object.entries(m.daily ?? {}).map(async ([product, d]) => {
    const { ids, cut } = base;
    const tiles = await Promise.all(ids.map(async (id) => {
      const file = await ctx.tileStorage.get({ kind: 'daily', product, day: d.day }, id);
      return file && { id, grid: decodeTile<TileGrid>(unpackSync(compression, file)).grid };
    }));
    const g = cut(tiles.filter((t) => !!t));
    return g && dailyFromTiles(g, d.forecastFrom);
  }))).filter((g): g is DailyGrid => !!g);

  return { generatedAt: new Date().toISOString(), weather, daily };
}
