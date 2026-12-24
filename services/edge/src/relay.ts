// Providers' tiles passed on (`/api/relay/<name>/{z}/{x}/{y}`) where the app can't read them itself: IGMI's map of Italy
// sends no CORS header, and a map behind a key must keep its key here. Only the providers the maps name (`relays()` in
// @whitelark/core), each at the address its map gives, the maps made with the Worker's `MAP_KEY_<NAME>` secrets
// (`mapKeys`); Cloudflare's cache in front (worker.ts), keyed by our own address, so a key never shows in it. Maps rarely change, so a tile is kept 30 days: each is asked
// of the provider about once a month per data centre, which keeps our load on them small.
import { createMaps, relays as namedRelays, upstreamTileUrl, type MapKeys, type RelayTiles } from '@whitelark/core';
import { Hono, type Context } from 'hono';
import { send, type App, type Env } from './http';
import { fail } from './log';

const MONTH = 'public, max-age=2592000',
  DAY = 'public, max-age=86400';
/** The Worker's map keys: each `MAP_KEY_<NAME>` secret as `<name>` (lower case), what a map's constructor reads. */
export function mapKeys(env: Env): MapKeys {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env ?? {}))
    if (k.startsWith('MAP_KEY_') && typeof v === 'string' && v) out[k.slice(8).toLowerCase()] = v;
  return out;
}

/** The relays, once per set of settings (a Worker instance keeps its env). */
const known = new WeakMap<object, Map<string, RelayTiles>>();
function relaysFor(env: Env | undefined): Map<string, RelayTiles> {
  const key = env ?? known;
  let r = known.get(key);
  if (!r) known.set(key, (r = namedRelays(createMaps(env ? mapKeys(env) : {}))));
  return r;
}

/** How the Worker asks the provider: `fetch`, or the tests' own. */
export type Upstream = (address: string) => Promise<Response>;

/** The route under /api/relay (worker.ts mounts it). */
export const relay = (upstream: Upstream) =>
  new Hono<App>().get('/:name{[a-z0-9-]+}/:z{\\d{1,2}}/:x{\\d{1,7}}/:y{\\d{1,7}}', async (c) => {
    const { name } = c.req.param(),
      set = relaysFor(c.env).get(name);
    if (!set) return c.notFound();
    return tile(c, upstream, set, +c.req.param('z'), +c.req.param('x'), +c.req.param('y'));
  });

const none = () =>
  send(new TextEncoder().encode('No tile here'), { gzip: false, cache: DAY, type: 'text/plain', status: 404 });

async function tile(
  c: Context<App>,
  upstream: Upstream,
  set: RelayTiles,
  z: number,
  x: number,
  y: number,
): Promise<Response> {
  if (z < (set.minzoom ?? 0) || z > set.maxzoom || x >= 2 ** z || y >= 2 ** z) return none();
  const source = c.req.param('name');
  let res: Response;
  try {
    res = await upstream(upstreamTileUrl(set, z, x, y));
  } catch (err) {
    return fail(c, 'warn', 502, 'the map provider did not answer', { source, err });
  }
  if (res.status === 404) return none();
  const type = res.headers.get('Content-Type') ?? '';
  // Not a tile (an error page served as 200, a rate limit): not kept, so the next request asks again.
  if (!res.ok || !type.startsWith('image/'))
    return fail(c, 'warn', 502, `the map provider answered ${res.status}`, { source });
  return send(await res.arrayBuffer(), { gzip: false, cache: MONTH, type });
}
