import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mercatorBox,
  mercatorRange,
  TERRAINS,
  terrainParts,
  terrainSourcesIn,
  TRIAL_TERRAINS,
  WEIGHT_GRID,
} from '../src/index';

/** The tile a place is in. */
const at = (lat: number, lon: number, z: number) => {
  const r = mercatorRange({ south: lat, north: lat + 1e-6, west: lon, east: lon + 1e-6 }, z);
  return [z, r.x0, r.y0] as const;
};
const ids = (lat: number, lon: number, z = 13) => terrainParts(...at(lat, lon, z)).map((p) => p.source.id);

test('the last terrain source covers the whole world', () => {
  assert.equal(TERRAINS.at(-1)!.area, undefined);
  assert.equal(new Set(TERRAINS.map((t) => t.id)).size, TERRAINS.length);
});

test('Mapterhorn in Italy, Switzerland, Austria, France, Sweden and Norway, across the borders between them too', () => {
  const places: [number, number][] = [
    [46.38, 12.05], // Civetta
    [42.47, 13.57], // Gran Sasso
    [46.0, 7.66], // Zermatt
    [45.83, 6.865], // Mont Blanc, on the border of France and Italy
    [45.976, 7.658], // Matterhorn, on the border of Switzerland and Italy
    [47.27, 11.39], // Innsbruck
    [47.0, 11.5], // the Brenner, on the border of Austria and Italy
    [42.2, 9.05], // Corsica
    [67.9, 18.52], // Kebnekaise
    [57.4, 18.6], // Gotland
    [61.64, 8.31], // Galdhøpiggen
    [68.44, 17.43], // Narvik
    [67.52, 12.1], // Røst, off Lofoten
    [78.22, 15.63], // Longyearbyen
    [71.08, -8.15], // Jan Mayen
  ];
  for (const [lat, lon] of places) assert.deepEqual(ids(lat, lon), ['mapterhorn'], `${lat}, ${lon}`);
});

test('elsewhere the worldwide set', () => {
  for (const [lat, lon] of [
    [55.68, 12.4], // Copenhagen
    [66.5, 27.0], // Finland
    [-43.6, 170.14],
  ])
    assert.deepEqual(ids(lat, lon), ['aws']);
});

test('zoomed far out, only the worldwide set', () => {
  assert.deepEqual(ids(46.0, 9.0, 7), ['aws']);
  assert.ok(ids(46.0, 9.0, 8).includes('mapterhorn'));
});

test('the two fade into each other outside the border, and neighbouring tiles agree', () => {
  // West to east along Austria's border with Czechia, tile by tile northwards.
  const [z, x, y0] = at(48.62, 14.5, 13);
  const seen = new Set<string>();
  for (let y = y0 + 4; y > y0 - 4; y--) {
    const parts = terrainParts(z, x, y),
      above = terrainParts(z, x, y - 1);
    seen.add(parts.map((p) => p.source.id).join('+'));
    const row = (ps: typeof parts, j: number) =>
      Array.from({ length: WEIGHT_GRID }, (_, i) =>
        ps[0].source.id !== 'mapterhorn' ? 0 : ps[0].weights ? ps[0].weights[j * WEIGHT_GRID + i] : 1,
      );
    row(parts, 0).forEach((w, i) => {
      assert.ok(Math.abs(w - row(above, WEIGHT_GRID - 1)[i]) < 1e-6, `an edge between ${y} and ${y - 1}`);
    });
  }
  assert.deepEqual([...seen], ['mapterhorn', 'mapterhorn+aws', 'aws']);
});

test('terrainSourcesIn: whose credit is due in a box', () => {
  const box = (lat: number, lon: number) => mercatorBox(...at(lat, lon, 11));
  const of = (lat: number, lon: number) => terrainSourcesIn(box(lat, lon), 12).map((s) => s.id);
  assert.deepEqual(of(46.4, 11.9), ['mapterhorn']);
  assert.deepEqual(of(48.62, 14.5), ['mapterhorn', 'aws']);
  assert.deepEqual(of(66.5, 27.0), ['aws']);
});

test("the terrain to try: each agency's own in its country only", () => {
  const of = (name: string, lat: number, lon: number) =>
    terrainParts(...at(lat, lon, 13), TRIAL_TERRAINS[name]).map((p) => p.source.id);
  assert.deepEqual(of('direct', 61.64, 8.31), ['kartverket-lidar']);
  assert.deepEqual(of('direct', 45.9556, 6.5558), ['ign-lidar']);
  assert.deepEqual(of('direct', 46.0, 7.66), ['mapterhorn']);
  assert.deepEqual(of('direct', -43.6, 170.14), ['aws']);
});
