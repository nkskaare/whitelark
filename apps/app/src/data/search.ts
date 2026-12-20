// Place search (docs/PLAN-search.md): each country's place names from our Worker (`/api/search/<region>/<text>`, which
// asks Kartverket or geo.admin.ch), one query per country, and the recent picks on this device. Ranking is in core
// (`rankPlaces`). Answers live only in the query's memory: search keeps nothing offline (decision 6).
import { queryOptions } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { REGIONS, regionAt, type LatLon, type Place, type PlaceKind } from '@whitelark/core';
import { DATA_BASE } from './base';

export const SEARCH_API = `${DATA_BASE}/api/search`;
const DAY = 24 * 3600_000;
/** The app gives up on a country after this; the Worker gives up on the upstream sooner (3 s). */
const TIMEOUT_MS = 5000;

/** The regions with a place-name source, the one at `near` first. */
export function searchRegions(near?: LatLon): string[] {
  const ids = REGIONS.filter((r) => r.prefer.places?.length).map((r) => r.id);
  const here = near && regionAt(near).id;
  return here && ids.includes(here) ? [here, ...ids.filter((id) => id !== here)] : ids;
}

/** The text as the Worker's cache sees it (`searchText` in services/edge): one answer for "Galdh" and "galdh ". */
export const searchKey = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

/** Why a country's names are missing: busy (429 upstream), or it failed or was too slow. */
export class SearchFailed extends Error {
  constructor(readonly busy: boolean) {
    super(busy ? 'busy' : 'failed');
  }
}

/** The query's own signal, and a timeout (AbortSignal.any is too new for some iPhones). */
function withTimeout(signal: AbortSignal, ms: number): AbortSignal {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), ms);
  const stop = () => {
    clearTimeout(t);
    c.abort();
  };
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  return c.signal;
}

export const searchQuery = (region: string, text: string) =>
  queryOptions({
    queryKey: ['search', region, text],
    queryFn: async ({ signal }): Promise<Place[]> => {
      const res = await fetch(`${SEARCH_API}/${region}/${encodeURIComponent(text)}`, {
        signal: withTimeout(signal, TIMEOUT_MS),
      }).catch(() => undefined);
      if (!res?.ok) throw new SearchFailed(res?.status === 503);
      return ((await res.json()) as { places: Place[] }).places;
    },
    staleTime: DAY,
    gcTime: 10 * 60_000,
  });

const onLine = (f: () => void) => {
  addEventListener('online', f);
  addEventListener('offline', f);
  return () => {
    removeEventListener('online', f);
    removeEventListener('offline', f);
  };
};
/** The browser thinks it has a connection (a hint: a failed request still says "did not load"). */
export const useOnline = () => useSyncExternalStore(onLine, () => navigator.onLine);

/** A picked result, kept to show before typing: enough to go there again. */
export type Recent = {
  id: string;
  name: string;
  at: LatLon;
  kind?: PlaceKind;
  sourceKind?: string;
  context?: string;
};

const RECENT_KEY = 'whitelark.search.recent',
  RECENT_MAX = 8;

export function loadRecent(): Recent[] {
  try {
    const r = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}

/** Puts `r` first, once, and keeps the last eight. */
export function addRecent(r: Recent): Recent[] {
  const list = [r, ...loadRecent().filter((x) => x.id !== r.id)].slice(0, RECENT_MAX);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  return list;
}

export function clearRecent() {
  localStorage.removeItem(RECENT_KEY);
}
