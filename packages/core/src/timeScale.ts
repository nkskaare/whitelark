// The time track's scale: where a time sits along the track, and the times the track stops at. With history on, now is
// in the middle, and the past is drawn narrower and stepped coarser the further back it goes, since the last days
// matter most. That is only a choice of what to show: the data underneath may be finer (docs/ROADMAP.md).
import { dayOf, dayStart, type TimeRange } from './conditions';

const HOUR = 3600e3,
  DAY = 24 * HOUR;

/** History by age (days before now): the step it stops at, and how wide a day is against one of the last two days. */
const HISTORY: { olderThan: number; step: number; width: number }[] = [
  { olderThan: 7, step: 6 * HOUR, width: 2 / 7 },
  { olderThan: 2, step: 3 * HOUR, width: 8 / 15 },
  { olderThan: 0, step: HOUR, width: 1 },
];
/** Now is in the middle only with this much on each side; with less, half the track would hold next to nothing. */
const MIN_PAST = 2 * DAY,
  MIN_FUTURE = DAY;

/** A stretch of the track with one width per hour and one step: times [from, to] at fractions [x0, x1]. */
type Span = { from: number; to: number; x0: number; x1: number; step: number };

export type TimeScale = {
  range: TimeRange;
  /** Where the scale of the past changes (local midnights), to mark on the track. */
  breaks: number[];
  /** The place of a time along the track: 0 at its start, 1 at its end (beyond them outside the range). */
  at: (t: number) => number;
  /** The time at a place along the track. */
  time: (x: number) => number;
  /** The time between stops at a time (ms). */
  step: (t: number) => number;
  /** The stop nearest to a time. */
  snap: (t: number) => number;
  /** The next stop after (1) or before (-1) a time; the last one at the ends. */
  next: (t: number, dir: 1 | -1) => number;
};

/** The spans with now in the middle, or undefined where there is too little on one side of it. */
function centred(r: TimeRange): Span[] | undefined {
  const { start, end, now } = r;
  if (now - start < MIN_PAST || end - now < MIN_FUTURE) return undefined;
  // The scale changes at the local midnight nearest to each age, so it falls on a day line.
  const past = HISTORY.map((h, i) => {
    const edge = (days: number) => (days ? dayStart(dayOf(now - days * DAY + DAY / 2)) : now);
    const from = i === 0 ? start : Math.max(start, edge(HISTORY[i - 1].olderThan));
    return { ...h, from, to: edge(h.olderThan) };
  }).filter((h) => h.to > h.from);
  const total = past.reduce((sum, h) => sum + (h.to - h.from) * h.width, 0);
  let x = 0;
  const spans = past.map(({ from, to, step, width }) => {
    const x0 = x;
    x += (0.5 * (to - from) * width) / total;
    return { from, to, x0, x1: x, step };
  });
  spans[spans.length - 1].x1 = 0.5;
  // The forecast: one width all along, in the steps it has.
  const coarse = Math.min(end, Math.max(now, r.coarseFrom ?? end));
  const mid = 0.5 + (0.5 * (coarse - now)) / (end - now);
  if (coarse > now) spans.push({ from: now, to: coarse, x0: 0.5, x1: mid, step: HOUR });
  if (end > coarse) spans.push({ from: coarse, to: end, x0: mid, x1: 1, step: 3 * HOUR });
  return spans;
}

/** The track's scale for a range. `history` off (or too little of it): one even scale in whole hours. */
export function timeScale(range: TimeRange, history: boolean): TimeScale {
  const { start, end, now } = range;
  const middle = history ? centred(range) : undefined;
  const spans = middle ?? [{ from: start, to: end, x0: 0, x1: 1, step: HOUR }];

  // Steps count from midnight UTC, as the forecast's 3-hourly steps do.
  const stops: number[] = [];
  for (const s of spans)
    for (let t = Math.ceil(s.from / s.step) * s.step; t <= s.to; t += s.step)
      if (!stops.length || t > stops[stops.length - 1]) stops.push(t);
  if (!stops.length) stops.push(start);
  if (stops[stops.length - 1] < end) stops.push(end);
  /** Index of the first stop after t (stops.length if none). */
  const after = (t: number) => {
    let lo = 0,
      hi = stops.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (stops[m] > t) hi = m;
      else lo = m + 1;
    }
    return lo;
  };

  const last = spans[spans.length - 1];
  return {
    range,
    breaks: middle ? middle.filter((s) => s.from > start && s.from < now).map((s) => s.from) : [],
    at: (t) => {
      const s = spans.find((s) => t < s.to) ?? last;
      return s.to === s.from ? s.x0 : s.x0 + ((t - s.from) / (s.to - s.from)) * (s.x1 - s.x0);
    },
    time: (x) => {
      const s = spans.find((s) => x < s.x1) ?? last;
      return s.from + ((x - s.x0) / (s.x1 - s.x0)) * (s.to - s.from);
    },
    step: (t) => (spans.find((s) => t < s.to) ?? last).step,
    snap: (t) => {
      const i = after(t);
      if (i === 0) return stops[0];
      if (i === stops.length) return stops[i - 1];
      return t - stops[i - 1] < stops[i] - t ? stops[i - 1] : stops[i];
    },
    next: (t, dir) => {
      const i = after(t);
      if (dir > 0) return stops[Math.min(stops.length - 1, i)];
      return stops[Math.max(0, stops[i - 1] === t ? i - 2 : i - 1)];
    },
  };
}
