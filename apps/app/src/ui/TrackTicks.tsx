// The time track's ruler: a line at each midnight, and shorter ones at 12, 6, 3 and 1 hours of the local clock where
// there is room and the track stops that often. So the days closing up and the steps getting coarser both show. Where
// the step changes, a heavier line says so on hover. One drawing per scale and width: a drag doesn't touch it.
import { memo } from 'react';
import type { TimeScale } from '@whitelark/core';

const HOUR = 3600e3;
/** Tick heights (px) by the hours between them, longest first; no ticks closer than MIN_GAP. */
const LEVELS: [hours: number, height: number][] = [
  [12, 8],
  [6, 6],
  [3, 4],
  [1, 3],
];
const MIN_GAP = 3.5;
const DAY_HEIGHT = 12,
  HEIGHT = 14;

export const TrackTicks = memo(function TrackTicks({ scale, width }: { scale: TimeScale; width: number }) {
  if (width < 50) return null;
  const { start, end } = scale.range;
  const x = (t: number) => scale.at(t) * width;
  // On whole pixels, so every line is equally sharp.
  const line = (t: number, h: number) => `M${Math.min(width - 0.5, Math.floor(x(t)) + 0.5)} 0V${h}`;
  const days: string[] = [],
    hours: string[] = [];
  // The local clock's hours, right across daylight-saving changes.
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  for (; day.getTime() <= end; day.setDate(day.getDate() + 1)) {
    const midnight = day.getTime();
    if (midnight >= start && !scale.breaks.includes(midnight)) days.push(line(midnight, DAY_HEIGHT));
    for (let h = 1; h < 24; h++) {
      const t = new Date(midnight).setHours(h);
      if (t < start || t > end) continue;
      const hourPx = x(t + HOUR) - x(t);
      const level = LEVELS.find(([every]) => h % every === 0)!;
      if (level[0] * hourPx >= MIN_GAP && level[0] * HOUR >= scale.step(t)) hours.push(line(t, level[1]));
    }
  }
  return (
    <svg className="ruler" width={width} height={HEIGHT} aria-hidden="true">
      <path className="hour" d={hours.join('')} />
      <path className="day" d={days.join('')} />
      {scale.breaks.map((t) => (
        <g key={t} className="break">
          <title>{`Steps of ${scale.step(t - 1) / HOUR} h before this, ${scale.step(t) / HOUR} h after`}</title>
          <rect x={x(t) - 5} width={10} height={HEIGHT} className="hit" />
          <rect x={Math.floor(x(t)) - 1} width={3} height={HEIGHT} />
        </g>
      ))}
    </svg>
  );
});
