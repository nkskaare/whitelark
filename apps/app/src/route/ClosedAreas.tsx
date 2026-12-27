// The closed areas a route goes through, said to the one who is about to share it. It never stops them: they may know
// better, and most areas have ways that are open.
import { closedOnRoute, sourceInfo, wholeYear, type Activity, type ClosedArea, type LatLon } from '@whitelark/core';
import { useMemo } from 'react';
import { useClosedNear } from '../data/closed';
import { InfoTip } from '../ui/InfoTip';
import { MONTHS } from '../ui/MonthBar';
import './ClosedAreas.css';

/** More than this is a list nobody reads. */
const SHOWN = 5;

const day = ([month, d]: [number, number]) => `${d} ${MONTHS[month - 1]}`;
/** "closed 1 May – 1 Aug", or the source's own words for when. */
export function closedWhen({ binding, snowOnly, seasons, when }: ClosedArea): string {
  const times = seasons.some(wholeYear)
    ? 'all year'
    : seasons.map((s) => `${day(s.from)} – ${day(s.to)}`).join(', ') || (when && `“${when}”`);
  return [binding ? 'closed' : 'please keep out', snowOnly && 'to snow sports', times].filter(Boolean).join(' ');
}

type Props = { line?: LatLon[]; months: number[]; activity?: Activity };

export function ClosedAreas({ line, months, activity }: Props) {
  const { found, failed } = useClosedNear(line);
  const areas = useMemo(() => {
    const met = line ? closedOnRoute(line, found, { months, activity }) : [];
    // One place may be several areas, with the same name and dates.
    return [...new Map(met.map((a) => [`${a.name}|${closedWhen(a)}`, a])).values()];
  }, [line, found, months, activity]);
  if (!areas.length) return failed ? <p className="closed-areas">Could not check for closed areas.</p> : null;
  return (
    <div className="closed-areas" role="status">
      <b>Goes through areas to keep out of</b>
      <ul>
        {areas.slice(0, SHOWN).map((a) => (
          <li key={a.id}>
            {a.url ? (
              <a href={a.url} target="_blank" rel="noopener noreferrer">
                {a.name}
              </a>
            ) : (
              a.name
            )}
            , {closedWhen(a)}{' '}
            {a.rule && (
              <InfoTip label={`The rule for ${a.name}`}>
                “{a.rule}” ({sourceInfo(a.id.split(':')[0])?.attribution})
              </InfoTip>
            )}
          </li>
        ))}
        {areas.length > SHOWN && <li>and {areas.length - SHOWN} more</li>}
      </ul>
    </div>
  );
}
