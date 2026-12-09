// Fields at a time: precipitation per hour (rain and snow), and amounts over past or coming hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldAt } from '../src/conditions';
import type { AreaBundle, WeatherGrid } from '../src/domain';

const H = 3600e3, T0 = Date.parse('2026-12-09T12:00:00Z');
// Hourly for 3 steps, then one 3-hour step. One cell.
const times = [0, 1, 2, 5].map((h) => new Date(T0 + h * H).toISOString());
const grid: WeatherGrid = {
  model: { id: 'm', name: 'M', provider: 'p', resolutionKm: 2.5 }, source: 's', fetchedAt: '', nx: 1, ny: 1,
  bbox: { south: 61, west: 8, north: 61, east: 8 }, times,
  values: { snowfall: [[1], [2], [0], [3]], rain: [[0], [0.5], [1], [6]] },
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
