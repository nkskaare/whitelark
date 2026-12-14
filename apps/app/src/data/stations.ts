// Weather stations from the conditions service: the list (daily), the latest values (every few minutes), all stations
// at one past hour (the map at the slider's time), and one station's hours (the station card). The list and the latest
// values are kept in the Cache API, so the last copy shows offline.
import type { Station, StationLatest, StationSeries, StationValues } from '@whitelark/core';
import { CONDITIONS_API } from './conditions';

const CACHE = 'whitelark-stations-v1';

async function getJson<T>(path: string, keep: boolean): Promise<T | undefined> {
  const url = `${CONDITIONS_API}/stations${path}`;
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    if (keep) await (await caches.open(CACHE)).put(url, res.clone());
    return (await res.json()) as T;
  } catch {
    if (!keep) return undefined;
    const hit = await (await caches.open(CACHE)).match(url);
    return hit ? ((await hit.json()) as T) : undefined;
  }
}

export const getStations = () => getJson<{ builtAt: string; stations: Station[] }>('', true);
export const getStationsLatest = () => getJson<StationLatest>('/latest', true);

const atCache = new Map<number, Promise<Record<string, StationValues> | undefined>>();
/** Every station's values in the hour ending at `t` (asked for once per hour in this session). */
export function getStationsAt(t: number) {
  if (!atCache.has(t)) {
    atCache.set(t, getJson<{ values: Record<string, StationValues> }>(`/at/${new Date(t).toISOString()}`, false).then((r) => r?.values));
    if (atCache.size > 72) atCache.delete(atCache.keys().next().value!);
  }
  return atCache.get(t)!;
}

export const getStationSeries = (id: string, hours: number) =>
  getJson<StationSeries>(`/${encodeURIComponent(id)}?hours=${Math.round(hours)}`, false);
