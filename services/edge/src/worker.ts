// Cloudflare's entry point (README.md); locally the same script runs in Wrangler's runtime (infra/docker-compose.yml,
// `worker`). The web app's files never come here: Cloudflare serves them itself. This answers /api/* from the bucket
// (bucket.ts, over the S3 API), with Cloudflare's cache in front: the conditions (conditions.ts) and our prebuilt map
// tiles (tilesets.ts).
import { S3Bucket, type S3Env } from './bucket';
import { handle } from './conditions';
import { handleTileset } from './tilesets';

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
    // The address alone is the cache's key: our answers don't depend on the query or the headers.
    const key = new Request(url.origin + url.pathname), cache = caches.default;
    const hit = await cache.match(key).catch(() => undefined); // a cache in trouble: read the bucket
    if (hit) {
      return send(hit.body, { gzip: hit.headers.get(PACKED) === '1', cache: hit.headers.get('Cache-Control')!, type: hit.headers.get(TYPE) ?? undefined, status: hit.status });
    }
    try {
      bucket ??= new S3Bucket(env);
      const a = url.pathname.startsWith('/api/tilesets/') ? await handleTileset(url.pathname, bucket) : await handle(url.pathname, bucket);
      if (!a) return error(404, 'not served here');
      // In the cache as plain bytes, with no Content-Encoding: with one, a cached answer is packed a second time on
      // its way out (seen in Wrangler's local runtime).
      ctx.waitUntil(cache.put(key, new Response(a.body, {
        status: a.status ?? 200,
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': a.cache, [PACKED]: a.gzip ? '1' : '0', ...(a.type ? { [TYPE]: a.type } : {}) },
      })));
      return send(a.body, a);
    } catch (e) {
      console.error(url.pathname, e);
      return error(500, 'could not read the data');
    }
  },
} satisfies ExportedHandler<S3Env>;

/** Packed bytes go out as they are ('manual') and the browser unpacks them. */
const send = (body: BodyInit | null, a: { gzip: boolean; cache: string; type?: string; status?: number }) => new Response(body, {
  status: a.status ?? 200,
  headers: { ...CORS, 'Content-Type': a.type ?? 'application/json', 'Cache-Control': a.cache, ...(a.gzip ? { 'Content-Encoding': 'gzip' } : {}) },
  encodeBody: a.gzip ? 'manual' : 'automatic',
});

const error = (status: number, message: string) =>
  Response.json({ error: message }, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } });
