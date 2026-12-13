import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basemap, cachedTileSources, providerTileUrl, TERRAIN_TILES } from '../src/index';

test('cachedTileSources: terrain, OpenTopoMap and swisstopo, not Kartverket, Esri or EOX', () => {
  const s = cachedTileSources();
  for (const name of ['terrain', 'opentopomap', 'swisstopo-farbe', 'swisstopo-grau', 'swisstopo-winter', 'swisstopo-skitouren', 'swisstopo-schneeschuhrouten'])
    assert.ok(s.has(name), name);
  for (const id of ['kartverket', 'kartverket-greyscale', 'esri-imagery', 's2-cloudless']) assert.equal(basemap(id).tiles?.cache, undefined, id);
  assert.equal(s.get('terrain'), TERRAIN_TILES);
});

test('providerTileUrl: each provider keeps its own order of z, x and y', () => {
  assert.equal(providerTileUrl(TERRAIN_TILES, 12, 2140, 1160), 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2140/1160.png');
  const k = { url: 'https://example.org/{key}/{z}/{y}/{x}.png', tileSize: 256, maxzoom: 17 };
  assert.equal(providerTileUrl(k, 3, 4, 5, 'abc'), 'https://example.org/abc/3/5/4.png');
});
