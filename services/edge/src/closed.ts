// Closed areas (docs/PLAN-sharing.md): `/api/closed/<source>/11/<x>/<y>` answers those that touch one map square, whole,
// and the ways that are open through them. Asked of the source live and cached by square, like the routes (routes.ts).
import { closedSources } from '@whitelark/adapters';
import { mercatorBox, ROUTE_ZOOM, sourceInfo, sourcesInBox } from '@whitelark/core';
import { Hono } from 'hono';
import { error, type App } from './http';
import { answer, failed, inTime, userAgent } from './live';

/** The routes under /api/closed (worker.ts mounts them). */
export const closed = new Hono<App>().get(`/:source/${ROUTE_ZOOM}/:x{[0-9]+}/:y{[0-9]+}`, async (c) => {
  const info = sourceInfo(c.req.param('source')),
    x = Number(c.req.param('x')),
    y = Number(c.req.param('y')),
    n = 2 ** ROUTE_ZOOM;
  if (!info?.ports.includes('closed') || x >= n || y >= n) return error(404, 'no such areas');
  const box = mercatorBox(ROUTE_ZOOM, x, y);
  // Outside the source's area there is nothing to ask for.
  if (!sourcesInBox('closed', box).includes(info)) return answer({ areas: [], ways: [] });
  try {
    const [source] = closedSources({ userAgent: userAgent(c) }, [info.id]);
    return answer(await source.inBox({ box, signal: inTime() }));
  } catch (e) {
    return failed(c, 'closed areas', e);
  }
});
