// Fields at a time: precipitation per hour (rain and snow), and amounts over past or coming hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldAt, forecastDay } from '../src/conditions';
import type { AreaBundle, WeatherGrid } from '../src/domain';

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
const bundle = { weather: [grid], daily: [] } as unknown as AreaBundle;

test('precipitation per hour: snow and rain side by side, a 3-hour step divided by 3', () => {
  const a = fieldAt(bundle, 'precip', grid, T0 + H, 1)!;
  assert.deepEqual([a.values[0], a.second![0]], [2, 0.5]);
  const b = fieldAt(bundle, 'precip', grid, T0 + 5 * H, 1)!;
  assert.deepEqual([b.values[0], b.second![0]], [1, 2]);
  assert.equal(fieldAt(bundle, 'precip', grid, T0 - 5 * H, 1), undefined); // before the forecast
});

test('amounts: past hours end at t, coming hours start after it', () => {
  assert.equal(fieldAt(bundle, 'snow', grid, T0 + 2 * H, 2)!.values[0], 2); // hours ending 13:00 and 14:00
  assert.equal(fieldAt(bundle, 'snow', grid, T0, -2)!.values[0], 2); // 13:00 and 14:00 again, from 12:00
  assert.equal(fieldAt(bundle, 'rain', grid, T0, -5)!.values[0], 7.5);
});

test('precipitation on the terrain: all of it per hour, with the freezing level at that hour', () => {
  const a = fieldAt(bundle, 'precipTerrain', grid, T0 + 5 * H, 1)!;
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
  const b = { weather: [g], daily: [daily] } as unknown as AreaBundle;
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
  const b = { weather: [], daily: [daily] } as unknown as AreaBundle;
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
