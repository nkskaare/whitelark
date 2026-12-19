import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basemap, cacheName, cachedTileSources, isTileset, providerTileUrl, TERRAIN_TILES, tilesetKey, tilesets, tilesetTileUrl } from '../src/index';

test('cachedTileSources: terrain, OpenTopoMap and swisstopo, not Kartverket, Esri or EOX', () => {
  const s = cachedTileSources();
  for (const name of ['terrain', 'opentopomap', 'swisstopo-farbe', 'swisstopo-grau', 'swisstopo-winter', 'swisstopo-skitouren', 'swisstopo-schneeschuhrouten'])
    assert.ok(s.has(name), name);
  for (const id of ['kartverket', 'kartverket-greyscale', 'esri-imagery', 's2-cloudless']) assert.equal(basemap(id).tiles && cacheName(basemap(id).tiles!), undefined, id);
  assert.equal(s.get('terrain'), TERRAIN_TILES);
});

test('providerTileUrl: each provider keeps its own order of z, x and y', () => {
  assert.equal(providerTileUrl(TERRAIN_TILES, 12, 2140, 1160), 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2140/1160.png');
  const k = { url: 'https://example.org/{key}/{z}/{y}/{x}.png', tileSize: 256, maxzoom: 17 };
  assert.equal(providerTileUrl(k, 3, 4, 5, 'abc'), 'https://example.org/abc/3/5/4.png');
});

test('tilesets: BEV is a prebuilt tile set, in the cache under its own name', () => {
  const bev = basemap('bev').tiles!;
  assert.ok(isTileset(bev));
  assert.equal(cacheName(bev), 'bev-oek');
  assert.equal(cachedTileSources().get('bev-oek'), bev);
  assert.deepEqual([...tilesets().keys()], ['bev-oek']);
  assert.equal(tilesetKey('bev-oek'), 'tilesets/bev-oek.pmtiles');
  assert.equal(tilesetTileUrl('https://example.org/api/tilesets', 'bev-oek', 14, 8710, 5760), 'https://example.org/api/tilesets/bev-oek/14/8710/5760');
});
