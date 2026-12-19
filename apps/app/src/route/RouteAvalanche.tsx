// The route's avalanche page (docs/PLAN-sheet-pages.md): the forecast for each region the route passes through, on
// the day you get there, and the stretches where a slope of 30° or more meets a problem's aspects and heights (the ⚠
// row of the profile, as a list). A tap on a stretch puts the profile's cursor there, on the map too.
import { aspectSector, forecastDay, type AvalancheForecast } from '@whitelark/core';
import { useMemo } from 'react';
import type { Along } from './along';
import type { RouteProfilePoint } from './profile';
import { dayClock, km } from './timing';
import { InfoTip } from '../ui/InfoTip';
import { useScales } from '../scales';
import '../ui/NearbyList.css';

/** Matching samples this close (in samples, ~25 m each) count as one stretch. */
const GAP = 2;

type Stretch = { from: number; to: number; danger: number; steepest: number; labels: string[]; lo: number; hi: number };

export function RouteAvalanche({
  profile,
  along,
  start,
  onCursor,
}: {
  profile: RouteProfilePoint[];
  along: Along;
  start: number;
  onCursor?: (i: number) => void;
}) {
  const S = useScales();
  const dangerBg = (level: number) => S.danger.stops.find(([v]) => v === level)?.[1] ?? 'var(--soft)';
  const { regions, stretches } = useMemo(() => {
    // Regions in the order you reach them, each forecast (region and day) once, with the km where you are in it.
    const regions: { fc: AvalancheForecast; from: number; to: number }[] = [];
    along.forecast.forEach((fc, i) => {
      if (!fc) return;
      const last = regions[regions.length - 1];
      if (last?.fc === fc) last.to = i;
      else regions.push({ fc, from: i, to: i });
    });
    const stretches: Stretch[] = [];
    along.matches.forEach((m, i) => {
      if (!m.length) return;
      const s = profile[i];
      const last = stretches[stretches.length - 1];
      if (last && i - last.to <= GAP + 1) {
        last.to = i;
        last.danger = Math.max(last.danger, along.danger[i]);
        if (s.slopeDeg > profile[last.steepest].slopeDeg) last.steepest = i;
        last.lo = Math.min(last.lo, s.elevation);
        last.hi = Math.max(last.hi, s.elevation);
        for (const p of m) if (!last.labels.includes(p.label)) last.labels.push(p.label);
      } else {
        stretches.push({
          from: i,
          to: i,
          danger: along.danger[i],
          steepest: i,
          labels: m.map((p) => p.label),
          lo: s.elevation,
          hi: s.elevation,
        });
      }
    });
    return { regions, stretches };
  }, [profile, along]);

  if (!regions.length) return <p className="hint">No avalanche forecast covers this route.</p>;
  const day = (fc: AvalancheForecast) =>
    new Date(`${forecastDay(fc)}T12:00`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  return (
    <>
      {regions.map(({ fc, from, to }) => (
        <div key={`${fc.regionId}/${fc.validFrom}`} className="danger-here">
          <span
            className="level"
            style={{ background: dangerBg(fc.dangerLevel), color: fc.dangerLevel === 5 ? '#fff' : '#000' }}
          >
            {fc.dangerLevel || '–'}
          </span>
          <div>
            <div>
              <b>{fc.regionName}</b> <span className="muted">{day(fc)}</span>
            </div>
            <div className="muted">
              {regions.length > 1 ? `${km(profile[from].d)} to ${km(profile[to].d)}` : 'The whole route'}
            </div>
          </div>
        </div>
      ))}
      <div className="route-aval-head">
        <b>Slopes that match the problems</b>
        <InfoTip>
          Where the route crosses a slope of 30° or more, facing a way and at a height the day's forecast names for an
          avalanche problem, at the hour you get there (the ⚠ row of the profile). From the elevation model along the
          line; not an assessment of the slope.
        </InfoTip>
      </div>
      {!stretches.length ? (
        <p className="hint">None along the route.</p>
      ) : (
        <ul className="route-aval">
          {stretches.map((s) => {
            const p = profile[s.steepest];
            return (
              <li key={s.from}>
                <button onClick={() => onCursor?.(s.steepest)} title="Show on the profile and the map">
                  <i className="sw" style={{ background: dangerBg(s.danger) }} />
                  <span className="what">
                    <b>
                      {km(profile[s.from].d) === km(profile[s.to].d)
                        ? km(profile[s.from].d)
                        : `${km(profile[s.from].d)} – ${km(profile[s.to].d)}`}
                    </b>
                    <span className="muted">{s.labels.join(', ')}</span>
                  </span>
                  <span className="where">
                    <b>
                      {Math.round(p.slopeDeg)}° {aspectSector(p.aspectDeg)}
                    </b>
                    <span className="muted">
                      {Math.round(s.lo) === Math.round(s.hi)
                        ? `${Math.round(s.lo)} m`
                        : `${Math.round(s.lo)}–${Math.round(s.hi)} m`}{' '}
                      · {dayClock(along.time[s.from], start)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
