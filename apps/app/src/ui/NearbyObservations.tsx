// The observations worth a look near a picked point or along a route: recent and near ones first. Each row: what was
// observed (the kind colours of the map), where, how far away and how long ago; tap to open it.
import { Section } from './Section';
import { useMemo } from 'react';
import { TbEye } from 'react-icons/tb';
import { nearbyObservations, type LatLon, type Observation } from '@snowy/core';
import { OBSERVATION_KINDS } from './symbols';

const km = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(m < 9500 ? 1 : 0)} km`);
const ago = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`);

export function KindDots({ kinds }: { kinds: string[] }) {
  const shown = OBSERVATION_KINDS.filter((k) => k.kind !== 'other' && kinds.includes(k.kind));
  return (
    <span className="kind-dots" title={shown.map((k) => k.label).join(', ') || 'Other'}>
      {(shown.length ? shown : OBSERVATION_KINDS.filter((k) => k.kind === 'other')).map((k) => <i key={k.kind} style={{ background: k.color }} />)}
    </span>
  );
}

export function NearbyObservations({ observations, target, elevation, onOpen }: {
  observations: Observation[];
  /** A point, or a route's points. */
  target: LatLon | LatLon[];
  /** The point's elevation: rows show how much higher or lower each observation is. */
  elevation?: number;
  onOpen: (o: Observation) => void;
}) {
  const route = Array.isArray(target);
  const key = route ? target.map((p) => `${p.lat},${p.lon}`).join(';') : `${target.lat},${target.lon}`;
  const near = useMemo(() => nearbyObservations(observations, target, Date.now()), [observations, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Section id="near-obs" className="nearby-obs" title={<><TbEye size={14} /> Observations nearby</>} extra={near.length || undefined}>
      {!near.length ? <p className="hint">None within {route ? '5 km of the route' : '10 km'} in the last 7 days.</p> : (
        <ul>
          {near.map(({ obs: o, distanceM, alongM, ageH }) => (
            <li key={o.id}>
              <button onClick={() => onOpen(o)} title={`${o.title}: open`}>
                <KindDots kinds={o.kinds} />
                <span className="what">
                  <b>{o.title}</b>
                  <span className="muted">
                    {o.elevation != null && (elevation != null
                      ? <>{o.elevation} m <span className={o.elevation >= elevation ? 'up' : 'down'}>({o.elevation >= elevation ? '+' : '−'}{Math.abs(Math.round(o.elevation - elevation))})</span></>
                      : <>{o.elevation} m</>)}
                  </span>
                </span>
                <span className="where">
                  <b>{alongM != null ? `km ${(alongM / 1000).toFixed(1)}` : km(distanceM)}</b>
                  <span className="muted">{alongM != null ? `${km(distanceM)} off · ` : ''}{ago(ageH)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
