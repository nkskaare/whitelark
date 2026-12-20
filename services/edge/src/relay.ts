// Providers' tiles passed on (`/api/relay/<name>/{z}/{x}/{y}`) where the app can't read them itself: IGMI's map of Italy
// sends no CORS header. Only the providers the maps name (`relays()` in @whitelark/core), each at the address the
// catalog gives; Cloudflare's cache in front (worker.ts). Maps rarely change, so a tile is kept 30 days: each is asked
// of the provider about once a month per data centre, which keeps our load on them small.
import { relays as namedRelays, upstreamTileUrl, type RelayTiles } from '@whitelark/core';
import { Hono } from 'hono';
import { error, send, type App } from './http';

const MONTH = 'public, max-age=2592000',
  DAY = 'public, max-age=86400';
const RELAYS = namedRelays();

/** How the Worker asks the provider: `fetch`, or the tests' own. */
export type Upstream = (address: string) => Promise<Response>;

/** The route under /api/relay (worker.ts mounts it). */
export const relay = (upstream: Upstream) =>
  new Hono<App>().get('/:name{[a-z0-9-]+}/:z{\\d{1,2}}/:x{\\d{1,7}}/:y{\\d{1,7}}', async (c) => {
    const { name } = c.req.param(),
      set = RELAYS.get(name);
    if (!set) return c.notFound();
    return tile(upstream, set, +c.req.param('z'), +c.req.param('x'), +c.req.param('y'));
  });

const none = () =>
  send(new TextEncoder().encode('No tile here'), { gzip: false, cache: DAY, type: 'text/plain', status: 404 });

async function tile(upstream: Upstream, set: RelayTiles, z: number, x: number, y: number): Promise<Response> {
  if (z < (set.minzoom ?? 0) || z > set.maxzoom || x >= 2 ** z || y >= 2 ** z) return none();
  const res = await upstream(upstreamTileUrl(set, z, x, y)).catch(() => undefined);
  if (!res) return error(502, 'the map provider did not answer');
  if (res.status === 404) return none();
  const type = res.headers.get('Content-Type') ?? '';
  // Not a tile (an error page served as 200, a rate limit): not kept, so the next request asks again.
  if (!res.ok || !type.startsWith('image/')) return error(502, `the map provider answered ${res.status}`);
  return send(await res.arrayBuffer(), { gzip: false, cache: MONTH, type });
}
