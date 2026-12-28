import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceToLine, nearbyObservations, nearbyRoutes } from '../src/nearby';
import type { Observation } from '../src/domain';
import type { LibraryRoute } from '../src/routeLibrary';
import { MUNTER_SKI, type Route } from '../src/route';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const o = (id: string, lat: number, lon: number, hoursAgo: number): Observation => ({
  source: 't',
  fetchedAt: '',
  id,
  time: new Date(NOW - hoursAgo * 3.6e6).toISOString(),
  position: { lat, lon },
  kinds: ['other'],
  title: id,
  summary: '',
});
const HERE = { lat: 61.5, lon: 8.5 };
const KM_LAT = 1 / 111.32;

test('point: within radius and age, fresh-and-near first', () => {
  const list = [
    o('next door, old', 61.5 + 0.2 * KM_LAT, 8.5, 160), // 0.2 km, 6.7 days
    o('3 km, fresh', 61.5 + 3 * KM_LAT, 8.5, 2),
    o('too far', 61.5 + 12 * KM_LAT, 8.5, 1),
    o('too old', 61.5, 8.5, 200),
    o('1 km, a day', 61.5 + 1 * KM_LAT, 8.5, 24),
  ];
  const r = nearbyObservations(list, HERE, NOW);
  assert.deepEqual(
    r.map((n) => n.obs.id),
    ['1 km, a day', '3 km, fresh', 'next door, old'],
  );
  assert.ok(Math.abs(r[0].distanceM - 1000) < 5);
  assert.ok(Math.abs(r[0].ageH - 24) < 1e-6);
  assert.equal(r[0].alongM, undefined);
});

test('route: distance to the nearest leg, and how far along', () => {
  const route = [
    { lat: 61.5, lon: 8.5 },
    { lat: 61.5 + 10 * KM_LAT, lon: 8.5 },
  ]; // 10 km north
  const east1km = 1 / (111.32 * Math.cos((61.5 * Math.PI) / 180));
  const d = distanceToLine({ lat: 61.5 + 4 * KM_LAT, lon: 8.5 + east1km }, route);
  assert.ok(Math.abs(d.distanceM - 1000) < 10);
  assert.ok(Math.abs(d.alongM - 4000) < 10);
  const r = nearbyObservations(
    [o('beside km 4', 61.5 + 4 * KM_LAT, 8.5 + east1km, 3), o('6 km off', 61.5 + 4 * KM_LAT, 8.5 + 6 * east1km, 3)],
    route,
    NOW,
  );
  assert.deepEqual(
    r.map((n) => n.obs.id),
    ['beside km 4'],
  );
  assert.ok(Math.abs(r[0].alongM! - 4000) < 10);
});

test('routes: the nearest first, a saved copy once, a route in parts by its nearest part', () => {
  const line = (km: number) => [
    { lat: 61.5 + km * KM_LAT, lon: 8.4 },
    { lat: 61.5 + km * KM_LAT, lon: 8.6 },
  ];
  const credit = (sourceId: string) => ({ source: 's', sourceId, author: undefined }) as LibraryRoute['credit'];
  const ready = (id: string, km: number, partial?: true): LibraryRoute => ({
    id: `s:${id}`,
    lines: [line(km)],
    partial,
    meta: { activities: ['hike'] },
    credit: credit(id),
  });
  const own = (id: string, points: Route['points'], from?: Route['from']): Route => ({
    id,
    name: id,
    points,
    pace: MUNTER_SKI,
    from,
  });
  const r = nearbyRoutes(
    [own('mine', line(2)), own('copy', line(1), credit('copied')), own('empty', []), own('one point', [HERE])],
    [ready('copied', 1), ready('parts', 4, true), ready('parts', 3, true), ready('parts', 4.5, true), ready('far', 6)],
    HERE,
  );
  assert.deepEqual(
    r.map((n) => [n.mine?.id ?? n.found?.id, Math.round(n.distanceM / 100) / 10]),
    [
      ['one point', 0],
      ['copy', 1],
      ['mine', 2],
      ['s:parts', 3],
    ],
  );
  // Many ready-made ones nearer don't push out the user's own.
  const few = nearbyRoutes([own('mine', line(2))], [ready('a', 1), ready('b', 1.5)], HERE, { limit: 1 });
  assert.deepEqual(
    few.map((n) => n.mine?.id ?? n.found?.id),
    ['s:a', 'mine'],
  );
});
