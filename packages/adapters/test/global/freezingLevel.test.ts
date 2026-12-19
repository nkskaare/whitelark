// The freezing level from a temperature profile: the highest crossing above the ground, and 0 m when the whole
// column is frozen (never a height that follows the grid point's own ground).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freezingLevelFromProfile } from '../../src/global/openmeteo';

const point = (elevation: number, t2: number, levels: [number, number, number][]) => ({
  elevation,
  hourly: {
    time: ['2026-12-09T15:00'],
    temperature_2m: [t2],
    ...Object.fromEntries(
      levels.flatMap(([l, z, t]) => [
        [`geopotential_height_${l}hPa`, [z]],
        [`temperature_${l}hPa`, [t]],
      ]),
    ),
  },
});

test('a crossing above the ground: interpolated between the levels', () => {
  const r = point(0, 2, [
    [1000, 100, 2],
    [925, 700, -1],
  ]);
  assert.equal(freezingLevelFromProfile(r as never, 0), 500);
});

test('a frozen column: 0 m, whether the point is on a peak or in a valley', () => {
  const peak = point(1675, -4.6, [
    [700, 2834, -11.1],
    [600, 4000, -18.8],
  ]);
  const valley = point(1011, -6.8, [
    [850, 1317, -3.1],
    [700, 2834, -10.8],
  ]);
  assert.equal(freezingLevelFromProfile(peak as never, 0), 0);
  assert.equal(freezingLevelFromProfile(valley as never, 0), 0);
});
