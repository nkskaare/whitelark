// Providers' tiles passed on (relay.ts), through the Worker's routes, with the provider played by the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Bucket } from '../src/bucket';
import type { Env } from '../src/http';
import { mapKeys } from '../src/relay';
import { makeApp } from '../src/worker';

const noBucket: Bucket = { get: async () => null };

/** The app over a provider that answers with `answer`; the addresses it was asked for land in `asked`. */
function app(answer: (address: string) => Response) {
  const asked: string[] = [];
  const a = makeApp(
    () => noBucket,
    () => undefined,
    async (address) => {
      asked.push(address);
      return answer(address);
    },
  );
  return { ask: (path: string) => a.request(`/api/relay/${path}`), asked };
}

const jpeg = () => new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'Content-Type': 'image/jpeg' } });

test("IGMI's tile, asked at IGMI's address, kept 30 days, open to any origin", async () => {
  const { ask, asked } = app(jpeg);
  const a = await ask('igmi/12/2183/1456');
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('Content-Type'), 'image/jpeg');
  assert.match(a.headers.get('Cache-Control')!, /max-age=2592000/);
  assert.equal(a.headers.get('Access-Control-Allow-Origin'), '*');
  assert.deepEqual(new Uint8Array(await a.arrayBuffer()), new Uint8Array([0xff, 0xd8, 0xff]));
  assert.deepEqual(asked, ['https://igmi.esercito.difesa.it/porta-magna/wmts/xyz/?iz=12&ix=2183&iy=1456&key=4243']);
});

test('outside its zooms: a 404 kept a day, the provider not asked', async () => {
  const { ask, asked } = app(jpeg);
  for (const path of ['igmi/17/0/0', 'igmi/1/0/0', 'igmi/3/9/0']) {
    const a = await ask(path);
    assert.equal(a.status, 404, path);
    assert.match(a.headers.get('Cache-Control')!, /max-age=86400/);
  }
  assert.deepEqual(asked, []);
});

test("a provider the maps don't name, or another path: not served here", async () => {
  const { ask, asked } = app(jpeg);
  for (const path of ['example/12/1/1', 'igmi/12/1', 'igmi/123/1/1']) {
    const a = await ask(path);
    assert.equal(a.status, 404, path);
    assert.equal(a.headers.get('Cache-Control'), 'no-store', path);
  }
  assert.deepEqual(asked, []);
});

test('the provider failing, or answering with no image: a 502 not kept; its 404 is passed on', async () => {
  for (const [answer, status] of [
    [() => new Response('busy', { status: 503 }), 502],
    [() => new Response('<html>sorry</html>', { headers: { 'Content-Type': 'text/html' } }), 502],
    [() => new Response('none', { status: 404 }), 404],
  ] as const) {
    const a = await app(answer).ask('igmi/12/2183/1456');
    assert.equal(a.status, status);
    if (status === 502) assert.equal(a.headers.get('Cache-Control'), 'no-store');
  }
  const down = makeApp(
    () => noBucket,
    () => undefined,
    () => Promise.reject(new Error('down')),
  );
  assert.equal((await down.request('/api/relay/igmi/12/2183/1456')).status, 502);
});

test('a Worker without a bucket still passes tiles on', async () => {
  const a = makeApp(
    () => {
      throw new Error('S3_ENDPOINT is not set');
    },
    () => undefined,
    async () => jpeg(),
  );
  assert.equal((await a.request('/api/relay/igmi/12/2183/1456')).status, 200);
});

test("the Worker's MAP_KEY_ secrets are the maps' keys, by name in lower case; nothing else is", () => {
  const env = { MAP_KEY_IGN: 'k1', MAP_KEY_EMPTY: '', S3_SECRET_ACCESS_KEY: 'not a map key', WIND_ORIGIN: 'x' };
  assert.deepEqual(mapKeys(env as unknown as Env), { ign: 'k1' });
});
