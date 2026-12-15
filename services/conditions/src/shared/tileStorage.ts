// How weather and daily tiles sit in the store, behind one interface: nothing else in the service knows where a tile's
// bytes are or how a set of them is packed. Two kinds (TILE_STORAGE):
//
//   pmtiles  one PMTiles archive per model run and group (per product and day for daily tiles), written whole when
//            the builder is done with it and read by byte range (packages/core/src/pmtiles.ts). Tiles made on request
//            (outside the built boxes, wind aloft, UV, kept places) are single files next to it, looked at second.
//   files    one object per tile, as before 2026-12-14.
//
// The tile's own bytes (gzipped JSON, TILE_FORMAT) are the same in both. Keys hold TILE_FORMAT, so a build in a new
// format never reads an older one's tiles; pruning a run or a day removes every format of it.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rm, type FileHandle } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  LatticeArchive, PmCompression, PmTileType, TILE_FORMAT, dayKey, encodeArchiveHead, latticeTileId, latticeTileOf, runKey,
  tileBBox, type TileGroup, type TileId,
} from '@whitelark/core';
import { compression } from './compression';
import type { ObjectStore } from './store';

/** A set of tiles written together: one model run's group, or one product's day. */
export type TileSet =
  | { kind: 'tiles'; model: string; run: string; group: TileGroup }
  | { kind: 'daily'; product: string; day: string };

/** A set being written by the builder: readable here at once, by others once committed. */
export interface TileSetWriter {
  put(id: TileId, file: Buffer): Promise<void>;
  get(id: TileId): Promise<Buffer | undefined>;
  /** Make the set readable for everyone. */
  commit(): Promise<{ tiles: number; bytes: number }>;
  /** A failed build: no archive is written (single files stay, and a new try of the same set reuses them). */
  abort(): Promise<void>;
}

export interface TileStorage {
  readonly kind: 'pmtiles' | 'files';
  /** A tile's file (packed, as stored and sent), or undefined. */
  get(set: TileSet, id: TileId): Promise<Buffer | undefined>;
  /** One tile, readable at once: one made on request. */
  put(set: TileSet, id: TileId, file: Buffer): Promise<void>;
  /** Start writing a whole set (the builder). */
  begin(set: TileSet): TileSetWriter;
  /** Delete a model's runs, or a product's days, other than those kept. */
  prune(kind: TileSet['kind'], name: string, keep: string[]): Promise<void>;
}

const putOpts = { contentType: 'application/json', encoding: compression.encoding, cacheControl: 'public, max-age=31536000, immutable' };

/** The folder of a set's run or day, every format in it: tiles/<model>/<run>/, daily/<product>/<day>/. */
const timeFolder = (kind: TileSet['kind'], name: string, time: string) =>
  kind === 'tiles' ? `tiles/${name}/${runKey(time)}/` : `daily/${name}/${dayKey(time)}/`;
/** A set's own folder, in today's format. */
const setFolder = (s: TileSet) =>
  s.kind === 'tiles' ? `${timeFolder('tiles', s.model, s.run)}${TILE_FORMAT}/${s.group}/` : `${timeFolder('daily', s.product, s.day)}${TILE_FORMAT}/`;
export const setKey = (s: TileSet) => setFolder(s).replace(/\/$/, '');

async function prune(store: ObjectStore, kind: TileSet['kind'], name: string, keep: string[]) {
  const prefix = `${kind}/${name}/`;
  const keys = new Set(keep.map((t) => timeFolder(kind, name, t).slice(prefix.length, -1)));
  for (const k of await store.children(prefix)) {
    if (!keys.has(k)) console.log(`  − ${name} ${k}: ${await store.deletePrefix(`${prefix}${k}/`)} objects deleted`);
  }
}

/** One object per tile: <set folder>/<level>/<x>/<y>.json. */
export class FileTileStorage implements TileStorage {
  readonly kind = 'files';
  constructor(private store: ObjectStore) {}
  private key = (s: TileSet, id: TileId) => `${setFolder(s)}${id.level}/${id.x}/${id.y}.json`;

  get(s: TileSet, id: TileId) { return this.store.get(this.key(s, id)); }
  put(s: TileSet, id: TileId, file: Buffer) { return this.store.put(this.key(s, id), file, putOpts); }
  begin(s: TileSet): TileSetWriter {
    let tiles = 0, bytes = 0;
    return {
      put: async (id, file) => { await this.put(s, id, file); tiles++; bytes += file.length; },
      get: (id) => this.get(s, id),
      commit: async () => ({ tiles, bytes }),
      abort: async () => {},
    };
  }
  prune(kind: TileSet['kind'], name: string, keep: string[]) { return prune(this.store, kind, name, keep); }
}

/** The store's object as a byte-range source for Protomaps' reader. */
class StoreSource {
  constructor(private store: ObjectStore, private key: string) {}
  getKey() { return this.key; }
  async getBytes(offset: number, length: number) {
    const b = await this.store.getRange(this.key, offset, length);
    if (!b) throw new ArchiveMissing(this.key);
    return { data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
  }
}

class ArchiveMissing extends Error {}

/** A PMTiles archive per set (<set key>.pmtiles), and single files beside it for tiles made on request. */
export class PmTilesStorage implements TileStorage {
  readonly kind = 'pmtiles';
  private files: FileTileStorage;
  /** Open archives, newest use last. One found missing is looked for again after a minute (a build may land). */
  private readers = new Map<string, { archive: LatticeArchive; missingAt?: number }>();

  constructor(private store: ObjectStore, private tmpDir: string, private maxReaders = 256) {
    this.files = new FileTileStorage(store);
  }

  private archiveKey = (s: TileSet) => `${setKey(s)}.pmtiles`;

  private reader(key: string) {
    let r = this.readers.get(key);
    if (r?.missingAt && Date.now() - r.missingAt > 60e3) r = undefined;
    if (r) this.readers.delete(key);
    else r = { archive: new LatticeArchive(new StoreSource(this.store, key)) };
    this.readers.set(key, r);
    while (this.readers.size > this.maxReaders) this.readers.delete(this.readers.keys().next().value!);
    return r;
  }

  async get(s: TileSet, id: TileId) {
    const key = this.archiveKey(s), r = this.reader(key);
    if (!r.missingAt) {
      try {
        const b = await r.archive.tile(id);
        if (b) return Buffer.from(b.buffer, b.byteOffset, b.byteLength);
      } catch (e) {
        // Not there (not built yet, or pruned since): single files only, for a minute. Anything else: open it anew.
        if (e instanceof ArchiveMissing) r.missingAt ??= Date.now();
        else { this.readers.delete(key); throw e; }
      }
    }
    return this.files.get(s, id);
  }

  put(s: TileSet, id: TileId, file: Buffer) { return this.files.put(s, id, file); }

  begin(s: TileSet): TileSetWriter {
    return new PmTilesWriter(s, this.store, this.tmpDir, this.archiveKey(s), () => this.readers.delete(this.archiveKey(s)));
  }

  prune(kind: TileSet['kind'], name: string, keep: string[]) { return prune(this.store, kind, name, keep); }
}

/**
 * A set's tiles go to a scratch file on local disk as they come (memory stays small, and the fitting can read them
 * back); on commit they are put in tile id order, identical tiles stored once, and the archive is uploaded whole.
 */
class PmTilesWriter implements TileSetWriter {
  private index = new Map<number, { offset: number; length: number }>();
  private size = 0;
  private file?: Promise<FileHandle>;
  private path: string;

  constructor(private set: TileSet, private store: ObjectStore, private tmpDir: string, private key: string, private landed: () => void) {
    this.path = resolve(tmpDir, `${randomUUID()}.tiles`);
  }

  private handle() {
    return (this.file ??= mkdir(this.tmpDir, { recursive: true }).then(() => open(this.path, 'w+')));
  }

  async put(id: TileId, file: Buffer) {
    const f = await this.handle();
    const offset = this.size;
    this.size += file.length; // taken before the write, so writes at once never overlap
    await f.write(file, 0, file.length, offset);
    this.index.set(latticeTileId(id), { offset, length: file.length }); // a tile written again: the last one counts
  }

  async get(id: TileId) {
    const at = this.index.get(latticeTileId(id));
    if (!at) return undefined;
    const b = Buffer.alloc(at.length);
    await (await this.handle()).read(b, 0, at.length, at.offset);
    return b;
  }

  async commit() {
    if (!this.index.size) {
      await this.abort();
      return { tiles: 0, bytes: 0 };
    }
    // The scratch file in one read (a MET Nordic group is ~140 MB): one await, not one per tile, while a busy build
    // shares the process.
    await (await this.handle()).sync();
    const all = await readFile(this.path);
    const out = resolve(this.tmpDir, `${randomUUID()}.pmtiles`);
    const ids = [...this.index.keys()].sort((a, b) => a - b);
    // The tile data: in id order, each distinct content once.
    const seen = new Map<string, { offset: number; length: number }>(), parts: Buffer[] = [];
    const tiles: { tileId: number; offset: number; length: number }[] = [];
    let at = 0;
    for (const tileId of ids) {
      const src = this.index.get(tileId)!, b = all.subarray(src.offset, src.offset + src.length);
      const hash = createHash('sha1').update(b).digest('base64');
      let where = seen.get(hash);
      if (!where) {
        where = { offset: at, length: b.length };
        seen.set(hash, where);
        parts.push(b);
        at += b.length;
      }
      tiles.push({ tileId, ...where });
    }
    const bounds = { minLon: 180, minLat: 90, maxLon: -180, maxLat: -90 };
    for (const t of ids) {
      const b = tileBBox(latticeTileOf(t)!);
      bounds.minLon = Math.min(bounds.minLon, b.west); bounds.minLat = Math.min(bounds.minLat, b.south);
      bounds.maxLon = Math.max(bounds.maxLon, b.east); bounds.maxLat = Math.max(bounds.maxLat, b.north);
    }
    const head = encodeArchiveHead({
      tiles, tileDataLength: at, tileContents: seen.size,
      metadata: { ...this.set, format: TILE_FORMAT, lattice: 'level = 11 − zoom; x, y from 90 °S, 180 °W', writtenAt: new Date().toISOString() },
      internalCompression: PmCompression.Gzip, compress: (b) => new Uint8Array(gzipSync(b)),
      tileCompression: PmCompression.Gzip, tileType: PmTileType.Unknown, clustered: true, bounds,
    });
    const g = await open(out, 'w');
    try {
      await g.write(head);
      for (let i = 0; i < parts.length; i += 1024) await g.writev(parts.slice(i, i + 1024));
    } finally {
      await g.close();
    }
    try {
      await this.store.putFile(this.key, out, { contentType: 'application/vnd.pmtiles', cacheControl: putOpts.cacheControl });
    } finally {
      await rm(out, { force: true });
    }
    this.landed();
    const result = { tiles: ids.length, bytes: head.length + at };
    await this.abort();
    return result;
  }

  async abort() {
    if (this.file) await (await this.file).close().catch(() => {});
    this.file = undefined;
    this.index.clear();
    await rm(this.path, { force: true });
  }
}

export function createTileStorage(kind: 'pmtiles' | 'files', store: ObjectStore, cacheDir: string): TileStorage {
  return kind === 'files' ? new FileTileStorage(store) : new PmTilesStorage(store, resolve(cacheDir, 'pmtiles'));
}
