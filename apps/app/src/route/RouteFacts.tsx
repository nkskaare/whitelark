// What the source of a ready-made route says about it (its activity, season, grade, own numbers and text): on the route
// card, for one just opened from the map and for a saved copy.
import { TbAlertTriangle, TbCalendar, TbFlag, TbSignRight, TbTrack } from 'react-icons/tb';
import { distanceM, routeSeason, type Activity, type LatLon, type RouteMeta } from '@whitelark/core';
import { ActivitySelect } from '../ui/ActivitySelect';
import { ACTIVITY_SYMBOLS } from '../ui/activities';
import { MONTHS } from '../ui/MonthBar';
import { RouteLine } from '../ui/RouteKinds';
import { Grade } from './RouteCredits';
import { hm } from './timing';
import './RouteFacts.css';

/** "Dec–May": from the first month after a gap to the last before it, round the new year. */
function monthSpan(months: number[]): string {
  const has = (m: number) => months.includes(((m + 11) % 12) + 1);
  if (months.length === 12) return 'All year';
  const spans = months
    .filter((m) => !has(m - 1))
    .map((first) => {
      let last = first;
      while (has(last + 1)) last++;
      const word = (m: number) => MONTHS[(m - 1) % 12];
      return first === last ? word(first) : `${word(first)}–${word(last)}`;
    });
  return spans.join(', ');
}

export const lengthM = (line: LatLon[]) => line.slice(1).reduce((sum, p, i) => sum + distanceM(line[i], p), 0);

/** Longer text than this is folded away. */
const LONG_TEXT = 220;

/** `onActivity`: one of the user's own, whose activity they pick. */
export function RouteFacts({ meta, onActivity }: { meta?: RouteMeta; onActivity?: (a?: Activity) => void }) {
  const activity = meta?.activities[0],
    season = meta && routeSeason(meta),
    s = meta?.stated;
  const stated = s && [
    s.ascent && `↑ ${Math.round(s.ascent)} m`,
    s.descent && `↓ ${Math.round(s.descent)} m`,
    s.hours !== undefined && `${hm(s.hours)} h`,
    s.upHours !== undefined && `${hm(s.upHours)} h up`,
    s.downHours !== undefined && `${hm(s.downHours)} h down`,
  ];
  const said = stated?.filter(Boolean).join(' · ');
  return (
    <div className="route-facts">
      {meta?.reported?.map((m) => (
        <b key={m}>
          <TbAlertTriangle size={14} /> Reported as {m}
        </b>
      ))}
      <span>
        {activity && <RouteLine activity={activity} />}{' '}
        {onActivity ? (
          <ActivitySelect none="Pick an activity" value={activity} onPick={onActivity} />
        ) : (
          activity && ACTIVITY_SYMBOLS[activity].name
        )}
      </span>
      {season && (
        <span title={season.stated ? 'Season, from the source' : 'The usual season for this activity here'}>
          <TbCalendar size={14} /> {monthSpan(season.months)}
          {!season.stated && ' (usual season)'}
        </span>
      )}
      {meta?.groomed !== undefined && (
        <span title="From the source; not whether it is groomed today">
          <TbTrack size={14} /> {meta.groomed ? 'Groomed in season' : 'Not groomed'}
        </span>
      )}
      {meta?.marked !== undefined && (
        <span title="From the source">
          <TbSignRight size={14} /> {meta.marked ? 'Marked' : 'Not marked'}
        </span>
      )}
      {meta?.grade && <Grade grade={meta.grade} />}
      {meta?.target && (
        <span title="Where it goes">
          <TbFlag size={14} /> {meta.target.name}
          {meta.target.elevation !== undefined && `, ${Math.round(meta.target.elevation)} m`}
        </span>
      )}
      {said && (
        <span title="Climb, descent and time as the source gives them; the numbers above are worked out here">
          The source says: {said}
        </span>
      )}
      {meta?.description &&
        (meta.description.length > LONG_TEXT ? (
          <details>
            <summary>About this route</summary>
            <p>{meta.description}</p>
          </details>
        ) : (
          <p>{meta.description}</p>
        ))}
    </div>
  );
}
