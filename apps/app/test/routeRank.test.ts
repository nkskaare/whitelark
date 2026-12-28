import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Activity, LibraryRoute } from '@whitelark/core';
import { RouteRank } from '../src/map/routeRank';

const route = (id: string, source = 'user') =>
  ({
    id,
    credit: { source },
    meta: { activities: [id[0] === 'h' ? 'hike' : 'ski-tour'] as Activity[] },
  }) as LibraryRoute;
const routes = (...ids: string[]) => ids.map((id) => route(id));

test('a route has its best place of the squares it is in, whichever came first', () => {
  const west = routes('s1', 's2', 's3'),
    east = routes('s3', 's1');
  for (const order of [
    [west, east],
    [east, west],
  ]) {
    const rank = new RouteRank();
    for (const of of order) rank.set(of === west ? 'w' : 'e', of);
    assert.deepEqual(
      ['s1', 's2', 's3'].map((id) => rank.of(route(id))),
      [0, 1, 0],
    );
  }
});

test('each activity is ranked by itself, and a square asked again counts as it is now', () => {
  const rank = new RouteRank();
  rank.set('a', routes('h1', 'h2', 's1', 'h3', 's2'));
  assert.deepEqual(
    ['h1', 'h2', 'h3', 's1', 's2'].map((id) => rank.of(route(id))),
    [0, 1, 2, 0, 1],
  );
  rank.set('a', routes('s2', 's1'));
  assert.deepEqual([rank.of(route('s2')), rank.of(route('s1')), rank.of(route('h1'))], [0, 1, Infinity]);
  rank.drop('a');
  assert.equal(rank.of(route('s2')), Infinity);
});

test('official routes come first and take nobody’s place; a set tells whose place changed', () => {
  const rank = new RouteRank();
  assert.deepEqual(rank.set('a', [route('s9', 'agency'), ...routes('s1', 's2')]), ['s1', 's2']);
  assert.deepEqual([rank.of(route('s9', 'agency')), rank.of(route('s1')), rank.of(route('s2'))], [0, 0, 1]);
  assert.deepEqual(rank.set('b', routes('s2')), ['s2']);
  assert.deepEqual(rank.set('b', routes('s2')), []);
});
