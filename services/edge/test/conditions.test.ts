// The bucket's answers, over a bucket in memory with one small archive in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  PmCompression, PmTileType, TILE_FORMAT, archiveKey, decodeTile, encodeArchiveHead, latticeTileId, runKey, tileFileKey, tileOf, tilePath,
  type ConditionsManifest, type TileId, type TileSet,
} from '@whitelark/core';
import { handle, type Bucket } from '../src/conditions';

const run = '2026-12-17T06:00:00.000Z', NORWAY = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };
const set: TileSet = { kind: 'tiles', model: 'ecmwf', run, group: 'wind' };
const inArchive = tileOf(61.5, 8.3, 3), single = tileOf(62.5, 8.3, 3), nowhere = tileOf(69, 20, 3), abroad = tileOf(40, 0, 3);
const packed = (s: string) => new Uint8Array(gzipSync(s));

const tile = packed('in the archive');
const head = encodeArchiveHead({
  tiles: [{ tileId: latticeTileId(inArchive), offset: 0, length: tile.length }], tileDataLength: tile.length, tileContents: 1, metadata: {},
  internalCompression: PmCompression.Gzip, compress: (b) => new Uint8Array(gzipSync(b)), tileCompression: PmCompression.Gzip,
  tileType: PmTileType.Unknown, clustered: true, bounds: { minLon: 0, minLat: 0, maxLon: 1, maxLat: 1 },
});
const manifest: ConditionsManifest = {
  generatedAt: run,
  models: { ecmwf: { run, runs: [run], availableAt: run, everySec: 21600, built: NORWAY, builtAll: [NORWAY], finest: 3, format: TILE_FORMAT } },
};
const files = new Map<string, Uint8Array>([
  ['manifest.json', new TextEncoder().encode(JSON.stringify(manifest))],
  [archiveKey(set), new Uint8Array([...head, ...tile])],
  [tileFileKey(set, single), packed('a file of its own')],
  ['state/places.json', packed('private')],
]);
const bucket: Bucket = {
  async get(key, o) {
    const f = files.get(key);
    if (!f) return null;
    const b = o?.range ? f.slice(o.range.offset, o.range.offset + o.range.length) : f.slice();
    return { etag: 'e', httpEtag: '"e"', arrayBuffer: async () => b.buffer as ArrayBuffer };
  },
};
const ask = (path: string) => handle(`/api/conditions/${path}`, bucket);
const text = (b: ArrayBuffer | Uint8Array) => gunzipSync(new Uint8Array(b)).toString();
const path = (t: TileId) => tilePath('ecmwf', run, 'wind', t);

test('a tile from the archive, one of its own file, and the latest run', async () => {
  const a = await ask(path(inArchive));
  assert.equal(text(a!.body), 'in the archive');
  assert.match(a!.cache, /immutable/);
  assert.equal(text((await ask(path(single)))!.body), 'a file of its own');
  const latest = await ask(`tile/ecmwf/wind/3/${inArchive.x}/${inArchive.y}`);
  assert.equal(text(latest!.body), 'in the archive');
  assert.doesNotMatch(latest!.cache, /immutable/);
});

test('inside the built box but without land: an empty tile; outside it, or not built ahead: nothing', async () => {
  const t = decodeTile(new Uint8Array(gunzipSync(new Uint8Array((await ask(path(nowhere)))!.body))));
  assert.deepEqual(t.header.vars, []);
  assert.equal(await ask(path(abroad)), undefined);
  assert.equal(await ask(tilePath('ecmwf', run, 'aloft', nowhere)), undefined);
});

test('only the known paths reach the bucket', async () => {
  for (const p of ['state/places.json', 'core/../state/places.json', `tiles/ecmwf/${runKey(run)}/wind/3/x/1.json`, 'tiles/other/x/wind/3/1/1.json', 'cells', 'stations']) {
    assert.equal(await ask(p), undefined, p);
  }
  assert.equal(await handle('/api/wind', bucket), undefined);
});
