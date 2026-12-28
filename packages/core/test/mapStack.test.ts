// Under a country we draw ourselves no other map shows (mapStack.ts `tileUnder`), in Auto's stacks. The countries come
// from the maps, so a new one is checked without new test code; the named places are the ones the rule was made for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASEMAPS,
  FILL_MARGIN_KM,
  NAME_LAYERS,
  basemap,
  boxAgainstShape,
  inShapeGrown,
  isTileset,
  mercatorBox,
  mercatorRange,
  namesFor,
  probeTile,
  shape,
  stackLayers,
  tilePlace,
  takesRock,
  tileUnder,
  type Drawn,
  type TilesetTiles,
} from '../src/index';

const none = () => false;
const missing =
  (...names: string[]) =>
  (s: TilesetTiles) =>
    names.includes(s.tileset);
const world = (id = 'topo') => stackLayers(basemap(id))[0];
const tileAt = (lon: number, lat: number, z: number) => {
  const r = mercatorRange({ west: lon, east: lon + 1e-6, south: lat - 1e-6, north: lat }, z);
  return mercatorBox(z, r.x0, r.y0);
};
/** What is left of the world map's tile over a place: whole, none, or the countries cut out of it. */
const left = (lon: number, lat: number, z: number, gone: (s: TilesetTiles) => boolean = none, id = 'topo') => {
  const { skip, cut } = tileUnder(world(id), tileAt(lon, lat, z), z, gone);
  return skip ? 'none' : cut.length ? cut.map((a) => a.shape.id).sort() : 'whole';
};

test('the world map is left out inside a country we draw, whole outside it, and cut at its border', () => {
  for (const id of ['topo', 'grey']) {
    assert.equal(left(6.0, 45.2, 13, none, id), 'none', 'the French Alps');
    assert.equal(left(2.5, 46.5, 8, none, id), 'none', 'central France');
    assert.equal(left(12.0, 43.0, 13, none, id), 'none', 'Umbria');
    assert.equal(left(15.0, 62.5, 13, none, id), 'none', 'Sweden');
    for (const z of [10, 12, 13, 15]) assert.equal(left(13.5, 47.3, z, none, id), 'none', `Austria, zoom ${z}`);
    assert.equal(left(-3.7, 40.4, 13, none, id), 'whole', 'Madrid');
    assert.deepEqual(left(0.65, 42.69, 11, none, id), ['fr-ign'], 'the Pyrenees');
    assert.deepEqual(left(13.5, 47.3, 8, none, id), ['at'], 'Austria has two sets: cut once');
    assert.deepEqual(
      left(6.95, 45.5, 8, none, id),
      ['ch-swisstopo', 'fr-ign', 'it-igmi'],
      'all three round Mont Blanc',
    );
    assert.ok(left(2.5, 46.5, 5, none, id).includes('fr-ign'), 'zoomed out');
  }
});

test('a set that is missing leaves its country to the world map, and only its own', () => {
  assert.equal(left(6.0, 45.2, 13, missing('ign-topo')), 'whole');
  assert.deepEqual(left(6.95, 45.5, 8, missing('ign-topo')), ['ch-swisstopo', 'it-igmi']);
  assert.equal(left(12.0, 43.0, 13, missing('ign-topo')), 'none');
  assert.equal(left(13.5, 47.3, 11, missing('bev-topo-14')), 'none', "BEV's own map is still there");
});

// Those in Auto: a map picked by name only (`auto: false`) isn't in the world map's stack.
const drawings = BASEMAPS.filter(
  (p) => p.tiles && isTileset(p.tiles) && p.tiles.vector && p.footprint && p.map?.auto !== false,
);

test('every country we draw: no zoom of the world map shows inside, but for a gap along the border', () => {
  assert.ok(drawings.length >= 4);
  const l = world();
  assert.equal(l.drawnFrom, Math.min(...drawings.map((p) => (p.tiles as TilesetTiles).minzoom ?? 0)));
  for (const p of drawings) {
    const s = shape(p.footprint!.shape),
      ring = s.rings.reduce((a, b) => (b.length > a.length ? b : a));
    for (let z = 4; z <= l.tiles.maxzoom; z++)
      for (let i = 0; i < ring.length; i += Math.ceil(ring.length / 25)) {
        const [lon, lat] = ring[i],
          b = tileAt(lon, lat, z),
          d = l.drawnBy!(b, z).filter((d) => d.area.shape === s);
        // On the outline: never skipped, and cut.
        assert.ok(!d.some((x) => x.whole), `${p.id} ${z}: a tile on the border is needed`);
        assert.ok(d.every((x) => x.area.growKm < 0 && x.area.growKm >= -FILL_MARGIN_KM));
        if (z <= 9) assert.ok(d.length, `${p.id} ${z}: cut`); // finer, a tile may lie wholly in the gap
      }
  }
});

test('a tile is only left out when all of it is further in than the gap: small ones along the border too', () => {
  let near = 0;
  assert.deepEqual(left(7.51, 43.776, 15), ['fr-ign'], 'the harbour of Menton, where our ground ends short');
  for (const p of drawings) {
    const ring = shape(p.footprint!.shape).rings.reduce((a, b) => (b.length > a.length ? b : a));
    for (let i = 0; i < ring.length; i += Math.ceil(ring.length / 60))
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const b = tileAt(ring[i][0] + dx * 0.01, ring[i][1] + dy * 0.007, 15);
        for (const d of world().drawnBy!(b, 15)) {
          if (!d.whole) near++;
          else
            for (const lon of [b.west, b.east])
              for (const lat of [b.south, b.north])
                assert.ok(inShapeGrown(d.area.shape, { lat, lon }, d.area.growKm), `${p.id} at ${lat}, ${lon}`);
        }
      }
  }
  assert.ok(near > 50, `${near} tiles in the gap`);
});

test('a map of a country is cut by our drawing of that country only', () => {
  for (const l of stackLayers(basemap('topo')).slice(1))
    for (const b of [tileAt(10.95, 46.8, 9), tileAt(7.0, 45.8, 9)])
      for (const d of l.drawnBy?.(b, 9) ?? [])
        assert.equal(d.area.shape.name, shape(l.map.footprint!.shape).name, l.map.id);
});

test("the tile that says whether a set is there lies over its country, and in the set's zooms", () => {
  const seen = new Map<string, Drawn>();
  for (const [lon, lat] of [
    [2.5, 46.5],
    [12, 43],
    [15, 62.5],
    [13.5, 47.3],
  ])
    for (const d of world().drawnBy!(tileAt(lon, lat, 9), 9)) seen.set(d.tiles.tileset, d);
  assert.deepEqual([...seen.keys()].sort(), ['bev-oek', 'bev-topo-14', 'igmi-topo', 'ign-topo', 'lantmateriet-topo']);
  for (const d of seen.values()) {
    const { z, x, y } = probeTile(d);
    assert.equal(z, d.tiles.minzoom);
    assert.notEqual(boxAgainstShape(d.area.shape, mercatorBox(z, x, y), 0), 'outside', d.tiles.tileset);
  }
});

test('packs are not touched: which layers draw a tile says nothing of our drawings', () => {
  const r = mercatorRange({ west: 6, east: 6.001, south: 45.2, north: 45.201 }, 13);
  assert.equal(tilePlace(world(), 13, r.x0, r.y0), 'whole');
});

test('names over imagery: every map we draw, offered and fetched only in its country', () => {
  assert.deepEqual(NAME_LAYERS.map((l) => l.map.id).sort(), drawings.map((p) => p.id).sort());
  const at = (lon: number, lat: number) =>
    namesFor({ west: lon, east: lon + 0.1, south: lat, north: lat + 0.1 }).map((p) => p.id);
  assert.deepEqual(at(6.3, 44.9), ['ign-topo'], 'the Écrins');
  assert.deepEqual(at(13.5, 47.3), ['bev-topo'], 'Austria');
  assert.deepEqual(at(8.3, 61.6), ['kartverket-n50'], 'Jotunheimen');
  assert.deepEqual(at(8.0, 46.5), ['swisstopo-topo'], 'Switzerland, inside the box around Italy');
  const ign = NAME_LAYERS.find((l) => l.map.id === 'ign-topo')!;
  const place = (lon: number, lat: number) => {
    const r = mercatorRange({ west: lon, east: lon + 1e-6, south: lat - 1e-6, north: lat }, 12);
    return tilePlace(ign, 12, r.x0, r.y0);
  };
  assert.equal(place(6.3, 44.9), 'whole');
  assert.equal(place(8.0, 46.5), 'skip');
  assert.equal(ign.drawnTo, undefined, 'names stay at every zoom');
});

test('the drawn rock goes with the topo maps we draw ourselves, not with pictures or imagery', () => {
  const of = (id: string) => takesRock(basemap(id));
  for (const id of ['topo', 'grey', 'ign-topo', 'ign-topo-grey', 'kartverket-n50']) assert.equal(of(id), true, id);
  assert.ok(BASEMAPS.filter((p) => p.kind === 'satellite' || p.kind === 'winter').every((p) => !takesRock(p)));
  assert.equal(of('opentopomap'), false);
});
