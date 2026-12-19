// Our prebuilt tile sets, through the Worker's routes (app.request), over a bucket in memory with a small BEV file in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { PmCompression, PmTileType, encodeArchiveHead, pmTileId, tilesetKey } from '@whitelark/core';
import type { Bucket } from '../src/bucket';
import { makeApp } from '../src/worker';

const tile = new TextEncoder().encode('a webp tile');
const head = encodeArchiveHead({
  tiles: [{ tileId: pmTileId(14, 8710, 5760), offset: 0, length: tile.length }],
  tileDataLength: tile.length,
  tileContents: 1,
  metadata: {},
  internalCompression: PmCompression.Gzip,
  compress: (b) => new Uint8Array(gzipSync(b)),
  tileCompression: PmCompression.None,
  tileType: PmTileType.Webp,
  clustered: true,
  bounds: { minLon: 9, minLat: 46, maxLon: 17, maxLat: 49 },
});
const files = new Map<string, Uint8Array>([[tilesetKey('bev-oek'), new Uint8Array([...head, ...tile])]]);
const bucket = (f: Map<string, Uint8Array>): Bucket => ({
  async get(key, o) {
    const b = f.get(key);
    if (!b) return null;
    const part = o?.range ? b.slice(o.range.offset, o.range.offset + o.range.length) : b.slice();
    return { etag: 'e', arrayBuffer: async () => part.buffer as ArrayBuffer };
  },
});

const ask = (path: string, f = files) => makeApp(() => bucket(f)).request(`/api/tilesets/${path}`);

test('a tile of a set, as webp, kept a week', async () => {
  const a = await ask('bev-oek/14/8710/5760');
  assert.equal(a.status, 200);
  assert.equal(await a.text(), 'a webp tile');
  assert.equal(a.headers.get('Content-Type'), 'image/webp');
  assert.match(a.headers.get('Cache-Control')!, /max-age=604800/);
});

test('no tile there, outside its zooms, or no file: a 404 kept a day', async () => {
  for (const [path, b] of [
    ['14/8711/5760', files],
    ['16/0/0', files],
    ['5/0/0', files],
    ['14/8710/5760', new Map()],
  ] as const) {
    const a = await ask(`bev-oek/${path}`, b);
    assert.equal(a.status, 404, path);
    assert.match(a.headers.get('Cache-Control')!, /max-age=86400/);
  }
});

test("a set the maps don't use, or another path: not served here", async () => {
  for (const path of ['secret/14/1/1', 'bev-oek/14/1', 'bev-oek/123/1/1']) {
    const a = await ask(path);
    assert.equal(a.status, 404, path);
    assert.equal(a.headers.get('Cache-Control'), 'no-store', path);
  }
});
