import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEART_BADGES, nextBadge, shownBadges, standingNews, standingOf, standingTold } from '../src/badges';

const ski = (hearts: number) => ({ activity: 'ski-tour' as const, hearts });
const hike = (hearts: number) => ({ activity: 'hike' as const, hearts });

test('the total is every heart, and the badges follow those that count', () => {
  assert.deepEqual(standingOf([], 0, false), { hearts: 0, counted: 0, badges: [] });
  assert.deepEqual(standingOf([ski(8), ski(4)], 9, false), { hearts: 12, counted: 9, badges: ['first-tracks'] });
  assert.deepEqual(standingOf([ski(12)], 10, true).badges, ['first-tracks', 'pathfinder', 'new-ground']);
  assert.equal(standingOf([ski(1000)], 1000, false).badges.length, HEART_BADGES.length);
});

test('all year round takes a winter route and another one for summer', () => {
  const has = (...routes: Parameters<typeof standingOf>[0]) => standingOf(routes, 0, false).badges.includes('all-year');
  assert.ok(has(ski(10), hike(10)));
  assert.ok(!has(ski(10), hike(9)));
  assert.ok(!has(ski(10), ski(10)));
  const always = { activity: 'run' as const, months: [1, 7], hearts: 10 };
  assert.ok(!has(always), 'one route alone');
  assert.ok(has(always, ski(10)) && has(ski(10), always));
  assert.ok(!has({ activity: 'climb', hearts: 10 }, ski(10)), 'no months known');
});

test('by the tag: the highest for hearts, and the others', () => {
  assert.deepEqual(shownBadges([]), []);
  assert.deepEqual(shownBadges(['first-tracks', 'pathfinder', 'all-year']), ['pathfinder', 'all-year']);
  assert.deepEqual([nextBadge(0)?.id, nextBadge(10)?.id, nextBadge(1000)], ['first-tracks', 'trailblazer', undefined]);
});

test('news is told once, per person, and a badge that comes back is none', () => {
  const now = { hearts: 12, badges: ['first-tracks' as const, 'pathfinder' as const] };
  assert.deepEqual(standingNews(now, 'ada'), now);
  const told = standingTold(now, 'ada');
  assert.deepEqual(standingNews(now, 'ada', told), { hearts: 0, badges: [] });
  assert.deepEqual(standingNews(now, 'eve', told), now, 'another account on this device');
  const fewer = { hearts: 9, badges: ['first-tracks' as const] };
  assert.deepEqual(standingNews(fewer, 'ada', told), { hearts: 0, badges: [] });
  assert.deepEqual(standingNews(now, 'ada', standingTold(fewer, 'ada', told)), { hearts: 3, badges: [] });
});
