import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TILE_FORMAT, type BBox } from '@whitelark/core';
import { parseMinHours, runDue } from '../src/shared/spacing';

const NORDIC: BBox = { south: 57, west: 4, north: 71, east: 31 };
const ALPS: BBox = { south: 43, west: 5, north: 49, east: 17 };
const at = (hour: number) => new Date(Date.UTC(2026, 11, 21, hour)).toISOString();
const built = (hour: number) => ({ run: at(hour), format: TILE_FORMAT, built: NORDIC, builtAll: [NORDIC] });

test('BUILD_MIN_HOURS: hours per model, and a warning for what it cannot read', () => {
  const warnings: string[] = [];
  const parse = (s?: string) => parseMinHours(s, (m) => warnings.push(m));
  assert.deepEqual(parse(undefined), {});
  assert.deepEqual(parse(''), {});
  assert.deepEqual(parse(' met-nordic:3, icon-ch : 1.5 ,'), { 'met-nordic': 3, 'icon-ch': 1.5 });
  assert.equal(warnings.length, 0);
  assert.deepEqual(parse('met-nordic,3,icon:x,gfs:0,ecmwf:-6,a:1:2,:4,icon-ch:6'), { 'icon-ch': 6 });
  assert.equal(warnings.length, 7);
});

test('without a spacing every new run is built, and no run twice', () => {
  assert.equal(runDue(undefined, at(6), [NORDIC]), true);
  assert.equal(runDue(built(6), at(6), [NORDIC]), false);
  assert.equal(runDue(built(6), at(7), [NORDIC]), true);
});

test('with a spacing a run waits until it is that many hours after the built one', () => {
  assert.equal(runDue(undefined, at(6), [NORDIC], 3), true);
  const due = [6, 7, 8, 9, 10].map((h) => runDue(built(6), at(h), [NORDIC], 3));
  assert.deepEqual(due, [false, false, false, true, true]);
});

test('hourly runs built every 3 hours do not drift, however long a build takes', () => {
  const runs: number[] = [];
  let last: ReturnType<typeof built> | undefined;
  // Checked every 5 minutes; each build takes 80 minutes, and a run comes on the hour.
  for (let min = 0, freeAt = 0; min < 24 * 60; min += 5) {
    const hour = Math.floor(min / 60);
    if (min < freeAt || !runDue(last, at(hour), [NORDIC], 3)) continue;
    runs.push(hour);
    last = built(hour);
    freeAt = min + 80;
  }
  assert.deepEqual(runs, [0, 3, 6, 9, 12, 15, 18, 21]);
});

test('an older file format is built again at once, the same run too', () => {
  assert.equal(runDue({ ...built(6), format: 'old' }, at(6), [NORDIC], 3), true);
  assert.equal(runDue({ ...built(6), format: undefined }, at(7), [NORDIC], 3), true);
});

test('a changed build area is built with the next run, not held back by the spacing', () => {
  assert.equal(runDue(built(6), at(7), [NORDIC, ALPS], 3), true);
  assert.equal(runDue({ ...built(6), builtAll: undefined }, at(7), [NORDIC], 3), false); // an older manifest: `built`
  assert.equal(runDue(built(6), at(6), [NORDIC, ALPS], 3), false); // the same run: not until a new one, as before
});
