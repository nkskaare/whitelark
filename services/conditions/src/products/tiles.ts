// Weather tiles, one file per model run, group and tile, in the shared store. A tile never changes once written: a
// new run gets new paths. Making a tile: read it from the store; else fit it from the finer tiles under it (no calls to
// the source); else fetch the tile's cells over land from the source. With a source without limits (our own
// Open-Meteo) a missing coarse tile is fitted from finer tiles it makes first: better values than a coarse fetch.
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  TILE_CELLS, TILE_GROUPS, aggregateTile, childrenOf, decodeTile, encodeTile, tileGeometry, tilePath, tilePoints,
  ALOFT_LEVELS, type TileGroup, type TileId, type TileVariable, type TileableWeatherSource, type WeatherGrid, type WeatherVariable,
} from '@snowy/core';
import { RateLimited } from '@snowy/adapters';
import { BudgetExceeded, type Budget } from '../shared/budget';
import type { LandMask } from './mask';
import type { ObjectStore } from '../shared/store';

export type Tile = { grid: WeatherGrid; file: Buffer; empty: boolean };
type Priority = 'request' | 'refresh';

const CHUNK = 100; // points per request to the source
/** A tile never changes: caches may keep it for good. */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

export class TileStore {
  private memory = new Map<string, Tile>();
  private inFlight = new Map<string, Promise<Tile>>();
  stats = { fetched: 0, fitted: 0, empty: 0, read: 0, calls: 0 };

  constructor(
    private store: ObjectStore,
    private source: TileableWeatherSource,
    private budget: Budget,
    private mask: () => LandMask | undefined,
    private opts: { hours: number; hourlyFor: number; fitOnDemand: boolean; memoryTiles?: number },
  ) {}

  private remember(path: string, t: Tile) {
    this.memory.delete(path);
    this.memory.set(path, t);
    if (this.memory.size > (this.opts.memoryTiles ?? 2000)) this.memory.delete(this.memory.keys().next().value!);
  }

  /** A tile already made, from memory or the store. */
  async read(model: string, run: string, group: TileGroup, id: TileId): Promise<Tile | undefined> {
    const path = tilePath(model, run, group, id);
    const hit = this.memory.get(path);
    if (hit) return hit;
    const file = await this.store.get(path);
    if (!file) return undefined;
    const { header, grid } = decodeTile(new Uint8Array(gunzipSync(file)));
    const t = { grid, file, empty: !header.vars.length };
    this.stats.read++;
    this.remember(path, t);
    return t;
  }

  private async save(model: string, run: string, group: TileGroup, id: TileId, grid: WeatherGrid): Promise<Tile> {
    const path = tilePath(model, run, group, id);
    const file = gzipSync(encodeTile(id, grid, { run }), { level: 9 });
    await this.store.put(path, file, { contentType: 'application/octet-stream', gzip: true, cacheControl: IMMUTABLE });
    const t = { grid, file, empty: !Object.keys(grid.values).length };
    this.remember(path, t);
    return t;
  }

  /** Fit a coarse tile from the finer tiles under it (and their neighbours, where made), all of the same run. */
  private async fit(model: string, run: string, group: TileGroup, id: TileId, priority: Priority, make: boolean): Promise<Tile | undefined> {
    const kids = await Promise.all(childrenOf(id).map((k) => (make ? this.make(model, run, group, k, priority) : this.read(model, run, group, k))));
    if (kids.some((k) => !k)) return undefined;
    const real = kids.filter((k) => !k!.empty);
    if (!real.length) return this.save(model, run, group, id, this.emptyGrid(model, id));
    // The children were just read or made, so they are in memory; neighbours' tiles help at the edges where they are.
    const grid = aggregateTile(id, (t) => {
      const m = this.memory.get(tilePath(model, run, group, t));
      return m && !m.empty ? m.grid : undefined;
    });
    this.stats.fitted++;
    return this.save(model, run, group, id, grid);
  }

  private emptyGrid(model: string, id: TileId): WeatherGrid {
    const { bbox, nx, ny } = tileGeometry(id);
    const m = this.source.models().find((x) => x.id === model)!;
    return { model: m, source: this.source.id, fetchedAt: new Date().toISOString(), bbox, nx, ny, times: [], values: {} };
  }

  /** Fetch the tile's cells over land. Cells at sea or abroad stay empty (NaN); a tile with none is written empty. */
  private async fetchTile(model: string, run: string, group: TileGroup, id: TileId, priority: Priority): Promise<Tile> {
    // Hourly weather variables, or (the aloft group) the pressure levels whose wind and height the source gives as AloftVariables.
    const all_ = TILE_GROUPS[group];
    const variables = all_.filter((v): v is WeatherVariable => !v.startsWith('aloft'));
    const aloft = group === 'aloft' ? [...ALOFT_LEVELS] : undefined;
    const all = tilePoints(id), mask = this.mask();
    const wanted = all.flatMap((p, k) => (!mask || mask.covers(p.lat, p.lon, id.level) ? [k] : []));
    if (!wanted.length) {
      this.stats.empty++;
      return this.save(model, run, group, id, this.emptyGrid(model, id));
    }
    const N = TILE_CELLS * TILE_CELLS;
    let times: string[] = [];
    const values: Partial<Record<TileVariable, number[][]>> = {};
    for (let k = 0; k < wanted.length; k += CHUNK) {
      const idx = wanted.slice(k, k + CHUNK);
      const cost = this.source.cost(idx.length, variables, aloft);
      await this.budget.take(cost, priority);
      this.stats.calls += cost;
      const s = await this.source.points(model, idx.map((i) => all[i]), { hours: this.opts.hours, hourlyFor: this.opts.hourlyFor, variables, aloft })
        .catch((e) => {
          if (!(e instanceof RateLimited)) throw e;
          this.budget.block(Date.now() + e.retryAfterSec * 1000);
          throw new BudgetExceeded(e.message);
        });
      if (!times.length) {
        times = s.times;
        for (const v of all_) values[v] = times.map(() => new Array<number>(N).fill(NaN));
      }
      for (const v of all_) {
        s.values[v as keyof typeof s.values]?.forEach((row, t) => row.forEach((x, p) => { if (values[v]![t]) values[v]![t][idx[p]] = x; }));
      }
    }
    this.stats.fetched++;
    const g = this.emptyGrid(model, id);
    return this.save(model, run, group, id, { ...g, times, values });
  }

  /** The tile of this run: read, fitted or fetched. Several asks for one tile share one making. */
  make(model: string, run: string, group: TileGroup, id: TileId, priority: Priority): Promise<Tile> {
    const path = tilePath(model, run, group, id);
    const running = this.inFlight.get(path);
    if (running) return running;
    const p = (async () => {
      const hit = await this.read(model, run, group, id);
      if (hit) return hit;
      if (id.level > 0) {
        const fitted = await this.fit(model, run, group, id, priority, this.opts.fitOnDemand);
        if (fitted) return fitted;
      }
      return this.fetchTile(model, run, group, id, priority);
    })().finally(() => this.inFlight.delete(path));
    this.inFlight.set(path, p);
    return p;
  }

  memorySize() {
    return this.memory.size;
  }
}
