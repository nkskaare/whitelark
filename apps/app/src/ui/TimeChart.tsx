// Graphs on the time track's own axis (the point's and the station's): they sit right under the track, so the thumb,
// "now" and the days line up. The frame (tap or drag to move the time, the cursor) and the pieces both graphs draw
// rows with: value gradients, day lines, row symbols, labels, "no data" hints, direction arrows, snow and rain bars.
// Each graph keeps only its rows and what they show.
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';
import type { Scale, TimeRange } from '@whitelark/core';
import { TimeCursor } from './TimeCursor';
import { lin, midnights, scaleStops } from './chart';

const HOUR = 3600e3;
/** Value labels start right of the row symbols. */
export const LX = 22;
export type Row = readonly [number, number];

/** The svg: tap or drag sets the time (to the hour); the cursor follows the time. `children` is the drawn graph,
 *  memoized by the caller, so an hour step only moves the cursor. */
export function TimeChart({
  width: W,
  height: H,
  range,
  label,
  onTime,
  children,
}: {
  width: number;
  height: number;
  range: TimeRange;
  /** What the graph shows, for screen readers. */
  label: string;
  onTime: (t: number) => void;
  children: ReactNode;
}) {
  const { start, end } = range;
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - r.left) / r.width) * (end - start);
    onTime(Math.round(Math.min(end, Math.max(start, t)) / HOUR) * HOUR);
  };
  if (W < 50) return null;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      className="chart flat"
      role="img"
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => e.buttons && pick(e)}
    >
      {children}
      <TimeCursor x={lin(start, end, 0, W)} start={start} end={end} y2={H} />
    </svg>
  );
}

/** A vertical gradient of a colour scale from `lo` (at y `y0`) to `hi` (at `y1`), for areas and backgrounds. */
export function ScaleGradient({
  id,
  scale,
  lo,
  hi,
  y0,
  y1,
}: {
  id: string;
  scale: Scale;
  lo: number;
  hi: number;
  y0: number;
  y1: number;
}) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={y0} y2={y1}>
      {scaleStops(scale, lo, hi).map((st, i) => (
        <stop key={i} offset={st.offset} stopColor={st.color} />
      ))}
    </linearGradient>
  );
}

/** The past shaded (as on the track) up to `pastEnd`, and a line at each midnight (Mondays stronger). */
export function Days({
  x,
  start,
  end,
  pastEnd,
  height: H,
}: {
  x: (t: number) => number;
  start: number;
  end: number;
  pastEnd: number;
  height: number;
}) {
  return (
    <>
      <rect x={0} y={0} width={x(pastEnd)} height={H} className="past" />
      {midnights(start, end + 1).map((d) => (
        <line
          key={d}
          x1={x(d)}
          x2={x(d)}
          y1={0}
          y2={H}
          className={new Date(d).getDay() === 1 ? 'grid strong' : 'grid'}
        />
      ))}
    </>
  );
}

/** "Now", across the whole graph. */
export const NowLine = ({ x, height }: { x: number; height: number }) => (
  <line x1={x} x2={x} y1={0} y2={height} className="nowline" />
);

/** A value on the graph (a row's top value, "0°"), with a halo so it reads over the data. */
export const Label = ({
  x,
  y,
  text,
  anchor = 'start',
}: {
  x: number;
  y: number;
  text: string;
  anchor?: 'start' | 'end';
}) => (
  <text x={x} y={y} className="ax halo" textAnchor={anchor}>
    {text}
  </text>
);

/** Why a stretch of a row is empty, in the middle of it, where there is room (more than 90 px). */
export const Hint = ({ x0, x1, y, text }: { x0: number; x1: number; y: number; text: string }) =>
  x1 - x0 > 90 ? (
    <text x={(x0 + x1) / 2} y={y} className="ax nodata" textAnchor="middle">
      {text}
    </text>
  ) : null;

/** A row's symbol at the left edge, on a backing so it reads over the data; its name on hover. */
export function RowSymbol({ icon: Icon, title, row: [y0, y1] }: { icon: IconType; title: string; row: Row }) {
  return (
    <g className="row-sym">
      <title>{title}</title>
      <rect x={1} y={(y0 + y1) / 2 - 8} width={16} height={16} rx={3} />
      <Icon x={3} y={(y0 + y1) / 2 - 6} size={12} />
    </g>
  );
}

/** Where the wind blows to, at (x, y): `dir` is where it comes from (degrees); `weight` the stroke (stronger wind). */
export function Arrow({ x, y, dir, weight }: { x: number; y: number; dir: number; weight: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${dir + 180})`}>
      <path d="M0 -5 L0 5 M-2.8 -1.8 L0 -5.5 L2.8 -1.8" className="arrow" strokeWidth={weight} />
    </g>
  );
}

/** An arrow's stroke for a wind speed (m/s). */
export const arrowWeight = (speed: number) => Math.min(2.4, 0.8 + (speed || 0) / 8);

/** Precipitation as a rate: snow at the bottom, rain on top, from x for w px; `y` maps a rate to the row. */
export function PrecipBar({
  x,
  w,
  snow,
  rain,
  y,
  snowColor,
  rainColor,
}: {
  x: number;
  w: number;
  snow: number;
  rain: number;
  y: (v: number) => number;
  snowColor: string;
  rainColor: string;
}) {
  if (!(snow > 0 || rain > 0)) return null;
  return (
    <g>
      {snow > 0 && <rect x={x} y={y(snow)} width={w} height={y(0) - y(snow)} fill={snowColor} />}
      {rain > 0 && <rect x={x} y={y(snow + rain)} width={w} height={y(0) - y(rain)} fill={rainColor} />}
    </g>
  );
}
