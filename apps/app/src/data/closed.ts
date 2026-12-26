// Closed areas (docs/PLAN-sharing.md) from our Worker, `/api/closed/<source>/…`: a query per map square a line goes
// through, kept in the query's memory only.
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import {
  joinClosed,
  mercatorBox,
  routeSquares,
  ROUTE_ZOOM,
  sourcesInBox,
  type ClosedAnswer,
  type LatLon,
} from '@whitelark/core';
import { useMemo } from 'react';
import { DATA_BASE } from './base';

const DAY = 24 * 3600e3;

const together = (all: UseQueryResult<ClosedAnswer>[]) => ({
  found: joinClosed(all.flatMap((q) => q.data ?? [])),
  failed: all.some((q) => q.isError),
});

/** The closed areas near a line. `failed`: some of it could not be asked about. */
export function useClosedNear(line?: LatLon[]) {
  const squares = useMemo(
    () =>
      routeSquares(line ?? []).flatMap(([x, y]) =>
        sourcesInBox('closed', mercatorBox(ROUTE_ZOOM, x, y)).map((s) => `${s.id}/${ROUTE_ZOOM}/${x}/${y}`),
      ),
    [line],
  );
  return useQueries({
    queries: squares.map((path) => ({
      queryKey: ['closed', path],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const res = await fetch(`${DATA_BASE}/api/closed/${path}`, { signal });
        if (!res.ok) throw new Error(`closed areas: ${res.status}`);
        return (await res.json()) as ClosedAnswer;
      },
      staleTime: DAY,
    })),
    combine: together,
  });
}
