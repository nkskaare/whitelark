// The time track's scale: now in the middle, the past narrower and stepped coarser with age.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOf, dayStart, type TimeRange } from '../src/conditions';
import { timeScale } from '../src/timeScale';

const H = 3600e3,
  D = 24 * H;
const now = Date.parse('2026-12-23T10:20:00Z');
const range = (pastDays: number, aheadH: number): TimeRange => ({
  start: dayStart(dayOf(now - pastDays * D)),
  now,
  forecastStart: now - 2 * H,
  end: Date.parse('2026-12-23T10:00:00Z') + aheadH * H,
  coarseFrom: aheadH > 72 ? Date.parse('2026-12-23T12:00:00Z') + 72 * H : undefined,
});
const close = (a: number, b: number, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} ≠ ${b}`);
/** Every stop from the start to the end. */
const walk = (s: ReturnType<typeof timeScale>) => {
  const out = [s.snap(s.range.start)];
  for (let t = s.next(out[0], 1); t !== out[out.length - 1]; t = s.next(t, 1)) out.push(t);
  return out;
};

test('now is in the middle, whatever the forecast’s length', () => {
  for (const h of [66, 120, 168]) {
    const s = timeScale(range(14, h), true);
    close(s.at(now), 0.5);
    close(s.at(s.range.start), 0);
    close(s.at(s.range.end), 1);
  }
});

test('a time and its place turn into each other, always forwards', () => {
  const s = timeScale(range(14, 168), true);
  let last = -1;
  for (let t = s.range.start; t <= s.range.end; t += H) {
    const x = s.at(t);
    assert.ok(x > last);
    last = x;
    close(s.time(x), t, 1);
  }
});

test('steps of 6, 3 and 1 hours in the past, then the forecast’s own', () => {
  const s = timeScale(range(14, 168), true);
  const stepAt = (t: number) => (s.next(s.snap(t), 1) - s.snap(t)) / H;
  assert.equal(stepAt(now - 10 * D), 6);
  assert.equal(stepAt(now - 5 * D), 3);
  assert.equal(stepAt(now - D), 1);
  assert.equal(stepAt(now + D), 1);
  assert.equal(stepAt(now + 5 * D), 3);
  assert.equal(s.breaks.length, 2);
  assert.deepEqual(
    s.breaks.flatMap((b) => [s.step(b - 1) / H, s.step(b) / H]),
    [6, 3, 3, 1],
  );
  for (const b of s.breaks) assert.equal(new Date(b).getHours(), 0);
});

test('stepping back passes the same stops as stepping forwards, and stays at the ends', () => {
  const s = timeScale(range(14, 168), true);
  const there = walk(s),
    back = [there[there.length - 1]];
  for (let t = s.next(back[0], -1); t !== back[back.length - 1]; t = s.next(t, -1)) back.push(t);
  assert.deepEqual(back.reverse(), there);
  assert.equal(there[there.length - 1], s.range.end);
  for (const t of there) assert.equal(s.snap(t), t);
});

test('between stops: the nearest, and the next one either way', () => {
  const s = timeScale(range(14, 168), true);
  const t = Date.parse('2026-12-22T15:20:00Z');
  assert.equal(s.snap(t), Date.parse('2026-12-22T15:00:00Z'));
  assert.equal(s.next(t, 1), Date.parse('2026-12-22T16:00:00Z'));
  assert.equal(s.next(t, -1), Date.parse('2026-12-22T15:00:00Z'));
});

test('history off, or too little on one side: one even scale in hours', () => {
  const r = range(14, 168);
  const scales = [
    timeScale(r, false),
    timeScale({ ...r, start: now - 6 * H }, true), // no daily history here
    timeScale({ ...r, end: now + 3 * H }, true), // an old forecast, offline
    timeScale({ ...r, end: now - 3 * H }, true), // older still
  ];
  for (const s of scales) {
    assert.deepEqual(s.breaks, []);
    close(s.at((s.range.start + s.range.end) / 2), 0.5);
    const stops = walk(s);
    assert.equal(stops[2] - stops[1], H);
  }
});
