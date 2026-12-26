// Ready-made routes (docs/PLAN-routes.md): `/api/routes/<source>/11/<x>/<y>` answers the routes in one map square,
// thinned for drawing, and `/api/routes/<source>/route/<id>` one whole route. Each source is asked live through its
// adapter (`routeSources` in @whitelark/adapters); the squares are fixed, so everyone's requests meet in Cloudflare's
// cache (worker.ts). Nothing retries. Those people share are the accounts Worker's: `/api/routes/user/…` (accounts.ts).
import { routeSources } from '@whitelark/adapters';
import { mercatorBox, routeSourcesIn, ROUTE_ZOOM, sourceInfo, thinForMap } from '@whitelark/core';
import { Hono, type Context } from 'hono';
import { sharedRoutes } from './accounts';
import { error, type App } from './http';
import { answer, failed, inTime, userAgent } from './live';

/** The source with this id, or undefined when it is not one of routes. */
function source(c: Context<App>) {
  const id = c.req.param('source') ?? '';
  if (!sourceInfo(id)?.ports.includes('routes')) return undefined;
  return routeSources({ userAgent: userAgent(c) }, [id])[0];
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
      const found = await s.inBox({ box, signal: inTime() });
      return answer({ routes: found.map(thinForMap) });
    } catch (e) {
      return failed(c, 'route', e);
    }
  })
  .get('/:source/route/:id', async (c) => {
    const s = source(c);
    if (!s) return error(404, 'no such routes');
    try {
      const route = await s.byId({ id: c.req.param('id'), signal: inTime() });
      return route ? answer({ route }) : error(404, 'no such route');
    } catch (e) {
      return failed(c, 'route', e);
    }
  });
