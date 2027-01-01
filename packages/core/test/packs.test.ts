import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basemap } from '../src/basemaps';
import type { BBox } from '../src/domain';
import { mercatorBox, mercatorRange, probeTile, stackLayers, tileLayers } from '../src/mapStack';
import {
  detailMatters,
  fittingDetail,
  packDrawable,
  packSets,
  packSource,
  packConditions,
  packTileLayers,
  packTiles,
  packWeather,
  packZooms,
  planPack,
  PACK_MAX_BYTES,
} from '../src/packs';
import { isArchive, type TilesetTiles } from '../src/tileSources';
import { tilesFor } from '../src/tiles';

const box = (west: number, south: number, east: number, north: number): BBox => ({ west, south, east, north });
const HEMSEDAL = box(8.3, 60.8, 8.75, 60.98);
const DAVOS = box(9.7, 46.7, 9.95, 46.88);
const INNSBRUCK = box(11.2, 47.15, 11.55, 47.32);
/** Across the Swiss–Austrian border: the Rätikon, Prättigau to Montafon. */
const RATIKON = box(9.75, 46.95, 10.0, 47.1);
/** Across Austria's border with Italy: the Ötztal Alps, Obergurgl to Val Senales. */
const OTZTAL = box(10.85, 46.7, 11.1, 46.88);
const ECRINS = box(6.2, 44.8, 6.45, 44.95);
const KEBNEKAISE = box(18.3, 67.8, 18.8, 68.0);
/** Across the border between Norway and Sweden. */
const RIKSGRANSEN = box(17.9, 68.35, 18.3, 68.5);

const missing =
  (...names: string[]) =>
  (s: TilesetTiles) =>
    names.includes(s.tileset);
/** The maps whose tile a pack keeps over a place. */
const kept = (lon: number, lat: number, z: number, gone = missing(), map = 'topo') => {
  const { x0: x, y0: y } = mercatorRange(box(lon, lat, lon + 1e-6, lat + 1e-6), z);
  return packTileLayers(basemap(map), 'standard', z, x, y, gone).map((t) => t.layer.map.id);
};

test('mercatorRange finds the tiles mercatorBox draws', () => {
  for (const z of [8, 12, 15]) {
    const r = mercatorRange(DAVOS, z);
    const nw = mercatorBox(z, r.x0, r.y0),
      se = mercatorBox(z, r.x1, r.y1);
    assert.ok(nw.west <= DAVOS.west && nw.north >= DAVOS.north, `z${z} north-west`);
    assert.ok(se.east >= DAVOS.east && se.south <= DAVOS.south, `z${z} south-east`);
  }
});

test("Auto's stack: the maps underneath, bottom first, and Kartverket's tiles skip OpenTopoMap's inside Norway", () => {
  const ids = stackLayers(basemap('topo')).map((l) => l.map.id);
  assert.deepEqual(ids, [
    'opentopomap',
    'basemap-at',
    'bev',
    'igmi',
    'swisstopo',
    'bev-topo',
    'igmi-topo',
    'ign-topo',
    'swisstopo-topo',
    'lantmateriet-topo',
    'kartverket',
    'kartverket-n50',
  ]);
  const [z, { x0: x, y0: y }] = [14, mercatorRange(box(8.5, 60.9, 8.51, 60.91), 14)];
  assert.deepEqual(
    tileLayers(basemap('topo'), z, x, y).map((t) => [t.layer.map.id, t.place]),
    [
      ['kartverket', 'whole'], // for packs: online our drawing keeps it out (tileUnder)
      ['kartverket-n50', 'whole'],
    ],
  );
  const s = mercatorRange(box(15.6, 78.2, 15.61, 78.21), 12); // Longyearbyen: past our drawing
  const svalbard = tileLayers(basemap('topo'), 12, s.x0, s.y0).map((t) => t.layer.map.id);
  assert.ok(svalbard.includes('kartverket') && !svalbard.includes('kartverket-n50'), svalbard.join());
});

test('under a map we draw ourselves no other map shows, unless ours is missing', () => {
  const inside = mercatorBox(13, 4356, 2872); // Innsbruck
  const names = (id: string, b = inside, z = 12, map = 'topo') =>
    stackLayers(basemap(map))
      .find((l) => l.map.id === id)!
      .drawnBy?.(b, z)
      .map((d) => `${d.tiles.tileset} ${d.whole ? 'whole' : 'part'}`);
  assert.deepEqual(names('opentopomap'), ['bev-oek whole', 'bev-topo-14 whole']);
  assert.deepEqual(names('opentopomap', inside, 13), ['bev-oek whole', 'bev-topo-14 whole']);
  assert.deepEqual(
    names('opentopomap', inside, 13, 'topo-paper'),
    ['bev-oek whole'],
    "with paper maps preferred, from there BEV's own map keeps it out",
  );
  assert.deepEqual(names('basemap-at'), ['bev-topo-14 whole'], "BEV's pictures leave it be: it shows if they fail");
  assert.deepEqual(names('bev'), ['bev-topo-14 whole']);
  assert.deepEqual(names('bev', inside, 13), ['bev-topo-14 whole'], 'drawn at every zoom');
  assert.deepEqual(
    names('bev', inside, 13, 'topo-paper'),
    [],
    'the drawing ends at zoom 12.3: from there the pictures show',
  );
  assert.deepEqual(
    names('bev', inside, 15, 'bev-topo'),
    ['bev-topo-14 whole'],
    'picked by name, it is drawn at every zoom',
  );
  const relief = (map: string) => stackLayers(basemap(map)).find((l) => l.map.id === 'bev')!.ownReliefFrom;
  assert.equal(relief('topo'), undefined);
  assert.equal(relief('topo-paper'), 12.3, 'from there it goes over our hillshade');
  assert.equal(relief('bev-topo'), undefined);
  assert.deepEqual(names('igmi'), []);
  assert.deepEqual(names('bev', OTZTAL), ['bev-topo-14 part'], 'cut at the border, by its own country only');
  const hemsedal = mercatorBox(13, 4290, 2360);
  assert.deepEqual(names('kartverket', hemsedal), ['kartverket-n50 whole']);
});

test('a pack keeps our own drawing, and no other map under it', () => {
  for (const z of [7, 8, 12, 14]) assert.deepEqual(kept(2.5, 46.5, z), ['ign-topo'], `central France, zoom ${z}`);
  assert.deepEqual(kept(18.5, 67.9, 14), ['lantmateriet-topo'], "without Kartverket's empty tiles");
  assert.deepEqual(kept(12.0, 43.0, 13), ['igmi-topo'], 'Umbria, without the pictures of IGMI');
  assert.deepEqual(kept(6.3, 44.9, 13, missing(), 'grey'), ['ign-topo'], 'and in the grey stack');
});

test('in Austria a pack keeps our drawing at every zoom; with Paper, the pictures from where they take over', () => {
  assert.deepEqual(kept(11.4, 47.2, 14), ['bev-topo']);
  assert.deepEqual(kept(11.4, 47.2, 12, missing(), 'topo-paper'), ['bev-topo']);
  assert.deepEqual(kept(11.4, 47.2, 13, missing(), 'topo-paper'), ['bev'], 'and not basemap.at, which BEV covers');
});

test('a tile set that is missing: the pictures under it go in the pack', () => {
  assert.deepEqual(kept(12.0, 43.0, 13, missing('igmi-topo')), ['igmi']);
  assert.deepEqual(kept(6.3, 44.9, 13, missing('ign-topo')), []);
  assert.deepEqual(kept(11.4, 47.2, 13, missing('bev-topo-14')), ['bev']);
  assert.deepEqual(kept(11.4, 47.2, 13, missing('bev-topo-14', 'bev-oek')), ['basemap-at']);
  assert.deepEqual(kept(8.5, 60.9, 13), ['kartverket-n50']);
  assert.deepEqual(kept(8.5, 60.9, 13, missing('kartverket-n50')), ['kartverket']);
  assert.deepEqual(kept(9.83, 46.8, 13), ['swisstopo-topo']);
  assert.deepEqual(kept(9.83, 46.8, 13, missing('swisstopo-topo')), ['swisstopo']);
});

test('a pack of the Écrins or Kebnekaise: nothing blank, and the detail level changes nothing', () => {
  for (const [b, id] of [
    [ECRINS, 'ign-topo'],
    [KEBNEKAISE, 'lantmateriet-topo'],
  ] as const) {
    const p = planPack(b, { basemap: 'topo', detail: 'overview' });
    assert.ok(p.map.maps.includes(id), p.map.maps.join());
    assert.equal(p.map.blank, 0);
  }
  assert.equal(detailMatters(KEBNEKAISE, { basemap: 'topo' }), false, "none of Kartverket's empty tiles");
  assert.equal(detailMatters(ECRINS, { basemap: 'ign-topo' }), false);
  assert.equal(detailMatters(HEMSEDAL, { basemap: 'topo' }), false);
  assert.equal(detailMatters(HEMSEDAL, { basemap: 'topo-paper' }), true);
});

test('across the border between Norway and Sweden: both maps, nothing blank', () => {
  const p = planPack(RIKSGRANSEN, { basemap: 'topo', detail: 'standard' });
  assert.deepEqual(p.map.maps.sort(), ['kartverket', 'kartverket-n50', 'lantmateriet-topo']);
  assert.equal(p.map.blank, 0);
  const paper = planPack(RIKSGRANSEN, { basemap: 'topo-paper', detail: 'standard' });
  assert.deepEqual(paper.map.maps.sort(), ['kartverket', 'lantmateriet-topo']);
  assert.equal(paper.map.blank, 0);
});

test('the zooms of a pack: pictures by its detail, our drawings whole, or to where the map under them takes over', () => {
  const of = (id: string, map = 'topo') => stackLayers(basemap(map)).find((l) => l.map.id === id)!;
  assert.deepEqual(packZooms(of('kartverket'), 'overview'), [8, 13]);
  assert.deepEqual(packZooms(of('kartverket'), 'detailed'), [8, 15]);
  assert.deepEqual(packZooms(of('ign-topo'), 'overview'), [7, 14]);
  assert.deepEqual(packZooms(of('bev-topo', 'topo-paper'), 'detailed'), [7, 12]);
  assert.deepEqual(packZooms(of('bev-topo'), 'overview'), [7, 14]);
  assert.deepEqual(packZooms(of('bev-topo', 'bev-topo'), 'overview'), [7, 14]);
});

test('the sets to ask about before a build: those that reach the box, each with a tile to ask for', () => {
  const sets = (b: BBox) => packSets(basemap('topo'), b).map((s) => s.tiles.tileset);
  assert.deepEqual(sets(OTZTAL), ['bev-oek', 'bev-topo-14', 'igmi-topo', 'swisstopo-topo']);
  assert.deepEqual(sets(HEMSEDAL), ['kartverket-n50']);
  for (const s of packSets(basemap('topo'), OTZTAL)) assert.ok(probeTile(s).z >= 4);
});

test('a pack can be drawn while its maps are the ones the app draws', () => {
  assert.ok(packDrawable('topo', [{ map: 'kartverket' }, { map: 'ign-topo', tileset: 'ign-topo' }]));
  assert.ok(!packDrawable('topo', [{ map: 'bev-topo', tileset: 'bev-topo' }]), 'an older set');
  assert.ok(!packDrawable('topo', [{ map: 'gone' }]));
});

test('a pack of Hemsedal on paper: Kartverket only, nothing blank, the same tiles as the prebuilt pack', () => {
  assert.deepEqual(planPack(HEMSEDAL, { basemap: 'topo', detail: 'standard' }).map.maps, ['kartverket-n50']);
  const p = planPack(HEMSEDAL, { basemap: 'topo-paper', detail: 'detailed' });
  assert.deepEqual(p.map.maps, ['kartverket']);
  assert.equal(p.map.blank, 0);
  assert.deepEqual(p.map.credits, ['© Kartverket']);
  // The prebuilt Hemsedal pack (the removed build_pack.py) had 1470 tiles at z15, the same box.
  let z15 = 0;
  for (const t of packTiles(HEMSEDAL, 15)) if (t.z === 15) z15++;
  assert.equal(z15, 1470);
  assert.equal(p.weather.model, 'met-nordic');
  assert.equal(p.weather.blank, 0);
  assert.ok(p.fits);
});

test('a pack of Davos reads swisstopo from its archive, and Innsbruck gets BEV with our drawing', () => {
  const d = planPack(DAVOS, { basemap: 'topo', detail: 'standard' });
  // Zoomed out, the box's tiles reach Austria (a z8 tile is 1.4° wide): its maps draw there, as online.
  assert.ok(d.map.maps.includes('swisstopo'));
  assert.equal(d.map.blank, 0);
  assert.equal(d.weather.model, 'icon-ch');
  const swiss = stackLayers(basemap('topo')).find((l) => l.map.id === 'swisstopo')!;
  assert.ok(isArchive(packSource(swiss)));
  const i = planPack(INNSBRUCK, { basemap: 'topo', detail: 'standard' });
  assert.ok(i.map.maps.includes('bev') && i.map.maps.includes('bev-topo'), i.map.maps.join());
  assert.equal(i.map.blank, 0);
});

test('across the Swiss–Austrian border, every tile is drawn: swisstopo and the Austrian maps meet, no gap', () => {
  const p = planPack(RATIKON, { basemap: 'topo', detail: 'standard' });
  assert.ok(p.map.maps.includes('swisstopo') && p.map.maps.includes('bev'), p.map.maps.join());
  assert.equal(p.map.blank, 0);
});

test('across the Italian border, our drawing fills the Italian side: no tile left blank', () => {
  const p = planPack(OTZTAL, { basemap: 'topo', detail: 'standard' });
  assert.ok(p.map.maps.includes('igmi-topo') && p.map.maps.includes('bev'), p.map.maps.join());
  assert.equal(p.map.blank, 0);
  assert.ok(!p.map.maps.includes('opentopomap'));
  for (const { z, x, y } of packTiles(OTZTAL, 12))
    for (const t of packTileLayers(basemap('topo'), 'standard', z, x, y))
      assert.notEqual(t.layer.map.id, 'opentopomap');
});

test('one weather model: Auto picks at the centre, a picked one is kept, and past its edge is blank', () => {
  // A box over MET Nordic's south edge (54.5° N), in Denmark and the Baltic: half without MET Nordic.
  const edge = box(9.0, 53.5, 10.0, 55.5);
  const w = packWeather(edge, 'met-nordic');
  assert.equal(w.model, 'met-nordic');
  assert.ok(w.blank > 0.3 && w.blank < 0.7, `${w.blank}`);
  assert.equal(packWeather(HEMSEDAL, 'ecmwf').model, 'ecmwf');
  assert.ok(packWeather(HEMSEDAL, 'ecmwf').files < packWeather(HEMSEDAL).files, 'a 9 km model has fewer tiles');
});

test('the size limit: a big box fits only at a lower detail, a huge one not at all', () => {
  const small = fittingDetail(HEMSEDAL, { basemap: 'topo' });
  assert.equal(small, 'detailed');
  // Jotunheimen to Hemsedal, about 110 × 110 km: too big at Detailed, fits as an overview.
  const big = box(7.6, 60.6, 9.6, 61.6);
  const b = planPack(big, { basemap: 'topo-paper', detail: 'detailed', stopPastLimit: true });
  assert.ok(!b.fits && b.bytes > PACK_MAX_BYTES);
  assert.equal(fittingDetail(big, { basemap: 'topo-paper' }), 'overview');
  assert.equal(fittingDetail(big, { basemap: 'topo' }), undefined, 'our drawing is kept whole, so it has no overview');
  // Southern Norway, about 380 × 550 km: too big even as an overview.
  assert.equal(fittingDetail(box(5, 59, 12, 64), { basemap: 'topo' }), undefined);
});

test("a pack's conditions: one model's tiles, aloft, daily products and core parts in the box, nothing else", () => {
  const NORWAY_BOX = box(4.5, 57.9, 31.3, 71.3),
    ALPS_BOX = box(1.5, 43.2, 16.3, 49.5);
  const model = (run: string, finest: number, built: BBox[]) => ({
    run,
    runs: [run, '2026-12-20T06:00:00.000Z'],
    availableAt: run,
    everySec: 3600,
    vars: ['temperature' as const],
    hours: { from: run, to: run },
    builtAll: built,
    finest,
  });
  const m = {
    generatedAt: '2026-12-20T14:00:00.000Z',
    models: {
      'met-nordic': model('2026-12-20T13:00:00.000Z', 0, [NORWAY_BOX]),
      'icon-ch': model('2026-12-20T12:00:00.000Z', 0, [ALPS_BOX]),
      ecmwf: model('2026-12-20T06:00:00.000Z', 3, [NORWAY_BOX, ALPS_BOX]),
    },
    daily: {
      senorge: {
        from: '2026-12-06',
        to: '2026-12-22',
        day: '2026-12-20',
        days: ['2026-12-20'],
        name: 'seNorge',
        builtAll: [NORWAY_BOX],
        builtAt: '',
      },
      snowgrid: {
        from: '2026-12-06',
        to: '2026-12-22',
        day: '2026-12-20',
        days: ['2026-12-20'],
        name: 'SNOWGRID',
        builtAll: [box(9.5, 46.3, 17.2, 49.1)],
        builtAt: '',
      },
    },
    cores: {
      varsom: { path: 'core/varsom/a.json', generatedAt: '', box: NORWAY_BOX, source: 'varsom' },
      regobs: { path: 'core/regobs/a.json', generatedAt: '', box: NORWAY_BOX, source: 'regobs' },
      slf: { path: 'core/slf/a.json', generatedAt: '', box: box(5.9, 45.8, 10.6, 47.9), source: 'slf' },
    },
  };
  const c = packConditions(m, HEMSEDAL);
  assert.equal(c.model, 'met-nordic');
  assert.equal(c.aloft, 'ecmwf');
  assert.deepEqual(Object.keys(c.manifest.models).sort(), ['ecmwf', 'met-nordic']);
  assert.deepEqual(c.manifest.models['met-nordic'].builtAll, [HEMSEDAL]);
  assert.deepEqual(c.manifest.models['met-nordic'].vars, ['temperature'], 'what the model has comes along');
  assert.deepEqual(Object.keys(c.manifest.daily ?? {}), ['senorge']);
  assert.deepEqual(Object.keys(c.manifest.cores ?? {}).sort(), ['regobs', 'varsom']);
  assert.equal(c.manifest.core?.path, 'core/varsom/a.json');
  // Five groups of MET Nordic from level 0 up, aloft at levels 3 and 4, seNorge from level 3, two core files.
  const tiles = (from: number, to = 5) => {
    let n = 0;
    for (let l = from; l <= to; l++) n += tilesFor(HEMSEDAL, l).length;
    return n;
  };
  assert.equal(c.paths.length, 5 * tiles(0) + tiles(3, 4) + tiles(3) + 2);
  assert.ok(c.paths.every((p) => !p.includes('icon-ch') && !p.includes('snowgrid') && !p.includes('slf')));
  assert.equal(c.until, '2026-12-23T07:00:00.000Z'); // the run plus MET Nordic's 66 h
  // A model picked by hand is kept. Davos gets ICON-CH and SLF, no seNorge; SNOWGRID as online, where it was built
  // (Austria's box reaches Davos).
  assert.equal(packConditions(m, HEMSEDAL, 'ecmwf').model, 'ecmwf');
  const d = packConditions(m, DAVOS);
  assert.equal(d.model, 'icon-ch');
  assert.deepEqual(Object.keys(d.manifest.cores ?? {}), ['slf']);
  assert.deepEqual(Object.keys(d.manifest.daily ?? {}), ['snowgrid']);
});

test('paper maps preferred: the paper map where a country has one, the vector map elsewhere; a pack holds what shows', () => {
  const at = (id: string, lon: number, lat: number, z = 13) => {
    const { x0: x, y0: y } = mercatorRange(box(lon, lat, lon + 0.0001, lat + 0.0001), z);
    return { shown: tileLayers(basemap(id), z, x, y), packed: packTileLayers(basemap(id), 'standard', z, x, y) };
  };
  const top = (id: string, lon: number, lat: number) => at(id, lon, lat).shown.at(-1)!.layer.map.id;
  for (const [place, lon, lat, vector, paper] of [
    ['Galdhøpiggen', 8.31, 61.64, 'kartverket-n50', 'kartverket'],
    ['Aosta', 7.3, 45.7, 'igmi-topo', 'igmi'],
    ['Chamonix', 6.87, 45.92, 'ign-topo', 'ign-topo'],
    ['Davos', 9.83, 46.8, 'swisstopo-topo', 'swisstopo'],
  ] as const) {
    assert.equal(top('topo', lon, lat), vector, place);
    assert.equal(top('topo-paper', lon, lat), paper, place);
    const packed = (id: string) => at(id, lon, lat).packed.map((t) => t.layer.map.id);
    assert.deepEqual(packed('topo'), [vector], place);
    assert.deepEqual(packed('topo-paper'), [paper], place);
  }
});
