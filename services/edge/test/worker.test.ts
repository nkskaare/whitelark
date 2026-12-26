// What every route shares (worker.ts): CORS, the methods, the errors, Cloudflare's cache and the wind pass-through.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import type { Bucket } from '../src/bucket';
import { makeApp } from '../src/worker';

const core = new Uint8Array(gzipSync('{"core":1}'));
const reads: string[] = [];
const bucket: Bucket = {
  async get(key) {
    reads.push(key);
    if (key === 'core/no/broken/core.json.gz') throw new Error('the bucket is down');
    return key === 'core/no/t1/core.json.gz' ? { etag: 'e', arrayBuffer: async () => core.slice().buffer } : null;
  },
};

/** Cloudflare's cache, in memory, as `caches.default` answers. */
class MemoryCache {
  stored = new Map<string, Response>();
  async match(req: Request) {
    return this.stored.get(req.url)?.clone();
  }
  async put(req: Request, res: Response) {
    this.stored.set(req.url, new Response(await res.arrayBuffer(), res));
  }
}
/** waitUntil's work, to wait for in the test. */
const ctx = () => {
  const work: Promise<unknown>[] = [];
  return {
    work,
    waitUntil: (p: Promise<unknown>) => void work.push(p),
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext & { work: Promise<unknown>[] };
};
const CORE = '/api/conditions/core/no/t1/core.json.gz';

test('CORS on every answer, a preflight answered, and only GET and HEAD', async () => {
  const app = makeApp(() => bucket);
  assert.equal((await app.request(CORE)).headers.get('Access-Control-Allow-Origin'), '*');
  const pre = await app.request(CORE, {
    method: 'OPTIONS',
    headers: { Origin: 'https://x', 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Methods'), 'GET,HEAD');
  assert.equal(pre.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  const post = await app.request(CORE, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Access-Control-Allow-Origin'), '*');
  const head = await app.request(CORE, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('Content-Encoding'), 'gzip');
});

test('a bucket in trouble is a 500 that is not kept; a missing bucket setting too', async () => {
  for (const app of [
    makeApp(() => bucket),
    makeApp(() => {
      throw new Error('S3_ENDPOINT is not set');
    }),
  ]) {
    const res = await app.request('/api/conditions/core/no/broken/core.json.gz');
    assert.equal(res.status, 500);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await res.json(), { error: 'could not read the data' });
  }
});

test('the cache keeps the bytes plain with their marks, and a hit goes out as the first answer did', async () => {
  const cache = new MemoryCache(),
    app = makeApp(
      () => bucket,
      () => cache as unknown as Cache,
    );
  const first = ctx(),
    miss = await app.request(`${CORE}?a=1`, {}, {}, first);
  await Promise.all(first.work);
  const kept = cache.stored.get(`http://localhost${CORE}?a=1`)!;
  assert.equal(kept.headers.get('Content-Encoding'), null);
  assert.equal(kept.headers.get('X-Whitelark-Packed'), '1');
  assert.equal(kept.headers.get('X-Whitelark-Type'), 'application/json');
  reads.length = 0;
  const hit = await app.request(`${CORE}?a=1`, {}, {}, ctx());
  assert.deepEqual(reads, []);
  for (const k of ['Content-Type', 'Content-Encoding', 'Cache-Control', 'Access-Control-Allow-Origin'])
    assert.equal(hit.headers.get(k), miss.headers.get(k), k);
  assert.deepEqual(new Uint8Array(await hit.arrayBuffer()), core);
  // A 404 is not kept.
  const none = ctx();
  await app.request('/api/conditions/core/no/t9/core.json.gz', {}, {}, none);
  assert.equal(none.work.length, 0);
});

test('wind: a 404 without a wind service; with one, passed on and never kept', async () => {
  const app = makeApp(() => bucket);
  assert.equal((await app.request('/api/wind?lat=1', {}, {})).status, 404);
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string) =>
    Response.json({ asked: u }, { headers: { 'Cache-Control': 'max-age=99' } })) as typeof fetch;
  try {
    const res = await app.request('/api/wind?lat=1&lon=2', {}, { WIND_ORIGIN: 'http://wind:5200/' });
    assert.deepEqual(await res.json(), { asked: 'http://wind:5200/wind?lat=1&lon=2' });
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  } finally {
    globalThis.fetch = real;
  }
});

test('accounts go to their own Worker, past the cache, with who asks; without one, 404', async () => {
  const cache = new MemoryCache(),
    app = makeApp(
      () => bucket,
      () => cache as unknown as Cache,
    );
  const asked: Request[] = [];
  const ACCOUNTS = {
    fetch: async (req: Request) => {
      asked.push(req);
      return new Response('{}', { headers: { 'Set-Cookie': 's=1', 'Access-Control-Allow-Origin': 'https://app' } });
    },
  };
  const post = {
    method: 'POST',
    body: '{"a":1}',
    headers: { Cookie: 's=0', 'CF-Connecting-IP': '203.0.113.9', 'X-Whitelark-Sender': 'me' },
  };
  const res = await app.request('https://w/api/account/sign-out', post, { ACCOUNTS }, ctx());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Set-Cookie'), 's=1');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://app');
  assert.equal(asked[0]!.url, 'https://w/api/account/sign-out');
  assert.equal(asked[0]!.method, 'POST');
  assert.equal(asked[0]!.headers.get('Cookie'), 's=0');
  assert.equal(asked[0]!.headers.get('X-Whitelark-Sender'), '203.0.113.9'); // not the one the caller wrote
  assert.equal(await asked[0]!.text(), '{"a":1}');
  assert.equal(cache.stored.size, 0);
  assert.equal((await app.request('https://w/api/account/get-session', {}, {}, ctx())).status, 404);
});
