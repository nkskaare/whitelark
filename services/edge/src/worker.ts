// Cloudflare's entry point (README.md); locally the same script runs in Wrangler's runtime (infra/docker-compose.yml,
// `worker`). The web app's files never come here: Cloudflare serves them itself. This is the app's whole /api: the
// conditions (conditions.ts) and our prebuilt map tiles (tilesets.ts) from the bucket (bucket.ts, over the S3 API),
// with Cloudflare's cache in front; and the wind model, passed on to its own service where one is set (WIND_ORIGIN).
import { S3Bucket, type S3Env } from './bucket';
import { handle } from './conditions';
import { handleTileset } from './tilesets';

type Env = S3Env & { WIND_ORIGIN?: string };

/** One client per Worker instance: its settings don't change while it runs. */
let bucket: S3Bucket | undefined;

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Headers': 'Content-Type' };

/** Marks a cached answer whose bytes are gzip, and its content type. */
const PACKED = 'X-Whitelark-Packed', TYPE = 'X-Whitelark-Type';

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'GET' && req.method !== 'HEAD') return error(405, 'read only');
    if (url.pathname === '/api/wind') return wind(url, env.WIND_ORIGIN);
    // The address is the cache's key: our answers don't depend on the headers.
    const key = new Request(url.origin + url.pathname + url.search), cache = caches.default;
    const hit = await cache.match(key).catch(() => undefined); // a cache in trouble: read the bucket
    if (hit) {
      return send(hit.body, { gzip: hit.headers.get(PACKED) === '1', cache: hit.headers.get('Cache-Control')!, type: hit.headers.get(TYPE) ?? undefined, status: hit.status });
    }
    try {
      bucket ??= new S3Bucket(env);
      const a = url.pathname.startsWith('/api/tilesets/') ? await handleTileset(url.pathname, bucket) : await handle(url, bucket);
      if (!a) return error(404, 'not served here');
      // In the cache as plain bytes, with no Content-Encoding: with one, a cached answer is packed a second time on
      // its way out (seen in Wrangler's local runtime).
      if (!a.cache.includes('no-store')) ctx.waitUntil(cache.put(key, new Response(a.body, {
        status: a.status ?? 200,
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': a.cache, [PACKED]: a.gzip ? '1' : '0', ...(a.type ? { [TYPE]: a.type } : {}) },
      })));
      return send(a.body, a);
    } catch (e) {
      console.error(url.pathname, e);
      return error(500, 'could not read the data');
    }
  },
} satisfies ExportedHandler<Env>;

/** Packed bytes go out as they are ('manual') and the browser unpacks them. */
const send = (body: BodyInit | null, a: { gzip: boolean; cache: string; type?: string; status?: number }) => new Response(body, {
  status: a.status ?? 200,
  headers: { ...CORS, 'Content-Type': a.type ?? 'application/json', 'Cache-Control': a.cache, ...(a.gzip ? { 'Content-Encoding': 'gzip' } : {}) },
  encodeBody: a.gzip ? 'manual' : 'automatic',
});

const error = (status: number, message: string) =>
  Response.json({ error: message }, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } });

/** The wind model, from its own service (services/wind): solved per request, never cached here. */
async function wind(url: URL, origin?: string): Promise<Response> {
  if (!origin) return error(404, 'no wind model here');
  const res = await fetch(`${origin.replace(/\/$/, '')}/wind${url.search}`).catch(() => undefined);
  if (!res) return error(502, 'the wind service did not answer');
  return new Response(res.body, { status: res.status, headers: { ...CORS, 'Content-Type': res.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' } });
}
