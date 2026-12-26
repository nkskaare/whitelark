// The Worker's log (log.ts): each failure on our side gives one structured line, with the route's pattern and never the
// address: that says where someone is looking.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Bucket } from '../src/bucket';
import { makeApp } from '../src/worker';

type Line = Record<string, unknown> & { err?: { type: string; message: string; stack: string } };
let lines: Line[] = [];
beforeEach(() => {
  lines = [];
  for (const m of ['error', 'warn', 'log', 'debug'] as const) mock.method(console, m, (l: Line) => void lines.push(l));
});
afterEach(() => mock.restoreAll());

const down: Bucket = {
  async get() {
    throw new Error('the bucket is down');
  },
};
/** Every upstream fails, with the address in its message, as real ones do. */
const upstream = (answer: (url: string) => Response | never) =>
  mock.method(globalThis, 'fetch', async (input: string | URL | Request) =>
    answer(input instanceof Request ? input.url : String(input)),
  );
const ENV = { WIND_ORIGIN: 'http://10.0.0.5:5200' };
const HEADERS = {
  'cf-connecting-ip': '84.212.17.9',
  'User-Agent': 'Mozilla/5.0 (iPhone)',
  Cookie: 'session=hemmelig',
};

const CASES: [path: string, endpoint: string, status: number, level: string][] = [
  ['/api/conditions/core/no/t1/core.json.gz', '/api/conditions/core/', 500, 'error'],
  ['/api/conditions/cells?bbox=61.6123,8.3123,61.6456,8.3456', '/api/conditions/cells', 500, 'error'],
  ['/api/conditions/stations/SN55290', '/api/conditions/stations/:', 500, 'error'],
  ['/api/tilesets/kartverket-n50/13/4300/2280', '/api/tilesets/:name/:z/:x/:y', 500, 'error'],
  ['/api/search/no/galdh%C3%B8piggen', '/api/search/:region', 502, 'error'],
  ['/api/routes/swiss-snow-routes/11/1080/722', '/api/routes/:source/', 502, 'error'],
  ['/api/closed/norway-closed/11/1076/569', '/api/closed/:source/', 502, 'error'],
  ['/api/relay/igmi/13/4300/2900', '/api/relay/:name', 502, 'warn'],
  ['/api/wind?lat=61.6123&lon=8.3123', '/api/wind', 502, 'error'],
];
const FORBIDDEN = /61\.6|8\.3\d|4300|2280|2900|1080|722|SN55290|84\.212|Mozilla|iPhone|hemmelig|10\.0\.0/;

for (const [path, endpoint, status, level] of CASES)
  test(`${path.split('?')[0]}: one line, without the address`, async () => {
    upstream((url) => {
      throw new TypeError(`fetch failed for ${url}`, { cause: new Error('connect ECONNREFUSED 10.0.0.5:5200') });
    });
    const res = await makeApp(() => down).request(path, { headers: HEADERS }, ENV);
    assert.equal(res.status, status);
    assert.equal(lines.length, 1);
    const [l] = lines;
    assert.equal(l.service, 'edge');
    assert.equal(l.level, level);
    assert.equal(l.status, status);
    assert.ok(String(l.endpoint).startsWith(endpoint), String(l.endpoint));
    assert.match(l.err!.message, /the bucket is down|fetch failed/);
    assert.match(l.err!.stack, /\.ts:\d+:\d+/);
    assert.doesNotMatch(JSON.stringify(l).replace(/:\d+:\d+/g, ''), FORBIDDEN);
  });

test('the search text is in the line of a failed search', async () => {
  upstream(() => new Response('no', { status: 500 }));
  await makeApp(() => down).request('/api/search/no/galdh%C3%B8piggen', {}, {});
  assert.equal(lines[0].search, 'galdhøpiggen');
  assert.equal(lines[0].region, 'no');
});

test('a busy source is a warning, and what went well or was asked wrongly gives no line', async () => {
  upstream(() => new Response('slow down', { status: 429 }));
  const app = makeApp(() => ({ get: async () => null }));
  await app.request('/api/search/no/galdhopiggen', {}, {});
  assert.deepEqual(
    lines.map((l) => [l.level, l.status]),
    [['warn', 503]],
  );
  lines = [];
  await app.request('/api/nothing', {}, {});
  await app.request('/api/search/xx/galdhopiggen', {}, {});
  await app.request('/api/conditions/core/no/t1/core.json.gz', {}, {});
  assert.deepEqual(lines, []);
});

test('LOG_LEVEL sets the level', async () => {
  upstream(() => new Response('slow down', { status: 429 }));
  await makeApp(() => down).request('/api/search/no/galdhopiggen', {}, { LOG_LEVEL: 'error' });
  assert.deepEqual(lines, []);
});
