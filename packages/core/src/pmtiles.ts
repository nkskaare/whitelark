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
// Reading is Protomaps' own package (`pmtiles`, kept up to date with the spec); it has no writer for JavaScript (the
// official ones are Go and Python), so writing is here (encodeArchiveHead), checked against that reader in the tests.
// Pure: no I/O and no compression of its own. Callers pass in a byte-range source and how to compress, so the
// conditions service (Node, a bucket or a folder) and a Worker in front of R2 share this code. Our weather lattice in
// PMTiles' terms is at the end (latticeTileId, LatticeArchive).
import {
  Compression,
  EtagMismatch,
  PMTiles,
  ResolvedValueCache,
  SharedPromiseCache,
  TileType,
  tileIdToZxy,
  zxyToTileId,
  type Cache,
  type Source,
} from 'pmtiles';
import { MAX_LEVEL, type TileId } from './tiles';

export {
  PMTiles as PmTiles,
  zxyToTileId as pmTileId,
  Compression as PmCompression,
  TileType as PmTileType,
  EtagMismatch as PmEtagMismatch,
  ResolvedValueCache as PmResolvedCache,
  type Source as PmSource,
};

export const PMTILES_HEADER_BYTES = 127;
/** The header and the root directory are within the first 16 KB. */
export const PMTILES_ROOT_BYTES = 16384;

export type PmHeader = {
  rootDirectoryOffset: number;
  rootDirectoryLength: number;
  jsonMetadataOffset: number;
  jsonMetadataLength: number;
  leafDirectoryOffset: number;
  leafDirectoryLength: number;
  tileDataOffset: number;
  tileDataLength: number;
  numAddressedTiles: number;
  numTileEntries: number;
  numTileContents: number;
  clustered: boolean;
  internalCompression: Compression;
  tileCompression: Compression;
  tileType: TileType;
  minZoom: number;
  maxZoom: number;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  centerZoom: number;
  centerLon: number;
  centerLat: number;
};

/** A directory entry: `runLength` tiles from `tileId` on share these bytes; 0 means a leaf directory. */
export type PmEntry = { tileId: number; offset: number; length: number; runLength: number };

// ---------- Directories ----------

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
  bytes() {
    return this.buf.slice(0, this.length);
  }
}

/** A directory as bytes (before compression): the count, then each column in turn. */
export function serializeDirectory(entries: PmEntry[]): Uint8Array {
  const out = new Bytes();
  out.varint(entries.length);
  let last = 0;
  for (const e of entries) {
    out.varint(e.tileId - last);
    last = e.tileId;
  }
  for (const e of entries) out.varint(e.runLength);
  for (const e of entries) out.varint(e.length);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    // 0: right after the previous entry's bytes; else the offset plus one.
    out.varint(i > 0 && e.offset === prev.offset + prev.length ? 0 : e.offset + 1);
  });
  return out.bytes();
}

// ---------- The header ----------

const MAGIC = [0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73]; // "PMTiles"

export function encodeHeader(h: PmHeader): Uint8Array {
  const b = new Uint8Array(PMTILES_HEADER_BYTES),
    v = new DataView(b.buffer);
  b.set(MAGIC, 0);
  b[7] = 3;
  const u64 = (at: number, x: number) => v.setBigUint64(at, BigInt(x), true);
  u64(8, h.rootDirectoryOffset);
  u64(16, h.rootDirectoryLength);
  u64(24, h.jsonMetadataOffset);
  u64(32, h.jsonMetadataLength);
  u64(40, h.leafDirectoryOffset);
  u64(48, h.leafDirectoryLength);
  u64(56, h.tileDataOffset);
  u64(64, h.tileDataLength);
  u64(72, h.numAddressedTiles);
  u64(80, h.numTileEntries);
  u64(88, h.numTileContents);
  b[96] = h.clustered ? 1 : 0;
  b[97] = h.internalCompression;
  b[98] = h.tileCompression;
  b[99] = h.tileType;
  b[100] = h.minZoom;
  b[101] = h.maxZoom;
  const e7 = (at: number, deg: number) => v.setInt32(at, Math.round(deg * 1e7), true);
  e7(102, h.minLon);
  e7(106, h.minLat);
  e7(110, h.maxLon);
  e7(114, h.maxLat);
  b[118] = h.centerZoom;
  e7(119, h.centerLon);
  e7(123, h.centerLat);
  return b;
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
  internalCompression: Compression;
  compress: PmCompress;
  tileCompression: Compression;
  tileType: TileType;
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
    if (last && last.offset === t.offset && last.length === t.length && last.tileId + last.runLength === t.tileId)
      last.runLength++;
    else entries.push({ ...t, runLength: 1 });
  }
  const { root, leaves } = directories(entries, o.compress);
  const metadata = o.compress(new TextEncoder().encode(JSON.stringify(o.metadata ?? {})));
  const zooms = tiles.map((t) => tileIdToZxy(t.tileId)[0]);
  const minZoom = zooms.length ? Math.min(...zooms) : 0,
    maxZoom = zooms.length ? Math.max(...zooms) : 0;
  const rootAt = PMTILES_HEADER_BYTES,
    metaAt = rootAt + root.length,
    leavesAt = metaAt + metadata.length,
    dataAt = leavesAt + leaves.length;
  const header = encodeHeader({
    rootDirectoryOffset: rootAt,
    rootDirectoryLength: root.length,
    jsonMetadataOffset: metaAt,
    jsonMetadataLength: metadata.length,
    leafDirectoryOffset: leavesAt,
    leafDirectoryLength: leaves.length,
    tileDataOffset: dataAt,
    tileDataLength: o.tileDataLength,
    numAddressedTiles: tiles.length,
    numTileEntries: entries.length,
    numTileContents: o.tileContents,
    clustered: o.clustered,
    internalCompression: o.internalCompression,
    tileCompression: o.tileCompression,
    tileType: o.tileType,
    minZoom,
    maxZoom,
    ...o.bounds,
    centerZoom: minZoom,
    centerLon: (o.bounds.minLon + o.bounds.maxLon) / 2,
    centerLat: (o.bounds.minLat + o.bounds.maxLat) / 2,
  });
  const out = new Uint8Array(dataAt);
  out.set(header, 0);
  out.set(root, rootAt);
  out.set(metadata, metaAt);
  out.set(leaves, leavesAt);
  return out;
}

/** The root directory within 16 KB with the header; else leaf directories, larger until the root fits. */
function directories(entries: PmEntry[], compress: PmCompress): { root: Uint8Array; leaves: Uint8Array } {
  const room = PMTILES_ROOT_BYTES - PMTILES_HEADER_BYTES;
  const whole = compress(serializeDirectory(entries));
  if (whole.length <= room) return { root: whole, leaves: new Uint8Array(0) };
  for (let size = 4096; ; size = Math.ceil(size * 1.2)) {
    const parts: Uint8Array[] = [],
      index: PmEntry[] = [];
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
      for (const p of parts) {
        leaves.set(p, k);
        k += p.length;
      }
      return { root, leaves };
    }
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

/**
 * One archive of our lattice, read with Protomaps' reader over any byte-range source. Tiles come back as stored, still
 * packed (gzip), so they can go to the client as they are and be unpacked there; directories are unpacked here.
 * Errors from the source (an archive that isn't there) reach the caller, and the archive's header is not read again:
 * open a new one to retry. `cache` holds the directories read: the default shares reads under way, which a Worker can't do
 * between requests (there: one PmResolvedCache for all of them).
 */
export class LatticeArchive {
  private pm: PMTiles;
  constructor(
    private source: Source,
    cache: Cache = new SharedPromiseCache(64),
  ) {
    this.pm = new PMTiles(source, cache, async (b) => b);
  }

  /** A tile's bytes as stored; undefined when the archive has no such tile. */
  async tile(id: TileId): Promise<Uint8Array | undefined> {
    const t = await this.pm.getZxy(latticeZoom(id.level), id.x, id.y);
    return t && new Uint8Array(t.data);
  }

  header() {
    return this.pm.getHeader();
  }
  /** The metadata: through a plain reader, since ours leaves everything but directories packed. Seldom needed. */
  metadata() {
    return new PMTiles(this.source).getMetadata();
  }
}

/** The content type of an archive's tiles, from its header's tile type. */
export const pmTileMime = (t: TileType): string =>
  (
    ({
      [TileType.Mvt]: 'application/vnd.mapbox-vector-tile',
      [TileType.Png]: 'image/png',
      [TileType.Jpeg]: 'image/jpeg',
      [TileType.Webp]: 'image/webp',
      [TileType.Avif]: 'image/avif',
    }) as Record<number, string>
  )[t] ?? 'application/octet-stream';
