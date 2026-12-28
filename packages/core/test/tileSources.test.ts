import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basemap, isTileset, providerTileUrl, tilesetKey, tilesets, tilesetTileUrl } from '../src/index';

test('providerTileUrl: each provider keeps its own order of z, x and y', () => {
  assert.equal(
    providerTileUrl({ url: 'https://example.org/{z}/{x}/{y}.png', tileSize: 256, maxzoom: 15 }, 12, 2140, 1160),
    'https://example.org/12/2140/1160.png',
  );
  const k = { url: 'https://example.org/{z}/{y}/{x}.png', tileSize: 256, maxzoom: 17 };
  assert.equal(providerTileUrl(k, 3, 4, 5), 'https://example.org/3/5/4.png');
});

test('providerTileUrl: a service asked by box gets the tile in Web Mercator metres', () => {
  const t = { url: 'https://example.org/?bbox={bbox}', tileSize: 512, maxzoom: 16 };
  const box = providerTileUrl(t, 1, 1, 0).split('=')[1].split(',').map(Number);
  assert.deepEqual(box.map(Math.round), [0, 0, 20037508, 20037508]);
});

test('tilesets: BEV is a prebuilt tile set', () => {
  const bev = basemap('bev').tiles!;
  assert.ok(isTileset(bev));
  assert.equal(tilesets().get('bev-oek'), bev);
  assert.deepEqual([...tilesets().keys()].sort(), [
    'bev-oek',
    'bev-topo-14',
    'igmi-topo',
    'ign-topo',
    'kartverket-n50',
    'lantmateriet-topo',
    'rock-galdhopiggen',
    'rock-haute-savoie',
    'rock-hurrungane',
    'rock-kalkkoegel',
    'rock-reisskofel',
    'swisstopo-topo',
  ]);
  assert.equal(tilesetKey('bev-oek'), 'tilesets/bev-oek.pmtiles');
  assert.equal(
    tilesetTileUrl('https://example.org/api/tilesets', 'bev-oek', 14, 8710, 5760),
    'https://example.org/api/tilesets/bev-oek/14/8710/5760',
  );
});
