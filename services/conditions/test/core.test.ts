import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILD_AREAS, type AvalancheForecast, type ForecastRegion } from '@whitelark/core';
import { EawsAdapter } from '@whitelark/adapters';
import { coreJobs, coresFresh, splitParts } from '../src/products/core';

const built = BUILD_AREAS.flatMap((a) => a.countries);

test('core files: each avalanche service and observation source over the countries where it is first', () => {
  assert.deepEqual(
    coreJobs(built).map((j) => [j.source, j.countries.map((c) => c.id)]),
    [
      ['varsom', ['no']],
      ['slf', ['ch']],
      ['eaws-at', ['at']],
      ['regobs', ['no', 'se']],
    ],
  );
});

const region = (id: string, lon: number, lat: number): ForecastRegion => ({
  id,
  name: id,
  polygon: [
    [lon, lat],
    [lon + 1, lat],
    [lon + 1, lat + 0.5],
    [lon, lat],
  ],
});
const forecast = (regionId: string) => ({ regionId }) as AvalancheForecast;

test('an EAWS source splits into its members, each with the box of its regions', () => {
  const eaws = new EawsAdapter(['AT-07', 'IT-32-BZ', 'IT-32-TN']);
  const parts = splitParts(
    {
      regions: [region('AT-07-01', 11, 47), region('IT-32-BZ-01', 11.3, 46.5), region('AT-07-02', 12, 47.2)],
      forecasts: [forecast('AT-07-02'), forecast('IT-32-BZ-01'), forecast('AT-07-01')],
    },
    (id) => eaws.partOf(id),
  );
  assert.deepEqual(
    parts.map((p) => [p.part, p.core.regions.length, p.core.forecasts.length]),
    [
      ['AT-07', 2, 2],
      ['IT-32-BZ', 1, 1],
    ],
    'no regions, no part (Trentino)',
  );
  assert.deepEqual(parts[0].box, { south: 47, west: 11, north: 47.7, east: 13 });
});

test('a source waits for the next hour only when every part of it is fresh', () => {
  const now = new Date().toISOString(),
    old = new Date(Date.now() - 2 * 3600e3).toISOString();
  const e = (generatedAt: string, source?: string) => ({ path: 'x', generatedAt, source });
  assert.equal(coresFresh({ 'AT-07': e(now, 'eaws-at'), 'IT-32-BZ': e(now, 'eaws-at') }, 'eaws-at'), true);
  assert.equal(coresFresh({ 'AT-07': e(now, 'eaws-at'), 'IT-32-BZ': e(old, 'eaws-at') }, 'eaws-at'), false);
  assert.equal(coresFresh({ no: e(now) }, 'varsom'), false, "a country's file from before parts");
  assert.equal(coresFresh(undefined, 'varsom'), false);
});
