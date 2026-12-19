// The first-visit guess from the time zone: a known zone gives its country, any other the clock's longitude.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessStartPlace } from '../src/startPlace';

test('a known zone starts in its country', () => {
  const ch = guessStartPlace('Europe/Zurich', 60);
  assert.ok(ch.lon > 6 && ch.lon < 10.5 && ch.lat > 45.8 && ch.lat < 47.8);
  assert.ok(guessStartPlace('Europe/Vienna', 60).lon > 9.5);
});

test('an unknown zone starts at the longitude its clock implies, far out', () => {
  const ny = guessStartPlace('America/New_York', -300);
  assert.equal(ny.lon, -75);
  assert.ok(ny.zoom <= 3);
  assert.equal(guessStartPlace(undefined, 0).lon, 0);
  assert.equal(guessStartPlace('Pacific/Kiritimati', 14 * 60).lon, 170);
});
