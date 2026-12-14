// PMTiles: our writer and reader against the reference reader (the `pmtiles` package, Protomaps').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PMTiles, tileIdToZxy as refTileIdToZxy, zxyToTileId as refZxyToTileId, type Source } from 'pmtiles';
import {
  PmCompression, PmTileType, PmTilesReader, deserializeDirectory, encodeArchiveHead, findEntry, latticeTileId,
  latticeTileOf, latticeZoom, serializeDirectory, tileIdToZxy, zxyToTileId, type PmEntry,
} from '../src/pmtiles';
import { MAX_LEVEL, NORWAY, tileOf, tilesFor, type TileId } from '../src/tiles';

test('tile ids: the same Hilbert numbers as the reference, and back', () => {
  let seed = 7;
  const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
  for (let z = 0; z <= 14; z++) {
    for (let k = 0; k < 200; k++) {
      const n = 2 ** z, x = rand(n), y = rand(n);
      const id = zxyToTileId(z, x, y);
      assert.equal(id, refZxyToTileId(z, x, y), `${z}/${x}/${y}`);
      assert.deepEqual(tileIdToZxy(id), [z, x, y]);
      assert.deepEqual(refTileIdToZxy(id), [z, x, y]);
    }
  }
  assert.throws(() => zxyToTileId(3, 8, 0));
  assert.throws(() => zxyToTileId(3, -1, 0));
});

test('a directory reads back as written, offsets that follow on or not', () => {
  const entries: PmEntry[] = [
    { tileId: 5, offset: 0, length: 100, runLength: 1 },
    { tileId: 6, offset: 100, length: 50, runLength: 3 }, // follows on: stored as 0
    { tileId: 12, offset: 0, length: 100, runLength: 1 }, // the same bytes as tile 5
    { tileId: 2 ** 40, offset: 2 ** 33, length: 7, runLength: 1 }, // past 32 bits
    { tileId: 2 ** 40 + 9, offset: 0, length: 300, runLength: 0 }, // a leaf directory
  ];
  assert.deepEqual(deserializeDirectory(serializeDirectory(entries)), entries);
  assert.equal(findEntry(entries, 6)?.tileId, 6);
  assert.equal(findEntry(entries, 8)?.tileId, 6); // inside the run of 3
  assert.equal(findEntry(entries, 9), undefined);
  assert.equal(findEntry(entries, 4), undefined);
  assert.equal(findEntry(entries, 2 ** 41)?.runLength, 0); // after a leaf entry: look in the leaf
});

test('our lattice in PMTiles zooms: the whole globe fits, x and y as they are', () => {
  for (let level = 0; level <= MAX_LEVEL; level++) {
    const z = latticeZoom(level);
    for (const [lat, lon] of [[-89.99, -179.99], [89.99, 179.99], [61.5, 8.4], [46.5, 9.8], [0, 0]]) {
      const t = tileOf(lat, lon, level);
      assert.ok(t.x >= 0 && t.y >= 0 && t.x < 2 ** z && t.y < 2 ** z, `level ${level} at ${lat},${lon}: ${t.x},${t.y}`);
      assert.deepEqual(latticeTileOf(latticeTileId(t)), t);
    }
  }
  assert.equal(latticeZoom(0), 11);
  assert.equal(latticeTileOf(zxyToTileId(12, 0, 0)), undefined); // finer than level 0: not ours
});

/** An archive of tiles as the builder writes one: tile data in tile id order, identical tiles stored once. */
function archive(tiles: { id: TileId; bytes: Uint8Array }[], metadata: unknown) {
  const sorted = tiles.map((t) => ({ ...t, tileId: latticeTileId(t.id) })).sort((a, b) => a.tileId - b.tileId);
  const seen = new Map<string, { offset: number; length: number }>(), parts: Uint8Array[] = [];
  let at = 0;
  const index = sorted.map((t) => {
    const key = Buffer.from(t.bytes).toString('base64');
    let where = seen.get(key);
    if (!where) {
      where = { offset: at, length: t.bytes.length };
      seen.set(key, where);
      parts.push(t.bytes);
      at += t.bytes.length;
    }
    return { tileId: t.tileId, ...where };
  });
  const head = encodeArchiveHead({
    tiles: index, tileDataLength: at, tileContents: seen.size, metadata,
    internalCompression: PmCompression.Gzip, compress: (b) => new Uint8Array(gzipSync(b)),
    tileCompression: PmCompression.Gzip, tileType: PmTileType.Unknown,
    bounds: { minLon: NORWAY.west, minLat: NORWAY.south, maxLon: NORWAY.east, maxLat: NORWAY.north }, clustered: true,
  });
  return new Uint8Array(Buffer.concat([head, ...parts]));
}

const rangeOf = (file: Uint8Array) => async (offset: number, length: number) => file.subarray(offset, offset + length);
const gunzip = async (b: Uint8Array, c: PmCompression) => (c === PmCompression.Gzip ? new Uint8Array(gunzipSync(b)) : b);

/** Every tile over the Nordic box and the Alps, all levels: more than a MET Nordic group, so leaf directories. */
const BOX = { south: 43.2, west: 1.5, north: 71.5, east: 31.5 };
function norwayTiles() {
  const out: { id: TileId; bytes: Uint8Array }[] = [];
  for (let level = 0; level <= MAX_LEVEL; level++) {
    for (const id of tilesFor(BOX, level)) {
      const sea = (id.x + id.y) % 3 === 0;
      out.push({ id, bytes: new Uint8Array(gzipSync(sea ? '{"empty":true}' : JSON.stringify({ tile: id, v: id.x * 31 + id.y }))) });
    }
  }
  return out;
}

test('an archive reads back tile by tile, with leaf directories and shared bytes', async () => {
  const tiles = norwayTiles();
  assert.ok(tiles.length > 15000, `${tiles.length} tiles`);
  const file = archive(tiles, { model: 'met-nordic', group: 'wind' });
  const reader = new PmTilesReader(rangeOf(file), gunzip);
  const h = (await reader.header())!;
  assert.ok(h.leafDirectoryLength > 0, 'leaf directories');
  assert.ok(h.rootDirectoryOffset + h.rootDirectoryLength <= 16384);
  assert.equal(h.numAddressedTiles, tiles.length);
  assert.ok(h.numTileContents < tiles.length); // the sea tiles once
  assert.deepEqual([h.minZoom, h.maxZoom], [latticeZoom(MAX_LEVEL), latticeZoom(0)]);
  assert.deepEqual(await reader.metadata(), { model: 'met-nordic', group: 'wind' });
  for (const t of tiles) assert.deepEqual(await reader.tile(latticeTileId(t.id)), t.bytes, JSON.stringify(t.id));
  const outside = tileOf(35.0, 25.0, 0); // Crete: not in this archive
  assert.equal(await reader.tile(latticeTileId(outside)), undefined);
});

test('the reference reader reads our archives', async () => {
  const tiles = norwayTiles();
  const file = archive(tiles, { model: 'met-nordic' });
  const source: Source = {
    getKey: () => 'test',
    getBytes: async (offset, length) => ({ data: file.slice(offset, offset + length).buffer }),
  };
  const ref = new PMTiles(source);
  const h = await ref.getHeader();
  assert.equal(h.specVersion, 3);
  assert.equal(h.numAddressedTiles, tiles.length);
  assert.deepEqual(await ref.getMetadata(), { model: 'met-nordic' });
  // Every 7th tile (the reference reader is slower), all levels.
  for (let i = 0; i < tiles.length; i += 7) {
    const t = tiles[i], z = latticeZoom(t.id.level);
    const got = await ref.getZxy(z, t.id.x, t.id.y);
    assert.ok(got, `${z}/${t.id.x}/${t.id.y}`);
    // It unpacks tiles by the header's tile compression (gzip); ours are kept packed for sending as they are.
    assert.deepEqual(new Uint8Array(got.data), new Uint8Array(gunzipSync(t.bytes)));
  }
});

test('no archive: nothing, not an error', async () => {
  const reader = new PmTilesReader(async () => undefined, gunzip);
  assert.equal(await reader.header(), undefined);
  assert.equal(await reader.tile(5), undefined);
});
