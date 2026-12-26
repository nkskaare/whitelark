// Cloudflare's entry point (README.md); locally the same script runs in Wrangler's runtime (infra/docker-compose.yml,
// `worker`). The web app's files never come here: Cloudflare serves them itself. This is the app's whole /api: the
// conditions (conditions.ts) and our prebuilt map tiles (tilesets.ts) from the bucket (bucket.ts, over the S3 API),
// with Cloudflare's cache in front; place search (search.ts), asking each country's place-name API, cached the same
// way; ready-made routes (routes.ts), asked of each source's live service, cached the same way; closed
// areas (closed.ts), likewise; providers' map tiles the app can't read itself (relay.ts), passed on and cached; the wind model, passed on
// to its own service where one is set (WIND_ORIGIN); and accounts, passed on to a Worker of their own (services/accounts).
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { passToAccounts } from './accounts';
import { S3Bucket, type Bucket } from './bucket';
import { closed } from './closed';
import { conditions } from './conditions';
import { error, send, type App, type Env } from './http';
import { fail, setLevel } from './log';
import { relay, type Upstream } from './relay';
import { routes } from './routes';
import { search } from './search';
import { tilesets } from './tilesets';

/** Marks a cached answer whose bytes are gzip, and its content type. */
const PACKED = 'X-Whitelark-Packed',
  TYPE = 'X-Whitelark-Type';

/** How the Worker asks a map provider for a relayed tile: a plain GET, named as an app (no user's details). */
const askProvider: Upstream = (address) =>
  fetch(address, { headers: { 'User-Agent': 'Whitelark map app (open source)' } });

/**
 * The app, over a bucket and a cache: on Cloudflare the S3 bucket and `caches.default`; the tests pass their own.
 * Without a cache every request reads the bucket.
 */
export function makeApp(
  bucketFor: (env: Env) => Bucket,
  cacheFor: () => Cache | undefined = () => undefined,
  upstream: Upstream = askProvider,
) {
  /** Cloudflare's cache: the address is the key (our answers don't depend on the headers). */
  const cached: MiddlewareHandler<App> = async (c, next) => {
    const cache = cacheFor(),
      url = new URL(c.req.url),
      key = new Request(url.origin + url.pathname + url.search);
    const hit = await cache?.match(key).catch(() => undefined); // a cache in trouble: read the bucket
    if (hit) {
      return send(hit.body, {
        gzip: hit.headers.get(PACKED) === '1',
        cache: hit.headers.get('Cache-Control')!,
        type: hit.headers.get(TYPE) ?? undefined,
        status: hit.status,
      });
    }
    await next();
    const res = c.res,
      kept = res.headers.get('Cache-Control') ?? 'no-store';
    // In the cache as plain bytes, with no Content-Encoding: with one, a cached answer is packed a second time on its
    // way out (seen in Wrangler's local runtime).
    if (cache && !kept.includes('no-store'))
      c.executionCtx.waitUntil(
        cache.put(
          key,
          new Response(res.clone().body, {
            status: res.status,
            headers: {
              'Content-Type': 'application/octet-stream',
              'Cache-Control': kept,
              [PACKED]: res.headers.get('Content-Encoding') === 'gzip' ? '1' : '0',
              [TYPE]: res.headers.get('Content-Type') ?? 'application/json',
            },
          }),
        ),
      );
  };

  /** The bucket, for the routes that read it (not the relay: a Worker without a bucket still passes tiles on). */
  const withBucket: MiddlewareHandler<App> = async (c, next) => {
    c.set('bucket', bucketFor(c.env));
    await next();
  };

  return (
    new Hono<App>()
      .use(async (c, next) => {
        setLevel(c.env?.LOG_LEVEL);
        await next();
      })
      // Before the rest: the accounts Worker has CORS and methods of its own, and its answers are never cached.
      .all('/api/account/*', (c) => passToAccounts(c.req.raw, c.env))
      .use(cors({ origin: '*', allowMethods: ['GET', 'HEAD'], allowHeaders: ['Content-Type'] }))
      .use(async (c, next) => (c.req.method === 'GET' || c.req.method === 'HEAD' ? next() : error(405, 'read only')))
      .get('/api/wind', wind)
      .use('/api/conditions/*', cached, withBucket)
      .use('/api/tilesets/*', cached, withBucket)
      .use('/api/search/*', cached)
      .use('/api/routes/*', cached)
      .use('/api/closed/*', cached)
      .use('/api/relay/*', cached)
      .route('/api/conditions', conditions)
      .route('/api/tilesets', tilesets)
      .route('/api/search', search)
      .route('/api/routes', routes)
      .route('/api/closed', closed)
      .route('/api/relay', relay(upstream))
      .notFound(() => error(404, 'not served here'))
      .onError((err, c) => fail(c, 'error', 500, 'could not read the data', { err }))
  );
}

/** One client per Worker instance: its settings don't change while it runs. */
let bucket: S3Bucket | undefined;

export default makeApp(
  (env) => (bucket ??= new S3Bucket(env)),
  () => caches.default,
) satisfies ExportedHandler<Env>;

/** The wind model, from its own service (services/wind): solved per request, never cached here. */
async function wind(c: Context<App>): Promise<Response> {
  const origin = c.env.WIND_ORIGIN;
  if (!origin) return error(404, 'no wind model here');
  let res: Response;
  try {
    res = await fetch(`${origin.replace(/\/$/, '')}/wind${new URL(c.req.url).search}`);
  } catch (err) {
    return fail(c, 'error', 502, 'the wind service did not answer', { err });
  }
  return new Response(res.body, {
    status: res.status,
    headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' },
  });
}
