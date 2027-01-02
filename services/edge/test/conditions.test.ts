// The conditions' answers, through the Worker's routes (app.request), over a bucket in memory with a small archive in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  PmCompression,
  PmTileType,
  STATION_LIST_KEY,
  TILE_CELLS,
  TILE_FORMAT,
  archiveKey,
  decodeTile,
  encodeArchiveHead,
  encodeTile,
  latticeTileId,
  runKey,
  stationDayKey,
  tileFileKey,
  tileGeometry,
  tileOf,
  tilePath,
  type ConditionsManifest,
  type StationDay,
  type StationList,
  type TileId,
  type TileSet,
} from '@whitelark/core';
import type { Bucket } from '../src/bucket';
import { makeApp } from '../src/worker';

const run = '2026-12-17T06:00:00.000Z',
  NORWAY = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };
const set: TileSet = { kind: 'tiles', model: 'ecmwf', run, group: 'wind' };
const inArchive = tileOf(61.5, 8.3, 3),
  single = tileOf(62.5, 8.3, 3),
  nowhere = tileOf(69, 20, 3),
  abroad = tileOf(40, 0, 3);
const packed = (s: string) => new Uint8Array(gzipSync(s));

/** An archive with one tile. */
const archive = (id: TileId, tile: Uint8Array) =>
  new Uint8Array([
    ...encodeArchiveHead({
      tiles: [{ tileId: latticeTileId(id), offset: 0, length: tile.length }],
      tileDataLength: tile.length,
      tileContents: 1,
      metadata: {},
      internalCompression: PmCompression.Gzip,
      compress: (b) => new Uint8Array(gzipSync(b)),
      tileCompression: PmCompression.Gzip,
      tileType: PmTileType.Unknown,
      clustered: true,
      bounds: { minLon: 0, minLat: 0, maxLon: 1, maxLat: 1 },
    }),
    ...tile,
  ]);
// A real temperature tile: −5 °C in every cell, two hours.
const times = [run, '2026-12-17T07:00:00.000Z'];
const temperature = new Uint8Array(
  gzipSync(
    encodeTile(
      inArchive,
      {
        model: { id: 'ecmwf', name: 'ECMWF', provider: 'ECMWF', resolutionKm: 9 },
        source: 'ecmwf',
        fetchedAt: run,
        ...tileGeometry(inArchive),
        times,
        values: { temperature: times.map(() => new Array(TILE_CELLS * TILE_CELLS).fill(-5)) },
      },
      { run },
    ),
  ),
);
const stations: StationList = {
  builtAt: run,
  stations: [
    {
      id: 'SN1',
      name: 'Fjellet',
      lat: 61.5,
      lon: 8.3,
      elevation: 1200,
      elements: ['temperature'],
    } as StationList['stations'][0],
  ],
};
const day: StationDay = {
  day: '2026-12-17',
  updatedAt: run,
  hours: {
    SN1: [
      { time: '2026-12-17T05:00:00Z', values: { temperature: -7 } },
      { time: '2026-12-17T06:00:00Z', values: { temperature: -6 } },
    ],
  },
};
const manifest: ConditionsManifest = {
  generatedAt: run,
  models: {
    ecmwf: {
      run,
      runs: [run],
      availableAt: run,
      everySec: 21600,
      vars: ['temperature'],
      hours: { from: run, to: run },
      built: NORWAY,
      builtAll: [NORWAY],
      finest: 3,
      format: TILE_FORMAT,
    },
  },
};
const files = new Map<string, Uint8Array>([
  ['manifest.json', new TextEncoder().encode(JSON.stringify(manifest))],
  [archiveKey(set), archive(inArchive, packed('in the archive'))],
  [archiveKey({ ...set, group: 'temperature' }), archive(inArchive, temperature)],
  [tileFileKey(set, single), packed('a file of its own')],
  [STATION_LIST_KEY, packed(JSON.stringify(stations))],
  [stationDayKey('2026-12-17'), packed(JSON.stringify(day))],
  ['core/no/t1/core.json.gz', packed('{"packed":true}')],
  // As fetch hands it over when the object was stored with Content-Encoding: gzip.
  ['core/no/t2/core.json.gz', new TextEncoder().encode('{"packed":false}')],
  ['state/other.json', packed('private')],
]);
const bucket: Bucket = {
  async get(key, o) {
    const f = files.get(key);
    if (!f) return null;
    const b = o?.range ? f.slice(o.range.offset, o.range.offset + o.range.length) : f.slice();
    return { etag: 'e', arrayBuffer: async () => b.buffer as ArrayBuffer };
  },
};
const app = makeApp(() => bucket);
/** The answer's bytes as sent (fetch would unpack a gzip one), its status and headers. */
async function ask(path: string) {
  const res = await app.request(`/api/conditions/${path}`);
  const h = (k: string) => res.headers.get(k) ?? undefined;
  return {
    status: res.status,
    body: new Uint8Array(await res.arrayBuffer()),
    cache: h('Cache-Control') ?? '',
    gzip: h('Content-Encoding') === 'gzip',
    type: h('Content-Type'),
  };
}
const parsed = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b));
const text = (b: Uint8Array) => gunzipSync(b).toString();
const path = (t: TileId) => tilePath('ecmwf', run, 'wind', t);

test('a tile from the archive, one of its own file, and the latest run', async () => {
  const a = await ask(path(inArchive));
  assert.equal(a.gzip, true);
  assert.equal(text(a.body), 'in the archive');
  assert.match(a.cache, /immutable/);
  assert.equal(text((await ask(path(single))).body), 'a file of its own');
  const latest = await ask(`tile/ecmwf/wind/3/${inArchive.x}/${inArchive.y}`);
  assert.equal(text(latest.body), 'in the archive');
  assert.doesNotMatch(latest.cache, /immutable/);
});

test('inside the built box but without land: an empty tile; outside it, or not built ahead: nothing', async () => {
  const t = decodeTile(new Uint8Array(gunzipSync(new Uint8Array((await ask(path(nowhere))).body))));
  assert.deepEqual(t.header.vars, []);
  assert.equal((await ask(path(abroad))).status, 404);
  assert.equal((await ask(tilePath('ecmwf', run, 'aloft', nowhere))).status, 404);
});

test('a core file goes out packed only when its bytes are', async () => {
  assert.equal((await ask('core/no/t1/core.json.gz')).gzip, true);
  assert.equal((await ask('core/no/t2/core.json.gz')).gzip, false);
});

test('cells: cut out of the built tiles; a bad box is a 400', async () => {
  const a = await ask('cells?bbox=61.49,8.29,61.51,8.31');
  const c = parsed(a.body);
  assert.equal(c.weather.length, 1);
  assert.deepEqual(c.weather[0].times, times);
  assert.ok(c.weather[0].values.temperature[1].every((v: number) => v === -5));
  assert.equal(a.cache, 'public, max-age=300');
  assert.equal((await ask('cells')).status, 400);
  assert.equal((await ask('cells?bbox=50,0,70,30')).status, 400); // larger than MAX_CELLS
});

test('stations: the list, an hour, a series', async () => {
  assert.equal(parsed((await ask('stations')).body).stations[0].id, 'SN1');
  assert.deepEqual(parsed((await ask('stations/at/2026-12-17T06:00:00Z')).body).values, { SN1: { temperature: -6 } });
  const s = parsed((await ask('stations/SN1?hours=2&end=2026-12-17T06:00:00Z')).body);
  assert.deepEqual(s.values.temperature, [-7, -6]);
  assert.equal((await ask('stations/SN9')).status, 404);
});

test('only the known paths reach the bucket', async () => {
  for (const p of [
    'state/other.json',
    'core/../state/other.json',
    `tiles/ecmwf/${runKey(run)}/wind/3/x/1.json`,
    'tiles/other/x/wind/3/1/1.json',
    'places',
  ]) {
    const a = await ask(p);
    assert.equal(a.status, 404, p);
    assert.equal(a.cache, 'no-store');
    assert.deepEqual(parsed(a.body), { error: 'not served here' });
  }
});
