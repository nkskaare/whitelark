// PMTiles: our writer, read back with Protomaps' reader (the `pmtiles` package).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PMTiles, zxyToTileId, type Source } from 'pmtiles';
import {
  LatticeArchive,
  PmCompression,
  PmTileType,
  encodeArchiveHead,
  latticeTileId,
  latticeTileOf,
  latticeZoom,
} from '../src/pmtiles';
import { MAX_LEVEL, NORWAY, tileOf, tilesFor, type TileId } from '../src/tiles';

test('our lattice in PMTiles zooms: the whole globe fits, x and y as they are', () => {
  for (let level = 0; level <= MAX_LEVEL; level++) {
    const z = latticeZoom(level);
    for (const [lat, lon] of [
      [-89.99, -179.99],
      [89.99, 179.99],
      [61.5, 8.4],
      [46.5, 9.8],
      [0, 0],
    ]) {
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
  const seen = new Map<string, { offset: number; length: number }>(),
    parts: Uint8Array[] = [];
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
    tiles: index,
    tileDataLength: at,
    tileContents: seen.size,
    metadata,
    internalCompression: PmCompression.Gzip,
    compress: (b) => new Uint8Array(gzipSync(b)),
    tileCompression: PmCompression.Gzip,
    tileType: PmTileType.Unknown,
    bounds: { minLon: NORWAY.west, minLat: NORWAY.south, maxLon: NORWAY.east, maxLat: NORWAY.north },
    clustered: true,
  });
  return new Uint8Array(Buffer.concat([head, ...parts]));
}

const sourceOf = (file: Uint8Array): Source => ({
  getKey: () => 'test',
  getBytes: async (offset, length) => ({ data: file.slice(offset, offset + length).buffer }),
});

/** Every tile over the Nordic box and the Alps, all levels: more than a MET Nordic group, so leaf directories. */
const BOX = { south: 43.2, west: 1.5, north: 71.5, east: 31.5 };
function norwayTiles() {
  const out: { id: TileId; bytes: Uint8Array }[] = [];
  for (let level = 0; level <= MAX_LEVEL; level++) {
    for (const id of tilesFor(BOX, level)) {
      const sea = (id.x + id.y) % 3 === 0;
      out.push({
        id,
        bytes: new Uint8Array(gzipSync(sea ? '{"empty":true}' : JSON.stringify({ tile: id, v: id.x * 31 + id.y }))),
      });
    }
  }
  return out;
}

test('an archive reads back tile by tile, still packed, with leaf directories and shared bytes', async () => {
  const tiles = norwayTiles();
  assert.ok(tiles.length > 15000, `${tiles.length} tiles`);
  const file = archive(tiles, { model: 'met-nordic', group: 'wind' });
  const reader = new LatticeArchive(sourceOf(file));
  const h = await reader.header();
  assert.equal(h.specVersion, 3);
  assert.ok(h.leafDirectoryLength > 0, 'leaf directories');
  assert.ok(h.rootDirectoryOffset + h.rootDirectoryLength <= 16384);
  assert.equal(h.numAddressedTiles, tiles.length);
  assert.ok(h.numTileContents < tiles.length); // the sea tiles once
  assert.deepEqual([h.minZoom, h.maxZoom], [latticeZoom(MAX_LEVEL), latticeZoom(0)]);
  assert.deepEqual(await reader.metadata(), { model: 'met-nordic', group: 'wind' });
  for (const t of tiles) assert.deepEqual(await reader.tile(t.id), t.bytes, JSON.stringify(t.id));
  const outside = tileOf(35.0, 25.0, 0); // Crete: not in this archive
  assert.equal(await reader.tile(outside), undefined);
});

test('a plain PMTiles reader reads our archives too, unpacking the tiles by the header', async () => {
  const tiles = norwayTiles();
  const ref = new PMTiles(sourceOf(archive(tiles, { model: 'met-nordic' })));
  for (let i = 0; i < tiles.length; i += 7) {
    const t = tiles[i],
      z = latticeZoom(t.id.level);
    const got = await ref.getZxy(z, t.id.x, t.id.y);
    assert.ok(got, `${z}/${t.id.x}/${t.id.y}`);
    assert.deepEqual(new Uint8Array(got.data), new Uint8Array(gunzipSync(t.bytes)));
  }
});

test('no archive: the error from the source reaches the caller', async () => {
  const reader = new LatticeArchive({
    getKey: () => 'gone',
    getBytes: async () => {
      throw new Error('no such archive');
    },
  });
  await assert.rejects(reader.tile({ level: 0, x: 1, y: 1 }), /no such archive/);
});
