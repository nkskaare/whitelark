// Fields at a time: precipitation per hour (rain and snow), and amounts over past or coming hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayStart, fieldAt, forecastDay, hasLayer, timeRange } from '../src/conditions';
import type { DailyGrid, WeatherGrid } from '../src/domain';
import type { ConditionsManifest } from '../src/tiles';

const H = 3600e3,
  T0 = Date.parse('2026-12-09T12:00:00Z');
// Hourly for 3 steps, then one 3-hour step. One cell.
const times = [0, 1, 2, 5].map((h) => new Date(T0 + h * H).toISOString());
const grid: WeatherGrid = {
  model: { id: 'm', name: 'M', provider: 'p', resolutionKm: 2.5 },
  source: 's',
  fetchedAt: '',
  nx: 1,
  ny: 1,
  bbox: { south: 61, west: 8, north: 61, east: 8 },
  times,
  values: {
    snowfall: [[1], [2], [0], [3]],
    rain: [[0], [0.5], [1], [6]],
    precipitation: [[1], [3], [1], [9]],
    freezingLevel: [[800], [900], [1000], [1200]],
  },
};

test('precipitation per hour: snow and rain side by side, a 3-hour step divided by 3', () => {
  const a = fieldAt([], 'precip', grid, T0 + H, 1)!;
  assert.deepEqual([a.values[0], a.second![0]], [2, 0.5]);
  const b = fieldAt([], 'precip', grid, T0 + 5 * H, 1)!;
  assert.deepEqual([b.values[0], b.second![0]], [1, 2]);
  assert.equal(fieldAt([], 'precip', grid, T0 - 5 * H, 1), undefined); // before the forecast
});

test('amounts: past hours end at t, coming hours start after it', () => {
  assert.equal(fieldAt([], 'snow', grid, T0 + 2 * H, 2)!.values[0], 2); // hours ending 13:00 and 14:00
  assert.equal(fieldAt([], 'snow', grid, T0, -2)!.values[0], 2); // 13:00 and 14:00 again, from 12:00
  assert.equal(fieldAt([], 'rain', grid, T0, -5)!.values[0], 7.5);
});

test('precipitation on the terrain: all of it per hour, with the freezing level at that hour', () => {
  const a = fieldAt([], 'precipTerrain', grid, T0 + 5 * H, 1)!;
  assert.deepEqual([a.values[0], a.inputs!.freezingLevel![0]], [3, 1200]);
});

test('phase estimator: snow above the freezing level minus the margin, rain below, unknown without one', async () => {
  const { freezingLevelMargin } = await import('../src/phase');
  const e = freezingLevelMargin(300);
  const at = (elevation: number, freezingLevel: number) =>
    e.snowFraction({ elevation, lat: 61, lon: 8, time: T0, weather: { freezingLevel } });
  assert.equal(at(1000, 1200), 1);
  assert.equal(at(800, 1200), 0);
  assert.ok(Number.isNaN(at(800, NaN)));
});

test('water of snow: 0.7 cm per mm', async () => {
  const { waterOf } = await import('../src/conditions');
  assert.equal(waterOf('snowfall', 7), 10);
  assert.equal(waterOf('rain', 7), 7);
});

test('instant: the forecast at its hour, the day’s value in history, nothing outside both', () => {
  const g: WeatherGrid = { ...grid, values: { temperature: [[-1], [-2], [-3], [-4]] } };
  const daily = {
    product: { id: 'd', name: 'D', provider: 'p', resolutionKm: 2.5 },
    source: 's',
    fetchedAt: '',
    nx: 1,
    ny: 1,
    bbox: grid.bbox,
    days: ['2026-12-08'],
    values: { temperatureMax: [[5]] },
  };
  const b = [daily] as DailyGrid[];
  const f = fieldAt(b, 'temperature', g, T0 + H, 1)!;
  assert.deepEqual([f.values[0], f.source.kind], [-2, 'forecast']);
  const h = fieldAt(b, 'temperature', g, Date.parse('2026-12-08T12:00'), 1)!;
  assert.deepEqual([h.values[0], h.source.kind], [5, 'history']);
  assert.equal(fieldAt(b, 'temperature', g, T0 + 30 * H, 1), undefined);
});

test('state: the snow model’s latest value dated 06:00 at or before t', () => {
  const daily = {
    product: { id: 'senorge', name: 'seNorge', provider: 'NVE', resolutionKm: 1 },
    source: 's',
    fetchedAt: '',
    nx: 1,
    ny: 1,
    bbox: grid.bbox,
    days: ['2026-12-08', '2026-12-09'],
    values: { snowDepth: [[40], [45]] },
  };
  const b = [daily] as DailyGrid[];
  assert.equal(fieldAt(b, 'snowDepth', undefined, Date.parse('2026-12-09T05:00'), 1)!.values[0], 40);
  assert.equal(fieldAt(b, 'snowDepth', undefined, Date.parse('2026-12-09T07:00'), 1)!.source.kind, 'snow-model');
  assert.equal(fieldAt(b, 'snowDepth', undefined, Date.parse('2026-12-09T07:00'), 1)!.values[0], 45);
});

test('the sleet band: rain below, snow above, half and half at the snow line, smooth between', async () => {
  const { freezingLevelBand, phaseEstimator } = await import('../src/phase');
  const e = freezingLevelBand(300, 300);
  assert.equal(phaseEstimator().id, e.id); // the default
  const at = (elevation: number) =>
    e.snowFraction({ elevation, lat: 61, lon: 8, time: 0, weather: { freezingLevel: 1000 } });
  assert.equal(at(500), 0); // below the band (550–850)
  assert.equal(at(550), 0);
  assert.equal(at(700), 0.5); // the snow line
  assert.equal(at(850), 1);
  assert.equal(at(1200), 1);
  assert.ok(at(600) > 0 && at(600) < at(650) && at(650) < 0.5);
  assert.ok(Math.abs(at(600) + at(800) - 1) < 1e-12); // symmetric
  assert.ok(
    Number.isNaN(e.snowFraction({ elevation: 700, lat: 61, lon: 8, time: 0, weather: { freezingLevel: NaN } })),
  );
});

test('wind aloft from tile values: speed, direction, heights per cell; read at altitudes with them', async () => {
  const { aloftFromValues, windAloftAt } = await import('../src/aloft');
  const { ALOFT_LEVELS, aloftVar } = await import('../src/domain');
  const values: Record<string, number[][]> = {};
  for (const l of ALOFT_LEVELS) {
    // Wind from the west at 10 m/s (blowing east), heights differ between the two cells.
    values[aloftVar('U', l)] = [[10, 10]];
    values[aloftVar('V', l)] = [[0, 0]];
    values[aloftVar('Z', l)] = [
      [
        l === 850 ? 1400 : l === 925 ? 700 : 3000 + (850 - l) * 10,
        l === 850 ? 1600 : l === 925 ? 900 : 3200 + (850 - l) * 10,
      ],
    ];
  }
  const a = aloftFromValues({ times: ['2026-12-09T12:00:00Z'], values })!;
  assert.deepEqual(a.levels, [...ALOFT_LEVELS]);
  assert.equal(Math.round(a.speed[0][0][0]), 10);
  assert.equal(Math.round(a.fromDeg[0][0][0]), 270);
  assert.equal(a.height[1][0], 1500); // mean of 1400 and 1600
  const grid = {
    source: 'x',
    fetchedAt: '',
    model: { id: 'm', name: 'm' },
    bbox: { south: 61, west: 8, north: 61, east: 8.15 },
    nx: 2,
    ny: 1,
    times: ['2026-12-09T12:00:00Z'],
    values: { windSpeed: [[2, 2]], windDirection: [[270, 270]] },
    aloft: a,
  } as unknown as import('../src/domain').WeatherGrid;
  const at = windAloftAt(grid, Date.parse('2026-12-09T12:00:00Z'), [1500], () => 0, 100);
  assert.equal(at.length, 2);
  assert.ok(at.every((x) => Math.abs(x.speed - 10) < 0.01 && Math.round(x.fromDeg) === 270));
});

test("a forecast's day: the middle of its validity, for 17:00-to-17:00 bulletins and midnight-to-midnight ones", () => {
  assert.equal(
    forecastDay({ validFrom: '2026-12-17T16:00:00+00:00', validTo: '2026-12-18T16:00:00+00:00' }),
    '2026-12-18',
    'EAWS, SLF',
  );
  assert.equal(
    forecastDay({ validFrom: '2026-12-18T07:00:00Z', validTo: '2026-12-18T16:00:00Z' }),
    '2026-12-18',
    "SLF's 08:00 update",
  );
  assert.equal(
    forecastDay({ validFrom: '2026-12-18T00:00:00', validTo: '2026-12-18T23:59:59' }),
    '2026-12-18',
    'Varsom',
  );
});

const manifest = (over: Partial<ConditionsManifest> = {}): ConditionsManifest => ({
  generatedAt: times[0],
  models: {
    m: {
      run: times[0],
      runs: [times[0]],
      availableAt: times[0],
      everySec: 3600,
      vars: ['temperature', 'snowfall'],
      hours: { from: times[0], to: times[3], coarseFrom: times[2] },
    },
  },
  ...over,
});
const daily = (from: string, to: string) => ({ day: to, days: [to], from, to, name: 'D', builtAt: times[0] });

test('the time track from the manifest: history to the end of the forecast, whatever is drawn', () => {
  const r = timeRange(manifest({ daily: { a: daily('2026-11-25', '2026-12-10') } }), 'm');
  assert.equal(r.start, dayStart('2026-11-25'));
  assert.equal(r.forecastStart, T0);
  assert.equal(r.coarseFrom, T0 + 2 * H);
  assert.equal(r.end, dayStart('2026-12-10') + 23 * H, 'the daily product reaches further than this short forecast');
  // No daily product there: from the forecast's first hour to its last.
  const f = timeRange(manifest(), 'm');
  assert.deepEqual([f.start, f.end], [T0, T0 + 5 * H]);
});

test('the time track with nothing loaded, or no model: two weeks back, a week ahead', () => {
  for (const m of [undefined, manifest({ models: {} })]) {
    const r = timeRange(m, 'm');
    assert.deepEqual([r.now - r.start, r.end - r.now], [14 * 24 * H, 7 * 24 * H]);
    assert.equal(r.forecastStart, r.now);
  }
});

test('which layers a run has: every hourly value it draws, and daily layers always', () => {
  const run = manifest().models.m;
  assert.equal(hasLayer(run, 'temperature'), true);
  assert.equal(hasLayer(run, 'snow'), true);
  assert.equal(hasLayer(run, 'precip'), false, 'snow but no rain');
  assert.equal(hasLayer(run, 'cloudBase'), false);
  assert.equal(hasLayer(run, 'snowDepth'), true, 'from the snow model');
});

test('a manifest from before runs said what they hold: that weather is left out', async () => {
  const { readableManifest } = await import('../src/tiles');
  const old = manifest({ daily: { a: daily('2026-11-25', '2026-12-10') } }) as unknown as {
    models: Record<string, object>;
    daily: Record<string, object>;
  };
  old.models.old = { run: times[0], runs: [times[0]] };
  old.daily.old = { day: '2026-12-09', days: [] };
  const m = readableManifest(old as unknown as ConditionsManifest);
  assert.deepEqual([Object.keys(m.models), Object.keys(m.daily!)], [['m'], ['a']]);
});

test('what a device may drop: only files of runs, days and core files the manifest no longer names', async () => {
  const { dailyPath, namedBy, tilePath } = await import('../src/tiles');
  const m = manifest({ daily: { d: daily('2026-11-25', '2026-12-10') } });
  const before = new Date(T0 - 6 * H).toISOString(),
    gone = new Date(T0 - 12 * H).toISOString();
  m.models.m.runs = [times[0], before];
  m.cores = { slf: { path: 'core/slf/2/core.json.gz', generatedAt: times[0] } };
  const named = namedBy(m),
    t = { level: 3, x: 1, y: 2 };
  assert.equal(named(tilePath('m', times[0], 'wind', t)), true);
  assert.equal(named(tilePath('m', before, 'wind', t)), true, 'a run still listed');
  assert.equal(named(tilePath('m', gone, 'wind', t)), false);
  assert.equal(named(tilePath('other', times[0], 'wind', t)), false, 'a model no longer built');
  assert.equal(named(dailyPath('d', '2026-12-10', t)), true);
  assert.equal(named(dailyPath('d', '2026-12-09', t)), false);
  assert.equal(named('core/slf/2/core.json.gz'), true);
  assert.equal(named('core/slf/1/core.json.gz'), false);
  for (const p of ['manifest.json', 'cells?bbox=1,2,3,4', 'stations']) assert.equal(named(p), true, p);
});
