// Ready-made routes (docs/PLAN-routes.md): `/api/routes/<source>/11/<x>/<y>` answers the routes in one map square,
// thinned for drawing, and `/api/routes/<source>/route/<id>` one whole route. Each source is asked live through its
// adapter: the providers' (`routeSources` in @whitelark/adapters), and that for the routes people share, in our own
// database (sharedRoutes.ts). The squares are fixed, so everyone's requests meet in Cloudflare's cache (worker.ts).
// Nothing retries.
import { routeSources } from '@whitelark/adapters';
import {
  mercatorBox,
  routesKeptS,
  routeSourcesIn,
  ROUTE_ZOOM,
  SHARED_SOURCE,
  sourceInfo,
  thinForMap,
  type RouteSource,
} from '@whitelark/core';
import { Hono, type Context } from 'hono';
import { aboutSharing } from './accounts';
import { error, type App } from './http';
import { answer, failed, inTime, userAgent } from './live';
import { SharedRoutes } from './sharedRoutes';

/** The source with this id, or undefined when it is not one of routes. */
function source(c: Context<App>): RouteSource | undefined {
  const id = c.req.param('source') ?? '',
    { origin, search } = new URL(c.req.url);
  // Anything after a ? would be the same answer, kept once more.
  if (search) return undefined;
  if (id === SHARED_SOURCE)
    return c.env.ACCOUNTS || c.env.ACCOUNTS_ORIGIN ? new SharedRoutes(c.env, origin) : undefined;
  if (!sourceInfo(id)?.ports.includes('routes')) return undefined;
  return routeSources({ userAgent: userAgent(c) }, [id])[0];
}

/** The routes under /api/routes (worker.ts mounts them). */
export const routes = new Hono<App>()
  .get(`/${SHARED_SOURCE}`, (c) => aboutSharing(c.req.url, c.env))
  .get(`/${SHARED_SOURCE}/person/:id`, (c) =>
    new URL(c.req.url).search ? error(404, 'no such person') : aboutSharing(c.req.url, c.env),
  )
  .get(`/:source/${ROUTE_ZOOM}/:x{[0-9]+}/:y{[0-9]+}`, async (c) => {
    const s = source(c),
      x = Number(c.req.param('x')),
      y = Number(c.req.param('y')),
      n = 2 ** ROUTE_ZOOM;
    if (!s || x >= n || y >= n) return error(404, 'no such routes');
    const box = mercatorBox(ROUTE_ZOOM, x, y);
    // Outside the source's area there is nothing to ask for. People share anywhere.
    const info = sourceInfo(s.id);
    if (info && !routeSourcesIn(box, info.activities ?? []).includes(info)) return answer({ routes: [] });
    try {
      const found = await s.inBox({ box, signal: inTime() });
      return answer({ routes: found.map(thinForMap) }, routesKeptS(s.id));
    } catch (e) {
      return failed(c, 'route', e);
    }
  })
  .get('/:source/route/:id', async (c) => {
    const s = source(c);
    if (!s) return error(404, 'no such routes');
    try {
      const route = await s.byId({ id: c.req.param('id'), signal: inTime() });
      return route ? answer({ route }, routesKeptS(s.id)) : error(404, 'no such route');
    } catch (e) {
      return failed(c, 'route', e);
    }
  });
