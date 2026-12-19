// The freezing level and cloud layer from a column, with the example of the explainer drawing: one 25 km column
// (1000 hPa at 100 m +2 °C, 925 hPa at 750 m −1 °C, 850 hPa at 1450 m −5 °C) over a valley, a slope and a plateau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bilinear, cloudLayer, freezingLevel, type Level } from '../src/atmosphere';

const column: Level[] = [
  [100, 2],
  [750, -1],
  [1450, -5],
];

test('each place puts its own ground point under the shared column', () => {
  assert.equal(freezingLevel(200, 4, column), 640); // valley: between 202 m (+4) and 750 m (−1)
  assert.equal(freezingLevel(650, 0.5, column), 685); // slope: between 652 m (+0.5) and 750 m (−1)
});

test('a frozen ground: the level under it from the column, like its neighbours (not 0 m)', () => {
  assert.equal(freezingLevel(1100, -3, column), 533); // plateau: the column crosses between 100 m and 750 m
  assert.equal(
    freezingLevel(1100, -3, [
      [1450, -5],
      [3000, -20],
    ]),
    0,
  ); // no level under the ground: sea level
});

test('a warm column all the way up: from the top level at the free-air rate', () => {
  assert.equal(
    freezingLevel(0, 20, [
      [1500, 10],
      [3000, 2],
    ]),
    Math.round(3000 + 2 / 0.0065),
  );
});

test('cloud layer: where the cover crosses 50 %', () => {
  assert.deepEqual(
    cloudLayer([
      [100, 20],
      [750, 80],
      [1450, 80],
      [3000, 20],
    ]),
    [425, 2225],
  );
  assert.equal(
    cloudLayer([
      [100, 10],
      [750, 20],
    ]),
    undefined,
  );
});

test('bilinear: a blend inside the cell; the nearest point where some are missing', () => {
  assert.equal(bilinear(0, 10, 20, 30, 0.5, 0.5), 15);
  assert.equal(bilinear(0, NaN, 20, 30, 0.1, 0.2), 0);
});
