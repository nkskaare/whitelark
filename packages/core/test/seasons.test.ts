import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_MONTHS, SEASONS, shareMonth } from '../src/seasons';

test('seasons: months in order, and winter and summer apart', () => {
  for (const months of Object.values(SEASONS))
    assert.deepEqual(
      months,
      ALL_MONTHS.filter((m) => months.includes(m)),
    );
  assert.ok(!shareMonth(SEASONS.winter, SEASONS.summer));
  assert.ok(shareMonth(SEASONS.winter, SEASONS.avalanche));
});
