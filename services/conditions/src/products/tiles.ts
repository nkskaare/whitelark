// Weather tiles, one per model run, group and tile, in the shared store (how they sit there: shared/tileStorage.ts). A
// tile never changes once written: a new run gets new addresses. Making a tile: read it from the store; else fit it from the finer tiles under it (no calls to
// the source); else fetch the tile's cells over land from the source. Each model has a finest level (its grid's size:
// level 0 for 1 km models, 3 for the others). The builder fetches that level, all groups in one call per tile, and
// fits every coarser level from it. Asked for a tile it didn't build, the service fetches at the level asked (never
// finer than the model, never coarser than 3) and fits coarser ones from level 3 up.
import {
  BASE_LEVEL, TILE_CELLS, TILE_GROUPS, childrenOf, decodeTile, encodeTile, tileGeometry, tilePath, tilePoints,
  ALOFT_LEVELS, type TileGroup, type TileId, type TileSet, type TileVariable, type TileableWeatherSource, type WeatherGrid, type WeatherVariable,
  unpackSync,
} from '@whitelark/core';
import { asBuffer, compression } from '../shared/compression';
import { RateLimited } from '@whitelark/adapters';
import { BudgetExceeded, type Budget } from '../shared/budget';
import type { LandMask } from './mask';
import type { TileSetWriter, TileStorage } from '../shared/tileStorage';
import type { FitPool } from '../shared/fitPool';

const newStats = () => ({ fetched: 0, fitted: 0, empty: 0, read: 0, calls: 0 });
type Stats = ReturnType<typeof newStats>;

/** A tile: its file (packed, shared/compression.ts) and, unpacked when first asked, its grid. */
export type Tile = { readonly grid: WeatherGrid; file: Buffer; readonly empty: boolean };
type Priority = 'request' | 'refresh';

const CHUNK = 100; // points per request to the source

/** At most n at once; the rest wait their turn. */
class Slots {
  private free: number;
  private waiting: (() => void)[] = [];
  constructor(n: number) { this.free = n; }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((r) => this.waiting.push(r));
    try { return await fn(); } finally {
      const next = this.waiting.shift();
      if (next) next(); else this.free++;
    }
  }
}
/** A tile never changes: caches may keep it for good. */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

export class TileStore {
  /** Packed files by the tile's address (tilePath), newest last, within `memoryMB`; unpacked grids apart, a few hundred. */
  private memory = new Map<string, Buffer>();
  private memoryBytes = 0;
  private grids = new Map<string, { grid: WeatherGrid; empty: boolean }>();
  private inFlight = new Map<string, Promise<Tile>>();
  /** Sets the builder is writing now, by model and run: their tiles go to the set, not one by one to the store. */
  private writing = new Map<string, Map<TileGroup, TileSetWriter>>();
  private requests: Slots;
  stats = newStats();
  /** The same counts per model: models build at the same time, so the builder reports each from its own. */
  byModel = new Map<string, Stats>();
  private count(model: string, key: keyof Stats, n = 1) {
    this.stats[key] += n;
    let m = this.byModel.get(model);
    if (!m) this.byModel.set(model, (m = newStats()));
    m[key] += n;
  }

  constructor(
    private storage: TileStorage,
    private source: TileableWeatherSource,
    private budget: Budget,
    private mask: () => LandMask,
    private fitter: FitPool,
    private opts: { hours: number; hourlyFor: number; fitOnDemand: boolean; memoryMB?: number; finest: (model: string) => number; requests: number },
  ) {
    this.requests = new Slots(opts.requests);
  }

  private remember(path: string, file: Buffer) {
    const old = this.memory.get(path);
    if (old) this.memoryBytes -= old.length;
    this.memory.delete(path);
    this.memory.set(path, file);
    this.memoryBytes += file.length;
    while (this.memoryBytes > (this.opts.memoryMB ?? 1024) * 1e6 && this.memory.size > 1) {
      const [k, f] = this.memory.entries().next().value!;
      this.memory.delete(k);
      this.memoryBytes -= f.length;
    }
  }

  /** The tile of a file: the grid unpacked when first asked (a few hundred kept unpacked). */
  private tile(path: string, file: Buffer): Tile {
    const unpacked = () => {
      let u = this.grids.get(path);
      if (u) this.grids.delete(path);
      else {
        const { header, grid } = decodeTile(unpackSync(compression, file));
        u = { grid, empty: !header.vars.length };
      }
      this.grids.set(path, u);
      if (this.grids.size > 300) this.grids.delete(this.grids.keys().next().value!);
      return u;
    };
    return { file, get grid() { return unpacked().grid; }, get empty() { return unpacked().empty; } };
  }

  private writer = (model: string, run: string, group: TileGroup) => this.writing.get(`${model} ${run}`)?.get(group);
  private set = (model: string, run: string, group: TileGroup): TileSet => ({ kind: 'tiles', model, run, group });

  /** The builder starts a run: its tiles are written as whole sets (one per group), readable once committed. */
  beginRun(model: string, run: string, groups: TileGroup[]) {
    this.writing.set(`${model} ${run}`, new Map(groups.map((g) => [g, this.storage.begin(this.set(model, run, g))])));
  }

  /** The run's sets made readable for everyone; `ok` false: dropped (a failed build). */
  async endRun(model: string, run: string, ok: boolean) {
    const sets = this.writing.get(`${model} ${run}`);
    if (!sets) return { tiles: 0, bytes: 0 };
    const total = { tiles: 0, bytes: 0 };
    try {
      for (const w of sets.values()) {
        if (!ok) { await w.abort(); continue; }
        const r = await w.commit();
        total.tiles += r.tiles;
        total.bytes += r.bytes;
      }
    } finally {
      this.writing.delete(`${model} ${run}`);
    }
    return total;
  }

  /** A tile's file, from memory, the set being written, or the store. */
  private async file(model: string, run: string, group: TileGroup, id: TileId): Promise<Buffer | undefined> {
    const path = tilePath(model, run, group, id);
    const hit = this.memory.get(path);
    if (hit) {
      this.remember(path, hit);
      return hit;
    }
    const got = (await this.writer(model, run, group)?.get(id)) ?? (await this.storage.get(this.set(model, run, group), id));
    if (!got) return undefined;
    const file = got;
    this.count(model, 'read');
    this.remember(path, file);
    return file;
  }

  /** A tile already made, from memory or the store. */
  async read(model: string, run: string, group: TileGroup, id: TileId): Promise<Tile | undefined> {
    const file = await this.file(model, run, group, id);
    return file && this.tile(tilePath(model, run, group, id), file);
  }

  private async save(model: string, run: string, group: TileGroup, id: TileId, grid: WeatherGrid): Promise<Tile> {
    return this.saveFile(model, run, group, id, asBuffer(await compression.compress(encodeTile(id, grid, { run }))));
  }

  private async saveFile(model: string, run: string, group: TileGroup, id: TileId, file: Buffer): Promise<Tile> {
    const w = this.writer(model, run, group);
    if (w) await w.put(id, file);
    else await this.storage.put(this.set(model, run, group), id, file);
    const path = tilePath(model, run, group, id);
    this.remember(path, file);
    this.grids.delete(path);
    return this.tile(path, file);
  }

  /**
   * Fit a coarse tile from the finer tiles under it (and their neighbours, where made), all of the same run. The
   * builder leaves out fine tiles with no land, so for it (`missingIsEmpty`) a missing child is an empty one.
   */
  private async fit(model: string, run: string, group: TileGroup, id: TileId, priority: Priority, make: boolean, missingIsEmpty = false): Promise<Tile | undefined> {
    const kids = childrenOf(id);
    const files = await Promise.all(kids.map(async (k) => (make ? (await this.make(model, run, group, k, priority)).file : this.file(model, run, group, k))));
    if (files.some((f) => !f) && !missingIsEmpty) return undefined;
    // Copies of their own size: a Buffer may be a slice of a larger one, and the whole of that would be sent.
    const input = kids.flatMap((k, i) => (files[i] ? [{ id: k, file: new Uint8Array(files[i]!) }] : []));
    // Neighbours' tiles help at the edges, where they are in memory (the 4 × 4 finer tiles around the children).
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
      if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) continue;
      const n = { level: id.level - 1, x: 2 * id.x + dx, y: 2 * id.y + dy };
      const f = this.memory.get(tilePath(model, run, group, n));
      if (f) input.push({ id: n, file: new Uint8Array(f) });
    }
    const out = input.length ? await this.fitter.fit({ parent: id, run, files: input }) : undefined;
    if (!out) return this.save(model, run, group, id, this.emptyGrid(model, id));
    this.count(model, 'fitted');
    return this.saveFile(model, run, group, id, Buffer.from(out.buffer, out.byteOffset, out.byteLength));
  }

  private emptyGrid(model: string, id: TileId): WeatherGrid {
    const { bbox, nx, ny } = tileGeometry(id);
    const m = this.source.models().find((x) => x.id === model)!;
    return { model: m, source: this.source.id, fetchedAt: new Date().toISOString(), bbox, nx, ny, times: [], values: {} };
  }

  /** Fetch the tile's cells over land. Cells at sea or abroad stay empty (NaN); a tile with none is written empty. */
  private async fetchTile(model: string, run: string, group: TileGroup, id: TileId, priority: Priority): Promise<Tile> {
    return (await this.fetchGroups(model, run, [group], id, priority))[0];
  }

  /**
   * Fetch several groups of one tile in one go (one call per 100 cells for all their variables) and write a file
   * per group. The builder's way at a model's finest level: five groups cost the time of one.
   */
  private async fetchGroups(model: string, run: string, groups: TileGroup[], id: TileId, priority: Priority): Promise<Tile[]> {
    // Hourly weather variables, or (the aloft group) the pressure levels whose wind and height the source gives as AloftVariables.
    const all_ = [...new Set(groups.flatMap((g) => TILE_GROUPS[g]))];
    const variables = all_.filter((v): v is WeatherVariable => !v.startsWith('aloft'));
    const aloft = groups.includes('aloft') ? [...ALOFT_LEVELS] : undefined;
    const all = tilePoints(id), mask = this.mask();
    const wanted = all.flatMap((p, k) => (!mask || mask.covers(p.lat, p.lon, id.level) ? [k] : []));
    if (!wanted.length) {
      this.count(model, 'empty', groups.length);
      return Promise.all(groups.map((g) => this.save(model, run, g, id, this.emptyGrid(model, id))));
    }
    const N = TILE_CELLS * TILE_CELLS;
    let times: string[] = [];
    const values: Partial<Record<TileVariable, number[][]>> = {};
    // The tile's requests (one per 100 cells) all at once, within the process's shared limit.
    const chunks = Array.from({ length: Math.ceil(wanted.length / CHUNK) }, (_, c) => wanted.slice(c * CHUNK, (c + 1) * CHUNK));
    const answers = await Promise.all(chunks.map(async (idx) => {
      const cost = this.source.cost(idx.length, variables, aloft);
      await this.budget.take(cost, priority);
      this.count(model, 'calls', cost);
      return this.requests.run(() => this.source.points(model, idx.map((i) => all[i]), { hours: this.opts.hours, hourlyFor: this.opts.hourlyFor, variables, aloft }))
        .catch((e) => {
          if (!(e instanceof RateLimited)) throw e;
          this.budget.block(Date.now() + e.retryAfterSec * 1000);
          throw new BudgetExceeded(e.message);
        });
    }));
    for (let c = 0; c < chunks.length; c++) {
      const idx = chunks[c], s = answers[c];
      if (!times.length) {
        times = s.times;
        for (const v of all_) values[v] = times.map(() => new Array<number>(N).fill(NaN));
      }
      for (const v of all_) {
        s.values[v as keyof typeof s.values]?.forEach((row, t) => row.forEach((x, p) => { if (values[v]![t]) values[v]![t][idx[p]] = x; }));
      }
    }
    this.count(model, 'fetched', groups.length);
    const g = this.emptyGrid(model, id);
    return Promise.all(groups.map((group) => this.save(model, run, group, id, {
      ...g, times, values: Object.fromEntries(TILE_GROUPS[group].map((v) => [v, values[v]])) as typeof values,
    })));
  }

  /**
   * The builder at a model's finest level: the groups of a tile not made yet, fetched together. Undefined when the
   * tile has no land (nothing is written: the fitting treats it as empty).
   */
  async makeFinest(model: string, run: string, groups: TileGroup[], id: TileId): Promise<void> {
    if (!this.mask().touches(id)) return;
    const missing: TileGroup[] = [];
    for (const g of groups) if (!(await this.read(model, run, g, id))) missing.push(g);
    if (missing.length) await this.fetchGroups(model, run, missing, id, 'refresh');
  }

  /** The builder above a model's finest level: fitted from what it made below. */
  async makeFitted(model: string, run: string, group: TileGroup, id: TileId): Promise<void> {
    if (await this.read(model, run, group, id)) return;
    await this.fit(model, run, group, id, 'refresh', false, true);
  }

  /** The tile of this run: read, fitted or fetched. Several asks for one tile share one making. */
  make(model: string, run: string, group: TileGroup, id: TileId, priority: Priority): Promise<Tile> {
    const path = tilePath(model, run, group, id);
    const running = this.inFlight.get(path);
    if (running) return running;
    const p = (async () => {
      const hit = await this.read(model, run, group, id);
      if (hit) return hit;
      // Fetched at the level asked, within the model's finest and BASE_LEVEL (9 km); fitted above that.
      const base = Math.max(this.opts.finest(model), Math.min(id.level, BASE_LEVEL));
      if (id.level > base) {
        const fitted = await this.fit(model, run, group, id, priority, this.opts.fitOnDemand);
        if (fitted) return fitted;
      }
      return this.fetchTile(model, run, group, id, priority);
    })().finally(() => this.inFlight.delete(path));
    this.inFlight.set(path, p);
    return p;
  }

  memorySize() {
    return { files: this.memory.size, mb: Math.round(this.memoryBytes / 1e6), unpacked: this.grids.size };
  }
}
