// The observations worth a look near a picked point or along a route: recent and near ones first (ui/NearbyList).
// Each row: what was observed (the kind colours of the map), where, how far away and how long ago; tap to open it.
import { NearbyList } from './NearbyList';
import { useMemo } from 'react';
import { TbEye } from 'react-icons/tb';
import { nearbyObservations, type LatLon, type Observation } from '@whitelark/core';
import { OBSERVATION_KINDS } from './symbols';
import './NearbyList.css';

const ago = (h: number) =>
  h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`;

export function KindDots({ kinds }: { kinds: string[] }) {
  const shown = OBSERVATION_KINDS.filter((k) => k.kind !== 'other' && kinds.includes(k.kind));
  return (
    <span className="kind-dots" title={shown.map((k) => k.label).join(', ') || 'Other'}>
      {(shown.length ? shown : OBSERVATION_KINDS.filter((k) => k.kind === 'other')).map((k) => (
        <i key={k.kind} style={{ background: k.color }} />
      ))}
    </span>
  );
}

export function NearbyObservations({
  observations,
  target,
  elevation,
  onOpen,
}: {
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
    <NearbyList
      id="near-obs"
      icon={TbEye}
      title="Observations nearby"
      here={elevation}
      empty={`None within ${route ? '5 km of the route' : '10 km'} in the last 7 days.`}
      rows={near.map(({ obs: o, distanceM, alongM, ageH }) => ({
        key: o.id,
        mark: <KindDots kinds={o.kinds} />,
        name: o.title,
        elevation: o.elevation ?? undefined,
        distanceM,
        alongM,
        note: ago(ageH),
        onOpen: () => onOpen(o),
      }))}
    />
  );
}
