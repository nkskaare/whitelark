// Weather stations from the conditions service: the list (daily), the latest values (every few minutes), all stations
// at one past hour (the map at the slider's time), and one station's hours (the station card). The list and the latest
// values are kept in the Cache API, so the last copy shows offline.
import type { Station, StationLatest, StationSeries, StationValues } from '@whitelark/core';
import { queryOptions } from '@tanstack/react-query';
import { CONDITIONS_API } from './conditions';
import { queryClient } from './query';
import { requestFailed } from '../log/log';

const CACHE = 'whitelark-stations-v1';

async function getJson<T>(path: string, keep: boolean): Promise<T | undefined> {
  const url = `${CONDITIONS_API}/stations${path}`;
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    if (keep) await (await caches.open(CACHE)).put(url, res.clone());
    return (await res.json()) as T;
  } catch (err) {
    requestFailed('stations did not load', { err });
    if (!keep) return undefined;
    const hit = await (await caches.open(CACHE)).match(url);
    return hit ? ((await hit.json()) as T) : undefined;
  }
}

/** The answer, or a thrown error so the last answer the app holds stays (offline, or the service down). */
const must = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new Error(`no ${what}`);
  return v;
};
const FIVE_MIN = 5 * 60e3;

/** The stations: asked for again every 5 minutes while the app is in front. */
export const stationsQuery = queryOptions({
  queryKey: ['stations'],
  queryFn: async () => must(await getJson<{ builtAt: string; stations: Station[] }>('', true), 'stations'),
  refetchInterval: FIVE_MIN,
  // The same stations (as many as before): the list held stays, so the map points aren't remade.
  structuralSharing: (old: unknown, next: unknown) =>
    (old as { stations: Station[] } | undefined)?.stations.length === (next as { stations: Station[] }).stations.length
      ? old
      : next,
});

/** Each station's latest values: every 5 minutes while the app is in front. */
export const stationsLatestQuery = queryOptions({
  queryKey: ['stations', 'latest'],
  queryFn: async () => must(await getJson<StationLatest>('/latest', true), 'latest values'),
  refetchInterval: FIVE_MIN,
});

/**
 * Every station's values in the hour ending at `t`. Past hours don't change: asked for once per hour (the session's
 * last 72 hours are kept). Null when the service has none.
 */
const hourQuery = (t: number) =>
  queryOptions({
    queryKey: ['stations', 'hour', t],
    queryFn: async () =>
      (await getJson<{ values: Record<string, StationValues> }>(`/at/${new Date(t).toISOString()}`, false))?.values ??
      null,
    staleTime: Infinity,
    gcTime: 72 * 3600e3,
  });
export const getStationsAt = (t: number) => queryClient.fetchQuery(hourQuery(t));

/** One station's hours up to now. */
export const stationSeriesQuery = (id: string, hours: number, nowH: number) =>
  queryOptions({
    queryKey: ['stations', 'series', id, Math.round(hours), nowH],
    queryFn: async () =>
      must(
        await getJson<StationSeries>(`/${encodeURIComponent(id)}?hours=${Math.round(hours)}`, false),
        'station series',
      ),
  });
