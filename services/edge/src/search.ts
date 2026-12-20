// Place search (docs/PLAN-search.md): `/api/search/<region>/<text>` asks that region's live place-name APIs
// (`prefer.places` in @whitelark/core's source registry; the adapters in @whitelark/adapters) and answers their places,
// unranked: the app ranks. The Worker's only work for upstreams outside our stack, kept apart here: no bucket, and
// nothing else depends on it. Cloudflare's cache (worker.ts) keeps an answer a day; nothing retries.
import { PlaceSearchError, placeSearches } from '@whitelark/adapters';
import { mergePlaces, regionById } from '@whitelark/core';
import { Hono } from 'hono';
import { error, type App } from './http';

const DAY = 'public, max-age=86400';
/** An upstream that hasn't answered by then is given up on: the app shows the other countries. */
const TIMEOUT_MS = 3000;
const MIN = 2,
  MAX = 100;

/** The text as the cache and the upstream see it: trimmed, one space between words, lower case. */
export const searchText = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

/** The route under /api/search (worker.ts mounts it). */
export const search = new Hono<App>().get('/:region{[a-z]{2}}/:text', async (c) => {
  const region = regionById(c.req.param('region')),
    ids = region?.prefer.places;
  if (!region || !ids?.length) return error(404, 'no place names for this region');
  const text = searchText(c.req.param('text'));
  if (text.length < MIN || text.length > MAX) return error(400, `a name of ${MIN} to ${MAX} letters`);
  // geo.admin.ch asks for the application's name and a contact; each self-hosted stack names its own.
  const userAgent = `Whitelark (${c.env.SEARCH_CONTACT || 'https://whitelark.app'})`;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const lists = await Promise.all(placeSearches({ userAgent }, ids).map((s) => s.search({ text, signal })));
    return Response.json({ region: region.id, places: mergePlaces(lists) }, { headers: { 'Cache-Control': DAY } });
  } catch (e) {
    if (e instanceof PlaceSearchError && e.status === 429) {
      const busy = error(503, 'the place-name service is busy');
      busy.headers.set('Retry-After', '60');
      return busy;
    }
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
      return error(504, 'the place-name service did not answer in time');
    console.error('search', region.id, e);
    return error(502, 'the place-name service failed');
  }
});
