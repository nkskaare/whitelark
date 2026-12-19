// Our prebuilt tile sets, over a bucket in memory with a small BEV file in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { PmCompression, PmTileType, encodeArchiveHead, pmTileId, tilesetKey } from '@whitelark/core';
import type { Bucket } from '../src/bucket';
import { handleTileset } from '../src/tilesets';

const tile = new TextEncoder().encode('a webp tile');
const head = encodeArchiveHead({
  tiles: [{ tileId: pmTileId(14, 8710, 5760), offset: 0, length: tile.length }], tileDataLength: tile.length, tileContents: 1, metadata: {},
  internalCompression: PmCompression.Gzip, compress: (b) => new Uint8Array(gzipSync(b)), tileCompression: PmCompression.None,
  tileType: PmTileType.Webp, clustered: true, bounds: { minLon: 9, minLat: 46, maxLon: 17, maxLat: 49 },
});
const files = new Map<string, Uint8Array>([[tilesetKey('bev-oek'), new Uint8Array([...head, ...tile])]]);
const bucket = (f: Map<string, Uint8Array>): Bucket => ({
  async get(key, o) {
    const b = f.get(key);
    if (!b) return null;
    const part = o?.range ? b.slice(o.range.offset, o.range.offset + o.range.length) : b.slice();
    return { etag: 'e', httpEtag: '"e"', arrayBuffer: async () => part.buffer as ArrayBuffer };
  },
});

test('a tile of a set, as webp, kept a week', async () => {
  const a = await handleTileset('/api/tilesets/bev-oek/14/8710/5760', bucket(files));
  assert.equal(new TextDecoder().decode(a!.body), 'a webp tile');
  assert.equal(a!.type, 'image/webp');
  assert.equal(a!.status ?? 200, 200);
  assert.match(a!.cache, /max-age=604800/);
});

test('no tile there, outside its zooms, or no file: a 404 kept a day', async () => {
  for (const [path, b] of [['14/8711/5760', files], ['16/0/0', files], ['5/0/0', files], ['14/8710/5760', new Map()]] as const) {
    const a = await handleTileset(`/api/tilesets/bev-oek/${path}`, bucket(b));
    assert.equal(a?.status, 404, path);
    assert.match(a!.cache, /max-age=86400/);
  }
});

test('a set the maps don\'t use, or another path: not served here', async () => {
  assert.equal(await handleTileset('/api/tilesets/secret/14/1/1', bucket(files)), undefined);
  assert.equal(await handleTileset('/api/tilesets/bev-oek/14/1', bucket(files)), undefined);
});
