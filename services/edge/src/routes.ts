// Ready-made routes (docs/PLAN-routes.md): `/api/routes/<source>/11/<x>/<y>` answers the routes in one map square,
// thinned for drawing, and `/api/routes/<source>/route/<id>` one whole route. Each source is asked live through its
// adapter (`routeSources` in @whitelark/adapters); the squares are fixed, so everyone's requests meet in Cloudflare's
// cache (worker.ts). Nothing retries. Those people share are the accounts Worker's: `/api/routes/user/…` (accounts.ts).
import { LiveSourceError, routeSources } from '@whitelark/adapters';
import { mercatorBox, routeSourcesIn, ROUTE_ZOOM, sourceInfo, thinForMap } from '@whitelark/core';
import { Hono, type Context } from 'hono';
import { sharedRoutes } from './accounts';
import { error, type App } from './http';
import { fail } from './log';

const DAY = 'public, max-age=86400';
/** An upstream that hasn't answered by then is given up on. Long: the foot trails of central Oslo take 26 seconds, once a day. */
const TIMEOUT_MS = 45_000;

/** The source with this id, or undefined when it is not one of routes. */
function source(c: Context<App>) {
  const id = c.req.param('source') ?? '';
  if (!sourceInfo(id)?.ports.includes('routes')) return undefined;
  const userAgent = `Whitelark (${c.env.SEARCH_CONTACT || 'https://whitelark.app'})`;
  return routeSources({ userAgent }, [id])[0];
}

const answer = (body: unknown) => Response.json(body, { headers: { 'Cache-Control': DAY } });

/** What went wrong upstream, in our answer: busy, too slow, or failed. None is kept. */
function failed(c: Context<App>, e: unknown) {
  const source = c.req.param('source');
  if (e instanceof LiveSourceError && e.status === 429) {
    const busy = fail(c, 'warn', 503, 'the route service is busy', { source, err: e });
    busy.headers.set('Retry-After', '60');
    return busy;
  }
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
    return fail(c, 'warn', 504, 'the route service did not answer in time', { source });
  return fail(c, 'error', 502, 'the route service failed', { source, err: e });
}

/** The routes under /api/routes (worker.ts mounts them). */
export const routes = new Hono<App>()
  .get('/user/*', (c) => sharedRoutes(c.req.url, c.env))
  .get(`/:source/${ROUTE_ZOOM}/:x{[0-9]+}/:y{[0-9]+}`, async (c) => {
    const s = source(c),
      x = Number(c.req.param('x')),
      y = Number(c.req.param('y')),
      n = 2 ** ROUTE_ZOOM;
    if (!s || x >= n || y >= n) return error(404, 'no such routes');
    const box = mercatorBox(ROUTE_ZOOM, x, y);
    // Outside the source's area there is nothing to ask for.
    const info = sourceInfo(s.id)!;
    if (!routeSourcesIn(box, info.activities ?? []).includes(info)) return answer({ routes: [] });
    try {
      const found = await s.inBox({ box, signal: AbortSignal.timeout(TIMEOUT_MS) });
      return answer({ routes: found.map(thinForMap) });
    } catch (e) {
      return failed(c, e);
    }
  })
  .get('/:source/route/:id', async (c) => {
    const s = source(c);
    if (!s) return error(404, 'no such routes');
    try {
      const route = await s.byId({ id: c.req.param('id'), signal: AbortSignal.timeout(TIMEOUT_MS) });
      return route ? answer({ route }) : error(404, 'no such route');
    } catch (e) {
      return failed(c, e);
    }
  });
