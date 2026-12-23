// Chart helpers on d3 (d3-scale, d3-shape, d3-time): scales from values to pixels, SVG paths, nice axis maxima, day
// ticks. Charts stay hand-written SVG drawn by React, so they follow the theme (CSS variables) and the absolute colour
// scales exactly; d3 only does the maths. A chart draws its data once per input and moves only its cursor with the
// time (see PointTimeline).
import { scaleLinear } from 'd3-scale';
import { area, line } from 'd3-shape';
import { timeDay } from 'd3-time';
import { rgbaCss, scaleColor, type Scale } from '@whitelark/core';
import './chart.css';

/** A linear scale from [d0, d1] to [r0, r1] (d3's scaleLinear); a domain of one value maps to r0. */
export const lin = (d0: number, d1: number, r0: number, r1: number): ((v: number) => number) =>
  d1 === d0 ? () => r0 : scaleLinear([d0, d1], [r0, r1]);

/** A round number at or above v: 1, 2, 2.5, 5, 10, 20 … */
export function niceCeil(v: number, min = 1): number {
  const x = Math.max(v, min);
  const p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= x - 1e-9)!;
}

export const finite = (xs: number[]) => xs.filter((x) => Number.isFinite(x));

type Pt = [number, number];
const ok = (p: Pt) => Number.isFinite(p[1]);
const pts = (xs: number[], ys: number[]): Pt[] => xs.map((x, i) => [x, ys[i]]);

/** Line through (x, y) points, broken at gaps (NaN). */
export const linePath = (xs: number[], ys: number[]): string => line<Pt>().defined(ok).digits(1)(pts(xs, ys)) ?? '';

/** Area between a line and a baseline, broken at gaps. */
export const areaPath = (xs: number[], ys: number[], base: number): string =>
  area<Pt>().defined(ok).y0(base).digits(1)(pts(xs, ys)) ?? '';

/**
 * Gradient stops that colour a vertical value axis with an absolute scale: y position ↔ value ↔ colour.
 * Use with gradientUnits="userSpaceOnUse" from y(lo) to y(hi).
 */
export function scaleStops(scale: Scale, lo: number, hi: number, n = 12): { offset: number; color: string }[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const v = lo + ((hi - lo) * i) / n;
    return { offset: i / n, color: rgbaCss(scaleColor(scale, v)) };
  });
}

/** Which of these places (px, left to right) to draw an arrow at, so that they stay at least `gap` apart. */
export function spaced(xs: number[], gap: number): boolean[] {
  let last = -Infinity;
  return xs.map((x) => {
    if (x - last < gap) return false;
    last = x;
    return true;
  });
}

/** Local midnights after a, before b (ms): d3-time's days, right across daylight-saving changes. */
export const midnights = (a: number, b: number): number[] =>
  timeDay.range(timeDay.offset(timeDay.floor(new Date(a)), 1), new Date(b)).map((d) => d.getTime());

export const dayLabel = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })[0]} ${d.getDate()}`;
};
