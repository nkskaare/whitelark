// The weather tile pyramid: which tiles cover a box, how levels combine, stitching, and the 16-bit file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_LEVEL,
  MAX_LEVEL,
  TILE_CELLS,
  aggregateTile,
  fitCentre,
  cellCentre,
  decodeTile,
  encodeTile,
  levelFor,
  mergeGrids,
  tileBBox,
  tileGeometry,
  tileKey,
  tileOf,
  tilePoints,
  tilesFor,
  type TileId,
  cellKm,
  finestLevel,
  parentOf,
  childrenOf,
  runContents,
} from '../src/tiles';
import { sampleField } from '../src/grid';
import type { WeatherGrid, WeatherVariable } from '../src/domain';

const NORWAY = { south: 57.9, west: 4.5, north: 71.2, east: 31.2 };
const N = TILE_CELLS * TILE_CELLS;

/** A tile filled by f(cell centre, time). */
function tile(
  id: TileId,
  vars: Partial<Record<WeatherVariable, (lat: number, lon: number, t: number) => number>>,
  times = 2,
): WeatherGrid {
  const pts = tilePoints(id);
  const values: WeatherGrid['values'] = {};
  for (const [v, f] of Object.entries(vars)) {
    values[v as WeatherVariable] = Array.from({ length: times }, (_, t) => pts.map((p) => f!(p.lat, p.lon, t)));
  }
  const { bbox, nx, ny } = tileGeometry(id);
  return {
    model: { id: 'm', name: 'M', provider: 'p', resolutionKm: 9 },
    source: 's',
    fetchedAt: '2026-12-08T00:00:00Z',
    bbox,
    nx,
    ny,
    times: Array.from({ length: times }, (_, t) => `2026-12-08T0${t}:00Z`),
    values,
  };
}

test('a tile contains its own points, and its box', () => {
  const id = tileOf(61.5, 8.4, 3);
  const b = tileBBox(id);
  assert.ok(b.south <= 61.5 && 61.5 < b.north && b.west <= 8.4 && 8.4 < b.east);
  for (const p of tilePoints(id)) assert.deepEqual(tileOf(p.lat, p.lon, 3), id);
  assert.equal(tilePoints(id).length, N);
});

test('levels: all of Norway in 4 × 4 tiles at the coarsest level, an area at the finest', () => {
  assert.equal(tilesFor(NORWAY, 5).length, 16); // the global lattice isn't cut to Norway (3 × 3 before 2026-12-14)
  assert.equal(levelFor(NORWAY), 5);
  assert.equal(levelFor(NORWAY, 4), 5); // never coarser than the coarsest level
  assert.equal(levelFor({ south: 60.65, west: 7.6, north: 61.85, east: 9.3 }), 3);
});

test('one level up: a smooth fit, the strongest gust, wind as a vector', () => {
  const parent: TileId = { level: 4, x: 2, y: 1 };
  const children = new Map<string, WeatherGrid>();
  for (const dy of [0, 1])
    for (const dx of [0, 1]) {
      const id = { level: 3, x: 2 * parent.x + dx, y: 2 * parent.y + dy };
      children.set(
        tileKey(id),
        tile(id, {
          temperature: (lat) => lat, // linear: the fit gives the parent centre's latitude
          windGust: (lat, lon) => lat + lon,
          windSpeed: () => 10,
          windDirection: (_, lon) => (Math.round((lon - 4.2) / 0.15 - 0.5) % 2 ? 350 : 10), // alternating columns
        }),
      );
    }
  const g = aggregateTile(parent, (t) => children.get(tileKey(t)));
  const c = cellCentre(parent.x * TILE_CELLS + 3, parent.y * TILE_CELLS + 5, 4),
    k = 5 * TILE_CELLS + 3;
  assert.ok(Math.abs(g.values.temperature![0][k] - c.lat) < 1e-9);
  assert.ok(Math.abs(g.values.windGust![0][k] - (c.lat + 0.04 + c.lon + 0.075)) < 1e-9); // the north-east child
  const d = g.values.windDirection![0][k];
  assert.ok(d < 1e-6 || d > 360 - 1e-6, `direction ${d}`); // 350° and 10° average to north, not south
  assert.ok(Math.abs(g.values.windSpeed![0][k] - 10 * Math.cos((10 * Math.PI) / 180)) < 1e-9);
});

test('one level up with a child missing: the cells it covers stay missing', () => {
  const parent: TileId = { level: 4, x: 0, y: 0 };
  const id = { level: 3, x: 0, y: 0 };
  const only = tile(id, { temperature: () => 1 });
  const g = aggregateTile(parent, (t) => (tileKey(t) === tileKey(id) ? only : undefined));
  assert.equal(g.values.temperature![0][0], 1);
  assert.ok(Number.isNaN(g.values.temperature![0][TILE_CELLS - 1])); // east half came from a tile not given
});

test('the fit keeps a curve that a plain mean would flatten', () => {
  // z = x² over the 4 × 4 finer cells: the mean of the inner four is 0.25, the surface at the centre is 0.
  const samples = [];
  for (const y of [-1.5, -0.5, 0.5, 1.5]) for (const x of [-1.5, -0.5, 0.5, 1.5]) samples.push({ x, y, z: x * x });
  assert.ok(Math.abs(fitCentre(samples)) < 1e-9);
  // Too few cells for a surface: the mean of those inside the cell.
  assert.equal(
    fitCentre([
      { x: -0.5, y: -0.5, z: 2 },
      { x: 0.5, y: 0.5, z: 4 },
      { x: 1.5, y: 1.5, z: 100 },
    ]),
    3,
  );
  assert.ok(Number.isNaN(fitCentre([{ x: 0, y: 0, z: NaN }])));
});

test('stitched tiles sample like one grid, with gaps as NaN', () => {
  // Three tiles of a 2 × 2 block in Jotunheimen: south-west, south-east and north-east; the north-west one missing.
  const sw = tileOf(61.0, 7.0, 3),
    at = (dx: number, dy: number) => ({ level: 3, x: sw.x + dx, y: sw.y + dy });
  const ids = [at(0, 0), at(1, 0), at(1, 1)];
  const g = mergeGrids(ids.map((id) => ({ id, grid: tile(id, { temperature: (lat, lon) => lat * 10 + lon }) })))!;
  assert.equal(g.nx, 2 * TILE_CELLS);
  assert.equal(g.ny, 2 * TILE_CELLS);
  const mid = (id: TileId) => {
    const b = tileBBox(id);
    return [(b.south + b.north) / 2, (b.west + b.east) / 2];
  };
  const swBox = tileBBox(at(0, 0));
  // Stitched grids are Float32 (the app keeps many): exact to about 1e-4 at these values.
  for (const [lat, lon] of [mid(at(0, 0)), [mid(at(0, 0))[0], swBox.east - 0.01], mid(at(1, 0)), mid(at(1, 1))]) {
    assert.ok(Math.abs(sampleField(g, g.values.temperature![1], lat, lon) - (lat * 10 + lon)) < 1e-3, `${lat},${lon}`);
  }
  const [nwLat, nwLon] = mid(at(0, 1));
  assert.ok(Number.isNaN(sampleField(g, g.values.temperature![0], nwLat, nwLon))); // the north-west tile was not given
});

test('the tile file keeps values to its resolution and missing values as missing', () => {
  const id = { level: 5, x: 1, y: 0 };
  const g = tile(id, { temperature: (lat, lon) => lat - lon, windDirection: () => 359.6, freezingLevel: () => 1234.4 });
  g.values.temperature![1][7] = NaN;
  const bytes = encodeTile(id, g);
  // Plain JSON: rounded to each variable's step, null where missing.
  const file = JSON.parse(new TextDecoder().decode(bytes));
  assert.deepEqual(file.vars, ['temperature', 'windDirection', 'freezingLevel']);
  assert.equal(file.values.temperature[1][7], null);
  assert.equal(file.values.freezingLevel[0][0], 1234);
  for (const x of file.values.temperature[0]) assert.equal(Math.round(x * 10) / 10, x);
  const { header, grid } = decodeTile(bytes);
  assert.deepEqual(header.tile, id);
  assert.equal(grid.model.name, 'M');
  assert.deepEqual(grid.bbox, g.bbox);
  for (let k = 0; k < N; k++)
    assert.ok(Math.abs(grid.values.temperature![0][k] - g.values.temperature![0][k]) <= 0.05 + 1e-9);
  assert.ok(Number.isNaN(grid.values.temperature![1][7]));
  assert.ok(Math.abs(grid.values.windDirection![0][0] - 360) < 1e-9);
  assert.equal(grid.values.freezingLevel![0][0], 1234);
  const compact = decodeTile(bytes, { compact: true }).grid.values.temperature![1];
  assert.ok(compact instanceof Float32Array && Number.isNaN(compact[7]));
});

test('compression: gzip on Compression Streams round-trips, and unpack passes unpacked bytes through', async () => {
  const { streamGzip, unpack } = await import('../src/compression');
  const bytes = new TextEncoder().encode(JSON.stringify({ a: Array.from({ length: 500 }, (_, i) => i % 7) }));
  const packed = await streamGzip.compress(bytes);
  assert.ok(streamGzip.detect(packed) && !streamGzip.detect(bytes));
  assert.ok(packed.length < bytes.length / 3);
  assert.deepEqual(await unpack(streamGzip, packed), bytes);
  assert.deepEqual(await unpack(streamGzip, bytes), bytes);
});

test('bicubic sampling: exact at nodes, curves between them, bilinear next to a gap', async () => {
  const { sampleField, sampleFieldCubic } = await import('../src/grid');
  const g = { bbox: { south: 0, west: 0, north: 3, east: 3 }, nx: 4, ny: 4 };
  const f = Array.from({ length: 16 }, (_, k) => (k % 4) ** 2); // x² along each row
  assert.equal(sampleFieldCubic(g, f, 1, 2), 4);
  // Between x = 1 and 2: x² at 1.5 is 2.25; bilinear gives 2.5, the cubic is closer.
  const cubic = sampleFieldCubic(g, f, 1, 1.5),
    linear = sampleField(g, f, 1, 1.5);
  assert.ok(Math.abs(cubic - 2.25) < Math.abs(linear - 2.25));
  const gap = [...f];
  gap[3] = NaN; // a missing node in the 4 × 4 around (1, 1.5)
  assert.equal(sampleFieldCubic(g, gap, 1, 1.5), sampleField(g, gap, 1, 1.5));
  assert.ok(Number.isNaN(sampleFieldCubic(g, f, 4, 1)));
});

test('daily tiles: same file and fitting, wind as a vector, back as a DailyGrid', async () => {
  const { dailyFromTiles, childrenOf: kids } = await import('../src/tiles');
  const days = ['2026-12-08', '2026-12-09'];
  const make = (id: { level: number; x: number; y: number }) => {
    const { bbox, nx, ny } = tileGeometry(id);
    const cells = nx * ny;
    return {
      model: { id: 'senorge', name: 'seNorge', provider: 'NVE', resolutionKm: 1 },
      source: 's',
      fetchedAt: '',
      bbox,
      nx,
      ny,
      times: days,
      values: {
        snowDepth: days.map(() => Array.from({ length: cells }, (_, k) => 50 + (k % nx))),
        windSpeedMax: days.map(() => new Array(cells).fill(10)),
        windDirectionDominant: days.map(() => Array.from({ length: cells }, (_, k) => (k % 2 ? 350 : 10))),
      },
    };
  };
  const parent = { level: 4, x: 0, y: 1 };
  const tiles = new Map(kids(parent).map((id) => [tileKey(id), make(id)]));
  const up = aggregateTile(parent, (id) => tiles.get(tileKey(id)));
  const dir = up.values.windDirectionDominant![0][5 * 16 + 5];
  assert.ok(dir < 10 || dir > 350, `${dir}`); // 350° and 10° average to north, not south
  assert.ok(up.values.snowDepth![1][5] > 50);
  const { grid } = decodeTile(encodeTile(parent, up));
  const d = dailyFromTiles(grid, '2026-12-09');
  assert.deepEqual(d.days, days);
  assert.equal(d.product.id, 'senorge');
  assert.ok(Math.abs(d.values.snowDepth![1][5] - up.values.snowDepth![1][5]) <= 0.05 + 1e-9);
});

test('an empty tile first (sea) does not empty the stitched grid', () => {
  const sea = { ...tile({ level: 3, x: 1, y: 2 }, {}), times: [], values: {} };
  const land = tile({ level: 3, x: 2, y: 2 }, { temperature: () => 3 });
  const g = mergeGrids([
    { id: { level: 3, x: 1, y: 2 }, grid: sea },
    { id: { level: 3, x: 2, y: 2 }, grid: land },
  ])!;
  assert.equal(g.times.length, land.times.length);
  assert.equal(g.values.temperature![0][2 * TILE_CELLS - 1], 3);
  assert.ok(Number.isNaN(g.values.temperature![0][0]));
});

test('levels 0 (1 km) to 5 (36 km), and each model goes as fine as its own grid', () => {
  assert.ok(Math.abs(cellKm(BASE_LEVEL) - 8.9) < 0.1);
  assert.ok(Math.abs(cellKm(0) - 1.11) < 0.01);
  assert.ok(Math.abs(cellKm(MAX_LEVEL) - 35.6) < 0.1);
  assert.equal(finestLevel(1), 0, 'MET Nordic, ICON-CH');
  assert.equal(finestLevel(2), 1, 'ICON-CH2 alone');
  assert.equal(finestLevel(7), 3, 'ICON');
  assert.equal(finestLevel(25), 3, 'ECMWF, GFS');
  assert.equal(finestLevel(undefined), 3);
  // A level 0 tile lies inside one level 3 tile, and its parents lead back up.
  const t = tileOf(46.8, 9.84, 0),
    up = parentOf(parentOf(parentOf(t)));
  assert.deepEqual(up, tileOf(46.8, 9.84, 3));
  assert.equal(childrenOf(up)[0].level, 2);
  // levelFor starts at the model's finest.
  const valley = { south: 46.75, west: 9.75, north: 46.85, east: 9.95 };
  assert.equal(levelFor(valley, 16, 0), 0);
  assert.equal(levelFor(valley, 16), 3, 'coarse models stop at 3');
});

test('what a run holds: variables with values, and the hours they span', () => {
  const hour = (h: number) => new Date(Date.UTC(2027, 0, 1, h)).toISOString();
  // Hourly to 2, then every third hour; nothing after 5. The cloud base is named, but the model has none.
  const a = tile({ level: 5, x: 1, y: 1 }, { temperature: (_a, _o, t) => (t > 3 ? NaN : t), cloudBase: () => NaN }, 5);
  a.times = [0, 1, 2, 5, 8].map(hour);
  const sea = { ...tile({ level: 5, x: 2, y: 1 }, {}), times: [], values: {} };
  assert.deepEqual(runContents([sea, a]), {
    vars: ['temperature'],
    hours: { from: hour(0), to: hour(5), coarseFrom: hour(2) },
  });
  // All hourly: no coarser part.
  const b = tile({ level: 5, x: 1, y: 1 }, { windSpeed: () => 4 }, 2);
  b.times = [0, 1].map(hour);
  assert.equal(runContents([b])!.hours.coarseFrom, undefined);
  assert.equal(runContents([sea]), undefined, 'no values anywhere');
});
