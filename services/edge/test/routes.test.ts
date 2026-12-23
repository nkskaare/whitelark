// Ready-made routes (routes.ts): a square and one route asked of the source, answers kept a day, failures not kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp } from '../src/worker';

const app = makeApp(() => {
  throw new Error('routes read no bucket');
});
/** Davos. */
const SQUARE = '/api/routes/swiss-snow-routes/11/1080/722';
const feature = {
  id: 'abc',
  geometry: {
    type: 'LineString',
    coordinates: [
      [9.85, 46.76],
      [9.86, 46.76],
      [9.87, 46.76],
    ],
  },
  properties: { name: 'Von Teufi', target_name: 'Jakobshorn' },
};

async function asked(path: string, answer: () => Response | Promise<Response>, env = {}) {
  const real = globalThis.fetch,
    seen: Request[] = [];
  globalThis.fetch = async (input, init) => {
    seen.push(new Request(input, init));
    return answer();
  };
  try {
    return { res: await app.request(path, {}, env), seen };
  } finally {
    globalThis.fetch = real;
  }
}

test('a square: asked with our contact, thinned, kept a day', async () => {
  const { res, seen } = await asked(SQUARE, () => Response.json({ results: [feature] }), {
    SEARCH_CONTACT: 'me@example.org',
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=86400');
  assert.equal(seen[0].headers.get('User-Agent'), 'Whitelark (me@example.org)');
  const { routes } = (await res.json()) as { routes: { name: string; lines: unknown[][] }[] };
  assert.equal(routes[0].name, 'Jakobshorn: Von Teufi');
  assert.equal(routes[0].lines[0].length, 2, 'the point on the straight line is gone');
});

test('one whole route, with every point', async () => {
  const { res } = await asked('/api/routes/swiss-snow-routes/route/ski%3Aabc', () => Response.json({ feature }));
  const { route } = (await res.json()) as { route: { lines: unknown[][] } };
  assert.equal(route.lines[0].length, 3);
});

test('other sources, places off the map and other zooms are refused; outside the area nothing is asked', async () => {
  for (const p of [
    '/api/routes/geoadmin-names/11/1080/722',
    '/api/routes/toString/11/1080/722',
    '/api/routes/swiss-snow-routes/11/2048/1',
    '/api/routes/swiss-snow-routes/10/540/361',
  ]) {
    const { res, seen } = await asked(p, () => Response.json({}));
    assert.deepEqual([res.status, seen.length, res.headers.get('Cache-Control')], [404, 0, 'no-store'], p);
  }
  const { res, seen } = await asked('/api/routes/swiss-snow-routes/11/1071/581', () => Response.json({}));
  assert.deepEqual([await res.json(), seen.length], [{ routes: [] }, 0]);
});

test('busy, slow and broken: 503, 504, 502, none kept', async () => {
  for (const [answer, status] of [
    [() => new Response('', { status: 429 }), 503],
    [() => new Response('', { status: 500 }), 502],
    [() => Promise.reject(new DOMException('slow', 'TimeoutError')), 504],
  ] as const) {
    const { res } = await asked(SQUARE, answer);
    assert.equal(res.status, status);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
  }
});
