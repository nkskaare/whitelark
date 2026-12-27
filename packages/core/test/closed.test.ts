// Closed areas on a route: by place, season and activity, and off the ways that are open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedOnRoute, joinClosed, seasonMonths, wholeYear, type ClosedArea } from '../src/closed';

const box = (w: number, s: number, e: number, n: number): [number, number][] => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];
/** About 1 km across, breeding birds. */
const reserve: ClosedArea = {
  id: 'x:1',
  name: 'Myra',
  binding: true,
  seasons: [{ from: [5, 1], to: [8, 1] }],
  shape: [[box(9.3, 62.1, 9.32, 62.11)]],
};
const at = (lat: number, ...lons: number[]) => lons.map((lon) => ({ lat, lon }));
const through = at(62.105, 9.29, 9.33);
const names = (areas: ClosedArea[], line = through, about = {}, ways = [] as (typeof through)[]) =>
  closedOnRoute(line, { areas, ways }, about).map((a) => a.name);

test('a line through it counts, also with no point in it; one past it, or over a corner, does not', () => {
  assert.deepEqual(names([reserve]), ['Myra']);
  assert.deepEqual(names([reserve], at(62.12, 9.29, 9.33)), []);
  assert.deepEqual(names([reserve], at(62.105, 9.29, 9.3002)), [], 'ten metres in');
});

test('in its season only; a route with no months, or an area with no dates, counts', () => {
  assert.deepEqual(names([reserve], through, { months: [2, 3] }), []);
  assert.deepEqual(names([reserve], through, { months: [3, 5] }), ['Myra']);
  assert.deepEqual(names([{ ...reserve, seasons: [], when: 'En cas de neige.' }], through, { months: [7] }), ['Myra']);
});

test('seasons over New Year, inside a month, and the whole year', () => {
  assert.deepEqual(seasonMonths({ from: [12, 20], to: [4, 15] }), [12, 1, 2, 3, 4]);
  assert.deepEqual(seasonMonths({ from: [5, 1], to: [5, 31] }), [5]);
  assert.equal(seasonMonths({ from: [8, 15], to: [8, 14] }).length, 12);
  assert.equal(seasonMonths({ from: [1, 1], to: [12, 31] }).length, 12);
  assert.ok(wholeYear({ from: [1, 1], to: [12, 31] }));
  assert.ok(!wholeYear({ from: [1, 1], to: [12, 3] }));
});

test('closed to skis: not to someone on foot', () => {
  const a = { ...reserve, snowOnly: true };
  assert.deepEqual(names([a], through, { activity: 'hike' }), []);
  assert.deepEqual(names([a], through, { activity: 'ski-tour' }), ['Myra']);
  assert.deepEqual(names([a]), ['Myra'], 'not said yet');
});

test('along an open way is fine, leaving it is not; holes are outside', () => {
  const near = at(62.1052, 9.28, 9.34);
  assert.deepEqual(names([reserve], through, {}, [near]), []);
  assert.deepEqual(names([reserve], through, {}, [at(62.1052, 9.28, 9.31)]), ['Myra']);
  const holed = { ...reserve, shape: [[...reserve.shape[0], box(9.299, 62.104, 9.321, 62.106)]] };
  assert.deepEqual(names([holed]), []);
});

test('in the order the route meets them, and one over two squares once', () => {
  const next = { ...reserve, id: 'x:2', name: 'Fjellet', shape: [[box(9.33, 62.1, 9.35, 62.11)]] };
  const { areas } = joinClosed([
    { areas: [next, reserve], ways: [] },
    { areas: [next], ways: [] },
  ]);
  assert.deepEqual(names(areas, at(62.105, 9.29, 9.36)), ['Myra', 'Fjellet']);
});
