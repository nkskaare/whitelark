// PMTiles, version 3 (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md): many tiles in one file, read
// by byte range, so a bucket can hold a whole set of tiles as one object and a reader fetches only the tiles it needs.
//
//   header (127 bytes) | root directory | metadata (JSON) | leaf directories | tile data
//
// The header says where each part is. A directory lists entries (tile id, offset, length, run length); the root
// directory and the header fit in the first 16 KB, so one read gets both. Too many entries for that: the root points
// to leaf directories instead (run length 0). A tile id is z/x/y as one number along a Hilbert curve, zoom by zoom, so
// tiles near each other on the map lie near each other in the file. Identical tiles are stored once, and a run of
// consecutive ids with the same bytes is one entry.
//
// Pure: no I/O and no compression of its own. Callers pass in how to read a byte range and how to (de)compress, so
// the conditions service (Node, a bucket or a folder) and a Worker in front of R2 share this code. Our weather
// lattice in PMTiles' terms is at the end (latticeTileId).
import { MAX_LEVEL, type TileId } from './tiles';

export const PMTILES_HEADER_BYTES = 127;
/** The header and the root directory are within the first 16 KB. */
export const PMTILES_ROOT_BYTES = 16384;

/** Compression of the directories and of the tiles, as the header records it. */
export enum PmCompression { Unknown = 0, None = 1, Gzip = 2, Brotli = 3, Zstd = 4 }
/** What the tiles are; ours are Unknown (our own gzipped JSON). */
export enum PmTileType { Unknown = 0, Mvt = 1, Png = 2, Jpeg = 3, Webp = 4, Avif = 5 }

export type PmHeader = {
  rootDirectoryOffset: number; rootDirectoryLength: number;
  jsonMetadataOffset: number; jsonMetadataLength: number;
  leafDirectoryOffset: number; leafDirectoryLength: number;
  tileDataOffset: number; tileDataLength: number;
  numAddressedTiles: number; numTileEntries: number; numTileContents: number;
  clustered: boolean;
  internalCompression: PmCompression; tileCompression: PmCompression; tileType: PmTileType;
  minZoom: number; maxZoom: number;
  minLon: number; minLat: number; maxLon: number; maxLat: number;
  centerZoom: number; centerLon: number; centerLat: number;
};

/** A directory entry: `runLength` tiles from `tileId` on share these bytes; 0 means a leaf directory. */
export type PmEntry = { tileId: number; offset: number; length: number; runLength: number };

// ---------- Tile ids: z/x/y along a Hilbert curve ----------

function rotate(n: number, xy: [number, number], rx: number, ry: number) {
  if (ry === 0) {
    if (rx === 1) { xy[0] = n - 1 - xy[0]; xy[1] = n - 1 - xy[1]; }
    const t = xy[0]; xy[0] = xy[1]; xy[1] = t;
  }
}

/** Tiles at all zooms below z: (4^z − 1) / 3. */
const before = (z: number) => (4 ** z - 1) / 3;

export function zxyToTileId(z: number, x: number, y: number): number {
  if (z > 26) throw new Error(`zoom ${z} is past the largest safe one (26)`);
  const n = 2 ** z;
  if (!(x >= 0 && y >= 0 && x < n && y < n && Number.isInteger(x) && Number.isInteger(y))) throw new Error(`tile ${z}/${x}/${y} is outside its zoom`);
  const xy: [number, number] = [x, y];
  let d = 0;
  for (let s = n / 2; s >= 1; s /= 2) {
    const rx = (xy[0] & s) > 0 ? 1 : 0, ry = (xy[1] & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    rotate(s, xy, rx, ry);
  }
  return before(z) + d;
}

export function tileIdToZxy(id: number): [number, number, number] {
  let z = 0;
  while (before(z + 1) <= id) z++;
  if (z > 26) throw new Error(`tile id ${id} is past the largest safe zoom`);
  let t = id - before(z);
  const n = 2 ** z, xy: [number, number] = [0, 0];
  for (let s = 1; s < n; s *= 2) {
    const rx = 1 & Math.floor(t / 2), ry = 1 & (t ^ rx);
    rotate(s, xy, rx, ry);
    xy[0] += s * rx;
    xy[1] += s * ry;
    t = Math.floor(t / 4);
  }
  return [z, xy[0], xy[1]];
}

// ---------- Varints and directories ----------

class Bytes {
  private buf = new Uint8Array(1024);
  length = 0;
  private room(n: number) {
    if (this.length + n <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.length + n));
    b.set(this.buf.subarray(0, this.length));
    this.buf = b;
  }
  /** An unsigned integer up to 2^53, 7 bits a byte, least significant first. */
  varint(v: number) {
    if (!(v >= 0 && Number.isSafeInteger(v))) throw new Error(`not a varint: ${v}`);
    this.room(8);
    while (v >= 0x80) {
      this.buf[this.length++] = (v % 0x80) | 0x80;
      v = Math.floor(v / 0x80);
    }
    this.buf[this.length++] = v;
  }
  bytes() { return this.buf.slice(0, this.length); }
}

function readVarint(b: Uint8Array, pos: { i: number }): number {
  let v = 0, scale = 1;
  for (;;) {
    if (pos.i >= b.length) throw new Error('directory ends inside a number');
    const byte = b[pos.i++];
    v += (byte & 0x7f) * scale;
    if (byte < 0x80) return v;
    scale *= 0x80;
    if (scale > 2 ** 56) throw new Error('number too long in directory');
  }
}

/** A directory as bytes (before compression): the count, then each column in turn. */
export function serializeDirectory(entries: PmEntry[]): Uint8Array {
  const out = new Bytes();
  out.varint(entries.length);
  let last = 0;
  for (const e of entries) { out.varint(e.tileId - last); last = e.tileId; }
  for (const e of entries) out.varint(e.runLength);
  for (const e of entries) out.varint(e.length);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    // 0: right after the previous entry's bytes; else the offset plus one.
    out.varint(i > 0 && e.offset === prev.offset + prev.length ? 0 : e.offset + 1);
  });
  return out.bytes();
}

export function deserializeDirectory(b: Uint8Array): PmEntry[] {
  const pos = { i: 0 }, n = readVarint(b, pos);
  const entries: PmEntry[] = Array.from({ length: n }, () => ({ tileId: 0, offset: 0, length: 0, runLength: 0 }));
  let last = 0;
  for (const e of entries) { last += readVarint(b, pos); e.tileId = last; }
  for (const e of entries) e.runLength = readVarint(b, pos);
  for (const e of entries) e.length = readVarint(b, pos);
  entries.forEach((e, i) => {
    const v = readVarint(b, pos);
    if (v === 0 && i === 0) throw new Error('the first entry has no offset');
    e.offset = v === 0 ? entries[i - 1].offset + entries[i - 1].length : v - 1;
  });
  return entries;
}

/** The entry for a tile: its bytes, or the leaf directory to look in; undefined when the set doesn't have it. */
export function findEntry(entries: PmEntry[], tileId: number): PmEntry | undefined {
  let lo = 0, hi = entries.length - 1;
  while (lo <= hi) {
    const k = (lo + hi) >> 1, d = tileId - entries[k].tileId;
    if (d > 0) lo = k + 1;
    else if (d < 0) hi = k - 1;
    else return entries[k];
  }
  // The last entry before the tile: a leaf directory covers what follows it; a run covers its length.
  const e = entries[hi];
  if (e && (e.runLength === 0 || tileId - e.tileId < e.runLength)) return e;
  return undefined;
}

// ---------- The header ----------

const MAGIC = [0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73]; // "PMTiles"

export function encodeHeader(h: PmHeader): Uint8Array {
  const b = new Uint8Array(PMTILES_HEADER_BYTES), v = new DataView(b.buffer);
  b.set(MAGIC, 0);
  b[7] = 3;
  const u64 = (at: number, x: number) => v.setBigUint64(at, BigInt(x), true);
  u64(8, h.rootDirectoryOffset); u64(16, h.rootDirectoryLength);
  u64(24, h.jsonMetadataOffset); u64(32, h.jsonMetadataLength);
  u64(40, h.leafDirectoryOffset); u64(48, h.leafDirectoryLength);
  u64(56, h.tileDataOffset); u64(64, h.tileDataLength);
  u64(72, h.numAddressedTiles); u64(80, h.numTileEntries); u64(88, h.numTileContents);
  b[96] = h.clustered ? 1 : 0;
  b[97] = h.internalCompression; b[98] = h.tileCompression; b[99] = h.tileType;
  b[100] = h.minZoom; b[101] = h.maxZoom;
  const e7 = (at: number, deg: number) => v.setInt32(at, Math.round(deg * 1e7), true);
  e7(102, h.minLon); e7(106, h.minLat); e7(110, h.maxLon); e7(114, h.maxLat);
  b[118] = h.centerZoom;
  e7(119, h.centerLon); e7(123, h.centerLat);
  return b;
}

export function decodeHeader(b: Uint8Array): PmHeader {
  if (b.length < PMTILES_HEADER_BYTES || MAGIC.some((c, i) => b[i] !== c)) throw new Error('not a PMTiles file');
  if (b[7] !== 3) throw new Error(`PMTiles version ${b[7]}, only 3 is read`);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u64 = (at: number) => Number(v.getBigUint64(at, true));
  const e7 = (at: number) => v.getInt32(at, true) / 1e7;
  return {
    rootDirectoryOffset: u64(8), rootDirectoryLength: u64(16),
    jsonMetadataOffset: u64(24), jsonMetadataLength: u64(32),
    leafDirectoryOffset: u64(40), leafDirectoryLength: u64(48),
    tileDataOffset: u64(56), tileDataLength: u64(64),
    numAddressedTiles: u64(72), numTileEntries: u64(80), numTileContents: u64(88),
    clustered: b[96] === 1,
    internalCompression: b[97], tileCompression: b[98], tileType: b[99],
    minZoom: b[100], maxZoom: b[101],
    minLon: e7(102), minLat: e7(106), maxLon: e7(110), maxLat: e7(114),
    centerZoom: b[118], centerLon: e7(119), centerLat: e7(123),
  };
}

// ---------- Writing ----------

/** Compress a directory or the metadata (the writer's choice, recorded as `internalCompression`). */
export type PmCompress = (b: Uint8Array) => Uint8Array;

export type PmArchiveOptions = {
  /** Every tile: its id and where its bytes are in the tile data (identical tiles may share bytes). */
  tiles: { tileId: number; offset: number; length: number }[];
  tileDataLength: number;
  /** Distinct tile contents in the tile data. */
  tileContents: number;
  metadata: unknown;
  internalCompression: PmCompression;
  compress: PmCompress;
  tileCompression: PmCompression;
  tileType: PmTileType;
  bounds: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  /** The tile data is in tile id order. */
  clustered: boolean;
};

/**
 * Everything before the tile data: header, root directory, metadata and leaf directories. The archive is these bytes
 * followed by the tile data as given (offsets in `tiles` count from the tile data's start).
 */
export function encodeArchiveHead(o: PmArchiveOptions): Uint8Array {
  const tiles = [...o.tiles].sort((a, b) => a.tileId - b.tileId);
  // Consecutive ids with the same bytes become one entry with a run length.
  const entries: PmEntry[] = [];
  for (const t of tiles) {
    const last = entries[entries.length - 1];
    if (last && last.tileId === t.tileId) throw new Error(`tile ${t.tileId} twice`);
    if (last && last.offset === t.offset && last.length === t.length && last.tileId + last.runLength === t.tileId) last.runLength++;
    else entries.push({ ...t, runLength: 1 });
  }
  const { root, leaves } = directories(entries, o.compress);
  const metadata = o.compress(new TextEncoder().encode(JSON.stringify(o.metadata ?? {})));
  const zooms = tiles.map((t) => tileIdToZxy(t.tileId)[0]);
  const minZoom = zooms.length ? Math.min(...zooms) : 0, maxZoom = zooms.length ? Math.max(...zooms) : 0;
  const rootAt = PMTILES_HEADER_BYTES, metaAt = rootAt + root.length, leavesAt = metaAt + metadata.length, dataAt = leavesAt + leaves.length;
  const header = encodeHeader({
    rootDirectoryOffset: rootAt, rootDirectoryLength: root.length,
    jsonMetadataOffset: metaAt, jsonMetadataLength: metadata.length,
    leafDirectoryOffset: leavesAt, leafDirectoryLength: leaves.length,
    tileDataOffset: dataAt, tileDataLength: o.tileDataLength,
    numAddressedTiles: tiles.length, numTileEntries: entries.length, numTileContents: o.tileContents,
    clustered: o.clustered,
    internalCompression: o.internalCompression, tileCompression: o.tileCompression, tileType: o.tileType,
    minZoom, maxZoom, ...o.bounds,
    centerZoom: minZoom, centerLon: (o.bounds.minLon + o.bounds.maxLon) / 2, centerLat: (o.bounds.minLat + o.bounds.maxLat) / 2,
  });
  const out = new Uint8Array(dataAt);
  out.set(header, 0); out.set(root, rootAt); out.set(metadata, metaAt); out.set(leaves, leavesAt);
  return out;
}

/** The root directory within 16 KB with the header; else leaf directories, larger until the root fits. */
function directories(entries: PmEntry[], compress: PmCompress): { root: Uint8Array; leaves: Uint8Array } {
  const room = PMTILES_ROOT_BYTES - PMTILES_HEADER_BYTES;
  const whole = compress(serializeDirectory(entries));
  if (whole.length <= room) return { root: whole, leaves: new Uint8Array(0) };
  for (let size = 4096; ; size = Math.ceil(size * 1.2)) {
    const parts: Uint8Array[] = [], index: PmEntry[] = [];
    let at = 0;
    for (let i = 0; i < entries.length; i += size) {
      const leaf = compress(serializeDirectory(entries.slice(i, i + size)));
      index.push({ tileId: entries[i].tileId, offset: at, length: leaf.length, runLength: 0 });
      parts.push(leaf);
      at += leaf.length;
    }
    const root = compress(serializeDirectory(index));
    if (root.length <= room) {
      const leaves = new Uint8Array(at);
      let k = 0;
      for (const p of parts) { leaves.set(p, k); k += p.length; }
      return { root, leaves };
    }
  }
}

// ---------- Reading ----------

/** Bytes [offset, offset + length) of the archive, fewer at its end; undefined when there is no archive. */
export type PmRangeReader = (offset: number, length: number) => Promise<Uint8Array | undefined>;
export type PmDecompress = (b: Uint8Array, compression: PmCompression) => Promise<Uint8Array>;

/**
 * One archive, read by range: the header and root directory once, leaf directories when first needed (a few kept),
 * then one read per tile. Tiles come back as stored (still packed with `header.tileCompression`).
 */
export class PmTilesReader {
  private head?: Promise<{ header: PmHeader; root: PmEntry[] } | undefined>;
  private leaves = new Map<number, Promise<PmEntry[]>>();

  constructor(private read: PmRangeReader, private decompress: PmDecompress, private maxLeaves = 64) {}

  /** The header and root directory; undefined when the archive doesn't exist. */
  start() {
    this.head ??= (async () => {
      const b = await this.read(0, PMTILES_ROOT_BYTES);
      if (!b) return undefined;
      const header = decodeHeader(b);
      const rootBytes = b.subarray(header.rootDirectoryOffset, header.rootDirectoryOffset + header.rootDirectoryLength);
      if (rootBytes.length < header.rootDirectoryLength) throw new Error('the root directory is past the first 16 KB');
      return { header, root: deserializeDirectory(await this.decompress(rootBytes, header.internalCompression)) };
    })();
    // A failed read is tried again next time.
    this.head.catch(() => { this.head = undefined; });
    return this.head;
  }

  async header() { return (await this.start())?.header; }

  async metadata(): Promise<unknown> {
    const s = await this.start();
    if (!s) return undefined;
    const b = await this.read(s.header.jsonMetadataOffset, s.header.jsonMetadataLength);
    return b && JSON.parse(new TextDecoder().decode(await this.decompress(b, s.header.internalCompression)));
  }

  private leaf(header: PmHeader, e: PmEntry): Promise<PmEntry[]> {
    const at = header.leafDirectoryOffset + e.offset;
    let p = this.leaves.get(at);
    if (p) { this.leaves.delete(at); this.leaves.set(at, p); return p; }
    p = (async () => {
      const b = await this.read(at, e.length);
      if (!b || b.length < e.length) throw new Error('leaf directory cut short');
      return deserializeDirectory(await this.decompress(b, header.internalCompression));
    })();
    p.catch(() => this.leaves.delete(at));
    this.leaves.set(at, p);
    while (this.leaves.size > this.maxLeaves) this.leaves.delete(this.leaves.keys().next().value!);
    return p;
  }

  /** Where a tile's bytes are (absolute offset and length), or undefined. */
  async locate(tileId: number): Promise<{ offset: number; length: number } | undefined> {
    const s = await this.start();
    if (!s) return undefined;
    let dir = s.root;
    for (let depth = 0; depth < 4; depth++) {
      const e = findEntry(dir, tileId);
      if (!e) return undefined;
      if (e.runLength > 0) return { offset: s.header.tileDataOffset + e.offset, length: e.length };
      dir = await this.leaf(s.header, e);
    }
    throw new Error('directories nested too deep');
  }

  /** A tile's bytes as stored, or undefined when the archive (or the tile) isn't there, or no longer is. */
  async tile(tileId: number): Promise<Uint8Array | undefined> {
    const at = await this.locate(tileId);
    if (!at) return undefined;
    const b = await this.read(at.offset, at.length);
    if (!b) { this.head = undefined; this.leaves.clear(); return undefined; } // deleted since (a pruned run)
    if (b.length < at.length) throw new Error('tile cut short');
    return b;
  }
}

// ---------- Our weather lattice in PMTiles' terms ----------
//
// Our levels count from the finest (0, about 1 km: what we fetch; the coarser ones are fitted from it), zooms from the
// coarsest. Level 0 tiles are 0.16° × 0.3°, so the globe is 1 200 × 1 125 of them: inside zoom 11 (2 048 a side). Each
// level up halves both, as each zoom down does. With the lattice from 90 °S, 180 °W, x and y carry over as they are.

/** The zoom of our level 0. */
export const LATTICE_ZOOM_0 = 11;

export const latticeZoom = (level: number) => LATTICE_ZOOM_0 - level;

/** A tile of our lattice as a PMTiles tile id. */
export const latticeTileId = (t: TileId) => zxyToTileId(latticeZoom(t.level), t.x, t.y);

/** A PMTiles tile id as a tile of our lattice (undefined for a zoom we don't use). */
export function latticeTileOf(tileId: number): TileId | undefined {
  const [z, x, y] = tileIdToZxy(tileId);
  const level = LATTICE_ZOOM_0 - z;
  return level >= 0 && level <= MAX_LEVEL ? { level, x, y } : undefined;
}
