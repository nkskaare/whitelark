// Ready-made routes (docs/PLAN-routes.md) from our Worker, `/api/routes/<source>/…`: a query per map square, thinned
// lines for the map, and one whole route when it is opened. Kept in the query's memory only. Those users share
// (docs/PLAN-sharing.md) are asked for again after five minutes, as one may have been taken down.
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { ROUTE_ZOOM, SHARED_SOURCE, type LibraryRoute, type Person } from '@whitelark/core';
import { DATA_BASE } from './base';
import { fromHidden } from '../route/hiddenPeople';
import { queryClient } from './query';

const API = `${DATA_BASE}/api/routes`;
const HOUR = 3600e3;
/** How long shared routes are taken as they are. */
export const SHARED_FRESH = HOUR / 12;
const freshFor = (source: string) => (source === SHARED_SOURCE ? SHARED_FRESH : 24 * HOUR);

/** Shared by somebody, and not any more. */
export class NotShared extends Error {}

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(`${API}/${path}`, { signal });
  if (res.status === 404 && path.startsWith(`${SHARED_SOURCE}/`)) throw new NotShared();
  if (!res.ok) throw new Error(`routes: ${res.status}`);
  return (await res.json()) as T;
}

/** A square of one source: web map tile x, y at ROUTE_ZOOM. */
export type RouteSquare = { source: string; x: number; y: number };

export const squareQuery = ({ source, x, y }: RouteSquare) =>
  queryOptions({
    queryKey: ['routes', source, x, y],
    queryFn: async ({ signal }) =>
      (await get<{ routes: LibraryRoute[] }>(`${source}/${ROUTE_ZOOM}/${x}/${y}`, signal)).routes,
    staleTime: freshFor(source),
    gcTime: HOUR / 2,
  });
/** Without those of people the user has hidden. */
export const getRouteSquare = async (s: RouteSquare) =>
  (await queryClient.fetchQuery(squareQuery(s))).filter((r) => !fromHidden(r));

/** The whole of a route on the map, with every point and part. */
const wholeRouteQuery = (r: LibraryRoute) =>
  queryOptions({
    queryKey: ['routes', 'whole', r.id],
    queryFn: async ({ signal }) => {
      const { source, sourceId } = r.credit;
      if (!sourceId) return r;
      return (await get<{ route: LibraryRoute }>(`${source}/route/${encodeURIComponent(sourceId)}`, signal)).route;
    },
    staleTime: freshFor(r.credit.source),
  });
/** One at hand with its whole line: it isn't asked for, as others may not see it (one's own, or a reported one). */
export const haveWholeRoute = (r: LibraryRoute) => queryClient.setQueryData(wholeRouteQuery(r).queryKey, r);

/** The whole route, to open; the thinned one the map has when that can't be had, unless it is only a part. */
const getWholeRoute = (r: LibraryRoute): Promise<LibraryRoute> =>
  queryClient.fetchQuery(wholeRouteQuery(r)).catch((e) => {
    if (r.partial || e instanceof NotShared) throw e;
    return r;
  });

/** For the card of a route just opened. Asked again each time it opens: the answer may have been the thinned one. */
export const openRouteQuery = (r?: LibraryRoute) =>
  queryOptions({ queryKey: ['routes', 'open', r?.id], queryFn: r ? () => getWholeRoute(r) : skipToken });

const sharingQuery = queryOptions({
  queryKey: ['routes', SHARED_SOURCE],
  queryFn: async ({ signal }) => (await get<{ sharing: boolean }>(SHARED_SOURCE, signal)).sharing,
  staleTime: Infinity,
});
/** Whether the server has routes that users share. `online`: it may be asked. */
export const useSharingHere = (online: boolean) =>
  useQuery({ ...sharingQuery, enabled: online }).data === true && online;

/** Someone who shares routes, and the list of them. */
export const personQuery = (id?: string) =>
  queryOptions({
    queryKey: ['routes', SHARED_SOURCE, 'person', id],
    queryFn: id
      ? async ({ signal }) =>
          (await get<{ person: Person }>(`${SHARED_SOURCE}/person/${encodeURIComponent(id)}`, signal)).person
      : skipToken,
    staleTime: SHARED_FRESH,
  });
