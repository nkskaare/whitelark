// The routes near a picked point (docs/PLAN-one-menu.md, T): the user's own, and the ready-made ones of the kinds the map
// shows, also where the map is too far out to draw them. Asked for by map square, as the map does, so near it nothing new is.
import { useMemo } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { TbRoute } from 'react-icons/tb';
import {
  growBox,
  filterMonths,
  mercatorRange,
  nearbyRoutes,
  ROUTE_ZOOM,
  shareMonth,
  type Activity,
  type LatLon,
  type LibraryRoute,
  type Route,
} from '@whitelark/core';
import { routeSourcesFor, squareQuery } from '../data/routes';
import { ACTIVITY_SYMBOLS } from '../ui/activities';
import { NearbyList } from '../ui/NearbyList';
import { RouteLine } from '../ui/RouteKinds';
import { Standing } from './RouteCredits';
import { fromHidden } from './hiddenPeople';
import { lengthM } from './RouteFacts';
import { km } from './timing';

const RADIUS_M = 5000;

/** The squares' answers as one. */
const combine = (asked: UseQueryResult<LibraryRoute[]>[]) => {
  const loading = asked.some((q) => q.isLoading);
  return { data: asked.flatMap((q) => q.data ?? []), loading, failed: !loading && asked.some((q) => q.isError) };
};

export function NearbyRoutes({
  target,
  routes,
  kinds,
  months,
  shared,
  hearted,
  online,
  onRoute,
  onReady,
}: {
  target: LatLon;
  /** The user's own. */
  routes: Route[];
  /** Which ready-made ones the map shows. */
  kinds: Activity[];
  months: number[];
  /** Those users share too. */
  shared: boolean;
  /** Only these of them, by id; all when undefined. */
  hearted?: string[];
  /** Ready-made routes can be asked for: online, and no offline pack open. */
  online: boolean;
  onRoute: (r: Route) => void;
  onReady: (r: LibraryRoute) => void;
}) {
  const { lat, lon } = target;
  const queries = useMemo(() => {
    if (!online || !kinds.length) return [];
    const box = growBox({ south: lat, north: lat, west: lon, east: lon }, RADIUS_M / 1000),
      { x0, x1, y0, y1 } = mercatorRange(box, ROUTE_ZOOM);
    const out = [];
    for (const source of routeSourcesFor(box, kinds, shared))
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(squareQuery({ source, x, y }));
    return out;
  }, [lat, lon, kinds, shared, online]);
  const { data, loading, failed } = useQueries({ queries, combine });
  // The card draws again with every step of the time slider, and there may be hundreds of routes in these squares.
  const near = useMemo(() => {
    const found = data.filter(
      (r) =>
        kinds.includes(r.meta.activities[0]) &&
        (!months.length || shareMonth(filterMonths(r.meta), months)) &&
        (!hearted || hearted.includes(r.id)) &&
        !fromHidden(r),
    );
    return nearbyRoutes(routes, found, { lat, lon }, { radiusM: RADIUS_M });
  }, [data, routes, kinds, months, hearted, lat, lon]);
  return (
    <NearbyList
      id="near-routes"
      icon={TbRoute}
      title="Routes nearby"
      empty={loading ? 'Loading…' : failed ? 'Some routes could not be loaded.' : 'None within 5 km.'}
      rows={near.map(({ mine, found: ready, distanceM }) => {
        const activity = (mine ?? ready).meta?.activities[0];
        const long = mine ? lengthM(mine.points) : ready.lines.reduce((s, l) => s + lengthM(l), 0);
        return {
          key: (mine ?? ready).id,
          mark: activity ? <RouteLine activity={activity} /> : <TbRoute size={16} />,
          name: (mine ?? ready).name ?? 'Unnamed route',
          about: [
            mine && 'Yours',
            // Of a part, the length would say nothing.
            !ready?.partial && km(long),
            (mine ?? ready).meta?.grade?.value,
            activity && ACTIVITY_SYMBOLS[activity].name,
          ]
            .filter(Boolean)
            .join(' · '),
          distanceM,
          note: ready && <Standing route={ready} />,
          onOpen: () => (mine ? onRoute(mine) : onReady(ready)),
        };
      })}
    >
      {failed && near.length > 0 && <p className="hint">Some routes could not be loaded.</p>}
    </NearbyList>
  );
}
