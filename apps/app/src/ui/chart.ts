// Tiny chart helpers: linear scales, nice axis maxima, SVG paths. Charts are hand-written SVG so they follow the theme
// (CSS variables) and the absolute colour scales exactly, without a chart library.
import { rgbaCss, scaleColor, type Scale } from '@snowy/core';

export const lin = (d0: number, d1: number, r0: number, r1: number) => (v: number) =>
  d1 === d0 ? r0 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

/** A round number at or above v: 1, 2, 5, 10, 20, 50 … */
export function niceCeil(v: number, min = 1): number {
  const x = Math.max(v, min);
  const p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= x - 1e-9)!;
}

export const finite = (xs: number[]) => xs.filter((x) => Number.isFinite(x));

/** Polyline through (x, y) points, broken at gaps (NaN). */
export function linePath(xs: number[], ys: number[]): string {
  let d = '', pen = false;
  xs.forEach((x, i) => {
    const y = ys[i];
    if (!Number.isFinite(y)) return void (pen = false);
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });
  return d;
}

/** Closed area between a line and a baseline, broken at gaps. */
export function areaPath(xs: number[], ys: number[], base: number): string {
  let d = '', run: [number, number][] = [];
  const flush = () => {
    if (run.length > 1)
      d += `M${run[0][0].toFixed(1)} ${base}` + run.map(([x, y]) => `L${x.toFixed(1)} ${y.toFixed(1)}`).join('') +
        `L${run[run.length - 1][0].toFixed(1)} ${base}Z`;
    run = [];
  };
  xs.forEach((x, i) => (Number.isFinite(ys[i]) ? run.push([x, ys[i]]) : flush()));
  flush();
  return d;
}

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

/** Local midnights from a to b (ms). */
export function midnights(a: number, b: number): number[] {
  const out: number[] = [];
  const d = new Date(a);
  d.setHours(24, 0, 0, 0);
  for (; d.getTime() < b; d.setDate(d.getDate() + 1)) out.push(d.getTime());
  return out;
}

export const dayLabel = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })[0]} ${d.getDate()}`;
};
