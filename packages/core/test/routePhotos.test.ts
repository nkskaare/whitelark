import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LatLon } from '../src/domain';
import { passesOf, photosAlong, type RoutePhoto } from '../src/routePhotos';

/** Metres east and north of a place in Jotunheimen. */
const at = (x: number, y = 0): LatLon => ({
  lat: 61.5 + y / 111_195,
  lon: 8.3 + x / (111_195 * Math.cos((61.5 * Math.PI) / 180)),
});
const photo = (id: string, p?: LatLon, more: Partial<RoutePhoto> = {}): RoutePhoto => ({
  id,
  width: 4,
  height: 3,
  ...(p && { at: p }),
  ...more,
});
const near = (a: number | undefined, b: number) =>
  assert.ok(a !== undefined && Math.abs(a - b) < 5, `${a} is not ${b}`);
const ids = (list: { photo: RoutePhoto }[]) => list.map((p) => p.photo.id).join('');
const straight = [at(0), at(5000)],
  upAndDown = [at(0), at(1000), at(5000), at(1000), at(0)];

test('a photo near the line is on it, at the nearest point', () => {
  const [p] = photosAlong(straight, [photo('a', at(1200, 60))]);
  near(p.d, 1200);
  near(passesOf([at(0)], p.at!).length, 0);
  assert.ok(Math.abs(p.at!.lat - at(1200).lat) < 1e-6);
});

test('one off the line keeps its own spot, one without a place comes last', () => {
  const list = photosAlong(straight, [photo('x'), photo('b', at(3000)), photo('a', at(1000, 500))]);
  assert.equal(ids(list), 'abx');
  assert.deepEqual([list[0].d, list[0].at], [undefined, at(1000, 500)]);
  assert.deepEqual([list[2].d, list[2].at], [undefined, undefined]);
});

test('up and down the same way: two passes, and one at the turn', () => {
  assert.deepEqual(
    passesOf(upAndDown, at(2000, 20)).map((p) => Math.round(p.d / 100)),
    [20, 80],
  );
  assert.equal(passesOf(upAndDown, at(4990)).length, 1);
  assert.equal(passesOf(upAndDown, at(1000)).length, 2, 'at a point of the line');
  assert.equal(passesOf([at(0), at(100, 0), at(200, 20)], at(100, 10)).length, 1, 'a bend is one pass');
});

test('the time taken picks the pass, and a hand goes before it', () => {
  const list = photosAlong(upAndDown, [
    photo('d', at(2000), { taken: 40 }),
    photo('a', at(1500), { taken: 10 }),
    photo('t', at(5000), { taken: 30 }),
  ]);
  assert.equal(ids(list), 'atd');
  near(list[0].d, 1500);
  near(list[2].d, 8000);
  near(photosAlong(upAndDown, [photo('a', at(2000))])[0].d, 2000);
  near(photosAlong(upAndDown, [photo('a', at(2000), { pass: 7900, taken: 1 })])[0].d, 8000);
});

test('no line, or one point: photos keep their places', () => {
  assert.deepEqual(photosAlong([], [photo('a', at(1))])[0].at, at(1));
  assert.equal(photosAlong([at(0)], [photo('a', at(1))])[0].d, undefined);
});
