import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceToLine, nearbyObservations } from '../src/nearby';
import type { Observation } from '../src/domain';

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
