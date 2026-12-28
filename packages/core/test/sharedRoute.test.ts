import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeWeight } from '../src/routeLibrary';
import { distanceM } from '../src/route';
import { cutEnds, randomCut, readShareDraft, routeSquares } from '../src/sharedRoute';

const at = (km: number, side = 0) => ({ lat: 61 + km / 111.195, lon: 8 + side });
const near = (a: number, b: number) => Math.abs(a - b) < 1;

test('the ends are cut by distance from the end, on the line', () => {
  const line = [at(0), at(1), at(2), at(3)],
    cut = cutEnds(line, 300, 400)!;
  assert.ok(near(distanceM(line[0], cut[0]), 300));
  assert.ok(near(distanceM(line[3], cut.at(-1)!), 400));
  assert.deepEqual(cut.slice(1, -1), [at(1), at(2)]);
  assert.deepEqual(cutEnds(line, 0, 0), line);
});

test('a track that winds about near home is cut until it is really away', () => {
  // A kilometre of walking, never more than 100 m from the door.
  const winding = Array.from({ length: 20 }, (_, i) => at(i % 2 ? 0.1 : 0));
  const cut = cutEnds([...winding, at(1), at(2)], 300, 0)!;
  assert.ok(near(distanceM(at(0), cut[0]), 300));
  assert.equal(cut.length, 3);
});

test('a round trip from the door loses both ends', () => {
  const cut = cutEnds([at(0), at(1), at(1, 0.01), at(0)], 300, 300)!;
  for (const p of cut) assert.ok(distanceM(at(0), p) > 299);
});

test('nothing is left of a line that stays near its start', () => {
  assert.equal(cutEnds([at(0), at(0.1), at(0.2)], 300, 0), undefined);
  assert.equal(cutEnds([at(0), at(0.5)], 300, 300), undefined);
});

test('the cut is never fixed', () => {
  assert.deepEqual([randomCut(() => 0), randomCut(() => 1)], [250, 500]);
});

test('a line is in every square it goes through, also between its points', () => {
  const lon = (x: number) => (x / 2048) * 360 - 180;
  const squares = (...line: [x: number, lat: number][]) => routeSquares(line.map(([x, lat]) => ({ lat, lon: lon(x) })));
  assert.deepEqual(squares([1000.5, 0.01]), [[1000, 1023]]);
  const xs = squares([1000.5, 0.01], [1003.5, 0.01]).map(([x]) => x);
  assert.deepEqual(xs.sort(), [1000, 1001, 1002, 1003]);
  // Across a corner: through the square it only clips.
  assert.equal(squares([1000.9, 0.01], [1001.3, -0.05]).length, 3);
  assert.deepEqual(
    routeSquares([{ lat: 85, lon: 180 }]).map(([x]) => x),
    [2047],
  );
});

test('a line round half the world is no route', () => {
  const draft = {
    origin: 'a',
    name: 'A',
    activity: 'bike',
    points: [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 40 },
    ],
  };
  assert.ok(readShareDraft(draft));
  assert.equal(
    readShareDraft({
      ...draft,
      points: [
        { lat: 0, lon: 0 },
        { lat: 0, lon: 170 },
      ],
    }),
    undefined,
  );
});

test('an official route weighs as much as the most popular shared one; more hearts weigh more, up to a point', () => {
  const weight = (source: string, hearts?: number) =>
    routeWeight({ credit: { source, licence: '', attribution: '' }, hearts });
  assert.equal(weight('swiss-snow-routes'), 1);
  assert.equal(weight('user', 500), 1);
  assert.equal(weight('user'), 0);
  assert.ok(weight('user', 1) > 0.1 && weight('user', 10) > weight('user', 1) && weight('user', 49) < 1);
});
