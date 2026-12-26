// Closed areas (closed.ts): a square asked of the source, kept a day; nothing asked elsewhere; failures not kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp } from '../src/worker';

const app = makeApp(() => {
  throw new Error('closed areas read no bucket');
});
const FOKSTUMYRA = '/api/closed/norway-closed/11/1076/569';

async function asked(path: string, answer: () => Response = () => Response.json({ features: [] })) {
  const real = globalThis.fetch,
    seen: Request[] = [];
  globalThis.fetch = async (input, init) => {
    seen.push(new Request(input, init));
    return answer();
  };
  try {
    return { res: await app.request(path, {}, { SEARCH_CONTACT: 'me@example.org' }), seen };
  } finally {
    globalThis.fetch = real;
  }
}

test('a square: asked with our contact, kept a day', async () => {
  const { res, seen } = await asked(FOKSTUMYRA);
  assert.deepEqual([res.status, res.headers.get('Cache-Control')], [200, 'public, max-age=86400']);
  assert.deepEqual(await res.json(), { areas: [], ways: [] });
  assert.equal(seen[0].headers.get('User-Agent'), 'Whitelark (me@example.org)');
});

test('other sources and places off the map are refused; outside the country nothing is asked', async () => {
  for (const p of [
    '/api/closed/norway-cycling/11/1076/569',
    '/api/closed/norway-closed/11/2048/1',
    '/api/closed/x/11/1/1',
  ]) {
    const { res, seen } = await asked(p);
    assert.deepEqual([res.status, seen.length], [404, 0], p);
  }
  const { res, seen } = await asked('/api/closed/swiss-closed/11/1076/569');
  assert.deepEqual([await res.json(), seen.length], [{ areas: [], ways: [] }, 0]);
});

test('a source that fails: 502, or 503 when it is busy, not kept', async () => {
  for (const [status, ours] of [
    [500, 502],
    [429, 503],
  ]) {
    const { res } = await asked(FOKSTUMYRA, () => new Response('', { status }));
    assert.deepEqual([res.status, res.headers.get('Cache-Control')], [ours, 'no-store']);
  }
});
