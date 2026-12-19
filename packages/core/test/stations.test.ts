import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestValues, nearbyStations, sumOver, type Station, type StationSeries } from '../src/stations';

const H = 3600e3,
  T = Date.parse('2026-12-09T12:00:00Z');
const iso = (t: number) => new Date(t).toISOString();

test('latest values: the newest per element, not older than the limit', () => {
  const l = latestValues(
    {
      A: [
        { time: iso(T - 8 * H), values: { snowDepth: 90 } },
        { time: iso(T - 2 * H), values: { temperature: -4, windSpeed: 6 } },
        { time: iso(T - H), values: { temperature: -5 } },
      ],
    },
    T,
  );
  assert.deepEqual(l, { A: { temperature: { v: -5, time: iso(T - H) }, windSpeed: { v: 6, time: iso(T - 2 * H) } } });
});

test('sum over a window: NaN when over a quarter is missing', () => {
  const s = {
    from: iso(T - 5 * H),
    hours: 6,
    values: { precipitation: [1, 1, null, 2, 0.5, 0.5] },
  } as unknown as StationSeries;
  assert.equal(sumOver(s, 'precipitation', T, 4), 3);
  assert.equal(sumOver(s, 'precipitation', T - 2 * H, 4), 4); // 3 of 4 hours: enough
  assert.ok(Number.isNaN(sumOver(s, 'precipitation', T - 3 * H, 4))); // 2 of 4 hours (one before the series)
});

test('stations nearby: within the radius, nearest first', () => {
  const st = (id: string, lat: number, lon: number): Station => ({
    id,
    name: id,
    position: { lat, lon },
    elevation: 1000,
    owners: [],
    elements: [],
    source: '',
  });
  const n = nearbyStations([st('far', 61.5, 9), st('near', 61.51, 8.31), st('mid', 61.55, 8.3)], {
    lat: 61.5,
    lon: 8.3,
  });
  assert.deepEqual(
    n.map((x) => x.station.id),
    ['near', 'mid'],
  );
});

test('merging networks: a later network’s copy of a station is left out', async () => {
  const { mergeStations } = await import('../src/stations');
  const st = (id: string, lat: number, lon: number): Station => ({
    id,
    name: id,
    position: { lat, lon },
    elevation: 1000,
    owners: [],
    elements: [],
    source: '',
  });
  const m = mergeStations([[st('SN1', 61.5, 8.3)], [st('SVV:1', 61.5005, 8.3005), st('SVV:2', 61.6, 8.3)]]);
  assert.deepEqual(
    m.map((s) => s.id),
    ['SN1', 'SVV:2'],
  );
});
