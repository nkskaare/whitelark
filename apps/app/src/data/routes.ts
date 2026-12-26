// Ready-made routes (docs/PLAN-routes.md) from our Worker, `/api/routes/<source>/…`: a query per map square, thinned
// lines for the map, and one whole route when it is opened. Kept in the query's memory only.
import { queryOptions, skipToken } from '@tanstack/react-query';
import { ROUTE_ZOOM, type LibraryRoute } from '@whitelark/core';
import { DATA_BASE } from './base';
import { queryClient } from './query';

const API = `${DATA_BASE}/api/routes`;
const HOUR = 3600e3;

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(`${API}/${path}`, { signal });
  if (!res.ok) throw new Error(`routes: ${res.status}`);
  return (await res.json()) as T;
}

/** A square of one source: web map tile x, y at ROUTE_ZOOM. */
export type RouteSquare = { source: string; x: number; y: number };

const squareQuery = ({ source, x, y }: RouteSquare) =>
  queryOptions({
    queryKey: ['routes', source, x, y],
    queryFn: async ({ signal }) =>
      (await get<{ routes: LibraryRoute[] }>(`${source}/${ROUTE_ZOOM}/${x}/${y}`, signal)).routes,
    staleTime: 24 * HOUR,
    gcTime: HOUR / 2,
  });
export const getRouteSquare = (s: RouteSquare) => queryClient.fetchQuery(squareQuery(s));

/** The whole of a route on the map, with every point and part. */
const wholeRouteQuery = (r: LibraryRoute) =>
  queryOptions({
    queryKey: ['routes', 'whole', r.id],
    queryFn: async ({ signal }) => {
      const { source, sourceId } = r.credit;
      if (!sourceId) return r;
      return (await get<{ route: LibraryRoute }>(`${source}/route/${encodeURIComponent(sourceId)}`, signal)).route;
    },
    staleTime: 24 * HOUR,
  });

/** One at hand with its whole line: it isn't asked for, as others may not see it (one's own, or a reported one). */
export const haveWholeRoute = (r: LibraryRoute) => queryClient.setQueryData(wholeRouteQuery(r).queryKey, r);

/** The whole route, to open; the thinned one the map has when that can't be had, unless it is only a part. */
const getWholeRoute = (r: LibraryRoute): Promise<LibraryRoute> =>
  queryClient.fetchQuery(wholeRouteQuery(r)).catch((e) => {
    if (r.partial) throw e;
    return r;
  });

/** For the card of a route just opened. Asked again each time it opens: the answer may have been the thinned one. */
export const openRouteQuery = (r?: LibraryRoute) =>
  queryOptions({ queryKey: ['routes', 'open', r?.id], queryFn: r ? () => getWholeRoute(r) : skipToken });
