// Which ready-made routes show (docs/PLAN-routes.md): a switch per activity some source has routes for, in the colour
// and dashes of its lines on the map, and what the map is doing about them. In the map layers tab while the layer is on.
import { ACTIVITIES, routeActivities, sourcesFor, type Activity, type Season } from '@whitelark/core';
import { useRoutesStatus, type RoutesStatus } from '../map/libraryRoutes';
import { TbUsers } from 'react-icons/tb';
import { ACTIVITY_SYMBOLS } from './activities';
import { Chip } from './Button';
import { InfoTip } from './InfoTip';
import { Segmented } from './Segmented';
import './RouteKinds.css';

/** A piece of an activity's line, as the map draws it. */
export function RouteLine({ activity }: { activity: Activity }) {
  const { color, dash } = ACTIVITY_SYMBOLS[activity];
  return (
    <svg className="route-line-key" width={20} height={8} aria-hidden>
      <path d="M0 4H20" stroke="#fff" strokeWidth={6} />
      <path d="M0 4H20" stroke={color} strokeWidth={3} strokeDasharray={dash?.map((d) => d * 3).join(' ')} />
    </svg>
  );
}

const SEASONS = [
  { id: 'any', content: 'Any season', title: 'Routes of any season' },
  { id: 'winter', content: 'Winter', title: 'Only winter routes (December to April)' },
  { id: 'summer', content: 'Summer', title: 'Only summer routes (June to October)' },
] satisfies { id: Season | 'any'; content: string; title: string }[];

const SAYS: Partial<Record<RoutesStatus, string>> = {
  zoom: 'Zoom in to see the routes.',
  loading: 'Loading routes…',
  failed: 'Some routes could not be loaded. Move the map to try again.',
  offline: 'New routes need a connection. Those already loaded still show.',
  none: 'No routes from our sources here.',
};

export function RouteKinds({
  kinds,
  season,
  shared,
  onChange,
  packMode,
}: {
  kinds: Activity[];
  season: Season | null;
  /** Whether those users share show too; undefined where there are none. */
  shared?: boolean;
  onChange: (change: { routeKinds: Activity[] } | { routeSeason: Season | null } | { sharedRoutes: boolean }) => void;
  packMode: boolean;
}) {
  const status = useRoutesStatus();
  // Users share routes for any activity; the other sources have some.
  const of = shared ? [...new Set([...routeActivities(), ...ACTIVITIES])] : routeActivities();
  const says = !of.some((a) => kinds.includes(a))
    ? 'Pick what to show.'
    : packMode
      ? 'Offline packs hold no ready-made routes yet. Those already loaded still show.'
      : SAYS[status];
  return (
    <>
      <h3 className="menu-h">
        Ready-made routes{' '}
        <InfoTip label="Where the routes come from">
          <p>
            From{' '}
            {[...new Set(sourcesFor('routes').map((s) => s.provider))]
              .map((by) => {
                const sets = sourcesFor('routes').filter((s) => s.provider === by);
                return `${by} (${sets.map((s) => s.name.toLowerCase()).join(', ')})`;
              })
              .join('; ')}
            {shared !== undefined && ', and from other users'}. Tap a route to see what it is.
          </p>
          <p>
            Winter is December to April, summer June to October. Where the source gives no season, the usual one for the
            activity counts.
          </p>
          <p>A thin line has no name or grade in the source.</p>
          <p>A route is a line on a map. Snow, weather and avalanche danger decide whether it can be done today.</p>
        </InfoTip>
      </h3>
      <div className="chips route-kinds" role="group" aria-label="Which routes to show">
        {of.map((a) => {
          const { icon: Icon, plural } = ACTIVITY_SYMBOLS[a],
            on = kinds.includes(a);
          return (
            <Chip
              key={a}
              on={on}
              title={`${plural}: ${on ? 'shown' : 'hidden'}`}
              onClick={() => onChange({ routeKinds: on ? kinds.filter((k) => k !== a) : [...kinds, a] })}
            >
              <Icon size={14} /> {plural} <RouteLine activity={a} />
            </Chip>
          );
        })}
        {shared !== undefined && (
          <Chip
            on={shared}
            title={`Routes other users share: ${shared ? 'shown' : 'hidden'}`}
            onClick={() => onChange({ sharedRoutes: !shared })}
          >
            <TbUsers size={14} /> Shared by users
          </Chip>
        )}
      </div>
      <Segmented
        className="route-season"
        label="Season of the routes"
        value={season ?? 'any'}
        items={SEASONS}
        onPick={(s) => onChange({ routeSeason: !s || s === 'any' ? null : s })}
      />
      {says && (
        <p className="hint" role="status">
          {says}
        </p>
      )}
    </>
  );
}
