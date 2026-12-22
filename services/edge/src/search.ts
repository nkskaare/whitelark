// Place search (docs/PLAN-search.md): `/api/search/<country>/<text>` asks that country's live place-name APIs
// (`placeSources` in @whitelark/core's source registry; the adapters in @whitelark/adapters) and answers their places,
// unranked: the app ranks. The Worker's only work for upstreams outside our stack, kept apart here: no bucket, and
// nothing else depends on it. Cloudflare's cache (worker.ts) keeps an answer a day; nothing retries.
import { PlaceSearchError, placeSearches } from '@whitelark/adapters';
import { mergePlaces, placeSources } from '@whitelark/core';
import { Hono } from 'hono';
import { error, type App } from './http';

const DAY = 'public, max-age=86400';
/** An answer that lacks one of the country's sources, which failed: asked again soon. */
const PARTIAL = 'public, max-age=60';
/** An upstream that hasn't answered by then is given up on: the app shows the other countries. */
const TIMEOUT_MS = 3000;
const MIN = 2,
  MAX = 100;

/** The text as the cache and the upstream see it: trimmed, one space between words, lower case. */
export const searchText = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

/** The route under /api/search (worker.ts mounts it). */
export const search = new Hono<App>().get('/:region{[a-z]{2}}/:text', async (c) => {
  const region = c.req.param('region'),
    ids = placeSources(region);
  if (!ids.length) return error(404, 'no place names for this region');
  const text = searchText(c.req.param('text'));
  if (text.length < MIN || text.length > MAX) return error(400, `a name of ${MIN} to ${MAX} letters`);
  // geo.admin.ch asks for the application's name and a contact; each self-hosted stack names its own.
  const userAgent = `Whitelark (${c.env.SEARCH_CONTACT || 'https://whitelark.app'})`;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const answers = await Promise.allSettled(placeSearches({ userAgent }, ids).map((s) => s.search({ text, signal })));
    // A country may have several sources (Italy, and South Tyrol's own): one that fails doesn't hide the others.
    const lists = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : [])),
      failed = answers.flatMap((a) => (a.status === 'rejected' ? [a.reason] : []));
    if (!lists.length) throw failed[0];
    for (const e of failed) console.error('search', region, 'one source failed', e);
    return Response.json(
      { region, places: mergePlaces(lists) },
      { headers: { 'Cache-Control': failed.length ? PARTIAL : DAY } },
    );
  } catch (e) {
    if (e instanceof PlaceSearchError && e.status === 429) {
      const busy = error(503, 'the place-name service is busy');
      busy.headers.set('Retry-After', '60');
      return busy;
    }
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
      return error(504, 'the place-name service did not answer in time');
    console.error('search', region, e);
    return error(502, 'the place-name service failed');
  }
});
