import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Activity, LibraryRoute } from '@whitelark/core';
import { SharedRank, strengthOf } from '../src/map/sharedRank';

const routes = (...ids: string[]) =>
  ids.map((id) => ({ id, meta: { activities: [id[0] === 'h' ? 'hike' : 'ski-tour'] as Activity[] } }) as LibraryRoute);

test('a route has its best place of the squares it is in, whichever came first', () => {
  const west = routes('s1', 's2', 's3'),
    east = routes('s3', 's1');
  for (const order of [
    [west, east],
    [east, west],
  ]) {
    const rank = new SharedRank();
    for (const of of order) rank.set(of === west ? 'w' : 'e', of);
    assert.deepEqual(
      ['s1', 's2', 's3'].map((id) => rank.of(id)),
      [0, 1, 0],
    );
  }
});

test('each activity is ranked by itself, and a square asked again counts as it is now', () => {
  const rank = new SharedRank();
  rank.set('a', routes('h1', 'h2', 's1', 'h3', 's2'));
  assert.deepEqual(
    ['h1', 'h2', 'h3', 's1', 's2'].map((id) => rank.of(id)),
    [0, 1, 2, 0, 1],
  );
  rank.set('a', routes('s2', 's1'));
  assert.deepEqual([rank.of('s2'), rank.of('s1'), rank.of('h1')], [0, 1, Infinity]);
  rank.drop('a');
  assert.equal(rank.of('s2'), Infinity);
});

test('more hearts, a stronger line, up to a point', () => {
  assert.equal(strengthOf(0), 0);
  assert.ok(strengthOf(1) > 0.1 && strengthOf(10) > strengthOf(1) && strengthOf(49) < 1);
  assert.equal(strengthOf(500), 1);
});
