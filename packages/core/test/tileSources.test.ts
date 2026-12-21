import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basemap, isTileset, providerTileUrl, TERRAIN_TILES, tilesetKey, tilesets, tilesetTileUrl } from '../src/index';

test('providerTileUrl: each provider keeps its own order of z, x and y', () => {
  assert.equal(
    providerTileUrl(TERRAIN_TILES, 12, 2140, 1160),
    'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2140/1160.png',
  );
  const k = { url: 'https://example.org/{z}/{y}/{x}.png', tileSize: 256, maxzoom: 17 };
  assert.equal(providerTileUrl(k, 3, 4, 5), 'https://example.org/3/5/4.png');
});

test('tilesets: BEV is a prebuilt tile set', () => {
  const bev = basemap('bev').tiles!;
  assert.ok(isTileset(bev));
  assert.equal(tilesets().get('bev-oek'), bev);
  assert.deepEqual([...tilesets().keys()].sort(), ['bev-oek', 'igmi-topo']);
  assert.equal(tilesetKey('bev-oek'), 'tilesets/bev-oek.pmtiles');
  assert.equal(
    tilesetTileUrl('https://example.org/api/tilesets', 'bev-oek', 14, 8710, 5760),
    'https://example.org/api/tilesets/bev-oek/14/8710/5760',
  );
});
