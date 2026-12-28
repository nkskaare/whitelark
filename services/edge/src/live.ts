// What the endpoints that ask a live source have in common: how long an answer is kept, how long to wait for one, and
// what we answer when it fails.
import { LiveSourceError } from '@whitelark/adapters';
import type { Context } from 'hono';
import type { App } from './http';
import { fail } from './log';

/** An upstream that hasn't answered by then is given up on. Long: the foot trails of central Oslo take 26 seconds, once a day. */
const TIMEOUT_MS = 45_000;
export const inTime = () => AbortSignal.timeout(TIMEOUT_MS);

/** Who asks, with a contact. */
export const userAgent = (c: Context<App>) => `Whitelark (${c.env.SEARCH_CONTACT || 'https://whitelark.app'})`;

/** An answer, kept a day; a shorter time (`keptS`, seconds) is shared out between our cache and the browser's. */
export const answer = (body: unknown, keptS = 86_400) => {
  const kept = keptS < 86_400 ? `max-age=${keptS / 5}, s-maxage=${(keptS * 4) / 5}` : `max-age=${keptS}`;
  return Response.json(body, { headers: { 'Cache-Control': `public, ${kept}` } });
};

/** What went wrong upstream, in our answer: busy, too slow, or failed. None is kept. `what`: the kind of service. */
export function failed(c: Context<App>, what: 'route' | 'closed areas', e: unknown) {
  const source = c.req.param('source');
  if (e instanceof LiveSourceError && e.status === 429) {
    const busy = fail(c, 'warn', 503, `the ${what} service is busy`, { source, err: e });
    busy.headers.set('Retry-After', '60');
    return busy;
  }
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
    return fail(c, 'warn', 504, `the ${what} service did not answer in time`, { source });
  return fail(c, 'error', 502, `the ${what} service failed`, { source, err: e });
}
