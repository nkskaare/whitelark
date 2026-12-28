// The points of one of the user's own routes, on its card: the way to each from the one before, when you get there, and how
// long you stop. While the route is edited, pauses are typed in here and points taken away.
import type { RoutePoint } from '@whitelark/core';
import { TbTrash } from 'react-icons/tb';
import { Button } from '../ui/Button';
import { clock, hm, km, type RouteTiming } from './timing';
import './RoutePointsTable.css';

/** A day: longer is another trip. */
const MAX_PAUSE = 24 * 60;

export function RoutePointsTable({
  points,
  timing: { legs, along, legEnds, start },
  editing,
  onPoints,
}: {
  points: RoutePoint[];
  timing: RouteTiming;
  editing: boolean;
  onPoints: (points: RoutePoint[]) => void;
}) {
  const last = points.length - 1;
  const setPause = (i: number, text: string) => {
    const pause = Math.min(MAX_PAUSE, Math.max(0, Math.round(Number(text) || 0)));
    if (pause === (points[i].pause ?? 0)) return;
    onPoints(
      points.map(({ pause: was, ...p }, k) =>
        k !== i ? { ...p, ...(was && { pause: was }) } : { ...p, ...(pause && { pause }) },
      ),
    );
  };
  return (
    <div className={`route-points${editing ? ' edit' : ''}`}>
      {editing && (
        <div className="row head">
          <span className="at">At</span>
          <span className="pause">Pause, min</span>
        </div>
      )}
      {points.map((p, i) => {
        const leg = i > 0 ? legs[i - 1] : undefined,
          at = i === 0 ? start : along?.time[legEnds[i]],
          name = i === 0 ? 'S' : i === last ? 'E' : String(i),
          stops = i > 0 && i < last;
        return (
          <div key={i} className="row">
            <span className="n">{name}</span>
            <span>{leg && km(leg.distance)}</span>
            <span>{leg && `↑${leg.ascent}`}</span>
            <span>{leg && `↓${leg.descent}`}</span>
            <span>{leg && hm(leg.hours)}</span>
            <span className="at">{at !== undefined && clock(at)}</span>
            <span className="pause">
              {stops &&
                (editing ? (
                  // Taken when it is left or on Enter, so that Undo takes back a pause, not a digit.
                  <input
                    key={p.pause ?? 0}
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="0"
                    aria-label={`Pause at point ${name}, minutes`}
                    defaultValue={p.pause || ''}
                    onBlur={(e) => setPause(i, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                ) : (
                  !!p.pause && <span title={`Pause: ${p.pause} minutes`}>+{p.pause} min</span>
                ))}
            </span>
            {editing && (
              <Button
                small
                icon={TbTrash}
                label={i === 0 ? 'Remove the start' : i === last ? 'Remove the end' : `Remove point ${name}`}
                onClick={() => onPoints(points.filter((_, k) => k !== i))}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
