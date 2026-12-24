import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserLogger } from '../src/browser';
import { cleanText, type Fields, type Line } from '../src/index';
import { nodeLogger } from '../src/node';

/** What must never be in a line, each as it could turn up in a text, and the part that must be gone. */
const FORBIDDEN: [what: string, text: string, gone: RegExp][] = [
  ['an IP address', 'refused for 84.212.17.9', /84\.212/],
  ['an IP address and port', 'connect ECONNREFUSED 10.0.0.5:9000', /10\.0/],
  ['an IPv6 address', 'refused for 2a01:79c:cebd:1::9a2 now', /2a01|9a2/],
  ['a full IPv6 address', 'from 2001:db8:0:0:8a2e:370:7334:1', /2001|7334/],
  ['a User-Agent', 'asked by Mozilla/5.0 (iPhone; CPU iPhone OS 18_1) Safari/604.1', /iPhone|Safari/],
  ['an e-mail address', 'no account for kari.nordmann+ski@example.co.uk', /kari|example/],
  ['an e-mail address in an address', 'https://x.no/u/kari%40example.com', /kari/],
  ['a sign-in code', 'wrong code 493027', /493027/],
  ['a sign-in code in two halves', 'wrong code 493 027', /493/],
  ['a bearer token', 'sent Bearer abc.def', /abc/],
  ['a token', 'session 8f14e45fceea167a5a36dedd4bea2543 is gone', /8f14/],
  ['a JWT', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N', /eyJ|dozj/],
  ['a cookie', 'cookie: whitelark.session=abc; theme=dark', /abc|dark/],
  ['a named token', '{"token":"abc"}', /abc/],
  ['a coordinate pair', 'no terrain at 61.6363, 8.3126', /61|8\.3/],
  ['a short pair', 'no terrain at (61.6,8.3)', /61|8\.3/],
  ['whole degrees', 'bad box 61,8,62,9', /61|62/],
  ['a lone coordinate', 'no terrain at 61.6363', /61/],
  ['a named coordinate', 'LatLon lat: 61.6 lon: 8.3', /61|8\.3/],
  ['degrees', 'at 61°38\'11"N', /61|38/],
  ['a UTM coordinate', 'no height at 463212 6832211', /463212|6832211/],
  ['a box in an address', 'failed https://whitelark.app/api/conditions/cells?bbox=61.6,8.3,61.7,8.4', /61|8\.3/],
  ['a tile in an address', '500 for https://cache.kartverket.no/v1/topo/13/4300/2280.png', /4300|2280/],
  ['a tile in our own address', '500 for /api/tilesets/norway/13/4300/2280', /4300|2280/],
  ['a tile', 'no tile 13/4300/2280', /4300|2280/],
  ['a search in our own address', 'failed https://whitelark.app/api/search/no/hytta%20til%20kari', /hytta|kari/],
  ['a route', '404 for /api/routes/ut-no/route/kari-tur', /kari/],
  ['a station', '404 for https://whitelark.app/api/conditions/stations/SN55290', /SN55290/],
  ['a login in an address', 'https://kari:hemmelig@x.no/data', /kari|hemmelig/],
  ['a home folder', 'ENOENT /Users/kari/Documents/a.json', /kari/],
];

/** Both logs, as one that returns what it wrote as text. */
const LOGS = {
  browser: (allow?: 'search' | 'tile') => {
    const lines: Line[] = [];
    const log = browserLogger({ service: 'app', level: 'debug', allow: allow && [allow] }, (l) => lines.push(l));
    return { log, lines: () => lines };
  },
  node: (allow?: 'search' | 'tile') => {
    const out: string[] = [];
    const log = nodeLogger(
      { service: 'conditions', level: 'debug', allow: allow && [allow] },
      { write: (l) => void out.push(l) },
    );
    return { log, lines: () => out.map((l) => JSON.parse(l) as Line) };
  },
};

for (const [name, make] of Object.entries(LOGS)) {
  for (const [what, text, gone] of FORBIDDEN)
    test(`${name}: ${what} never gets into a line`, () => {
      const { log, lines } = make('search');
      const err = new TypeError(text, { cause: new Error(`why: ${text}`) });
      log.error(text, { err, reason: text, endpoint: text, search: text });
      log.error('thrown as text', { err: text });
      log.child({ part: text }).warn('from a child');
      assert.equal(lines().length, 3);
      // Without the time and the stacks' line numbers, which may happen to hold the same digits.
      assert.doesNotMatch(JSON.stringify(lines().map((l) => ({ ...l, time: 0 }))).replace(/:\d+:\d+/g, ''), gone);
    });

  test(`${name}: only listed fields get through, and the rest are named`, () => {
    const { log, lines } = make();
    const all = { status: 502, lat: 61.6, headers: { cookie: 'x' }, search: 'galdhø', 'kari@x.no': 1 } as Fields;
    log.warn('source failed', all);
    const { time, ...line } = lines()[0];
    assert.equal(typeof time, 'number');
    assert.deepEqual(line, {
      level: 'warn',
      service: line.service,
      message: 'source failed',
      status: 502,
      dropped: 'lat headers search ?',
    });
  });

  test(`${name}: a value of the wrong kind is left out`, () => {
    const { log, lines } = make();
    log.info('x', { status: '61.6' as unknown as number, region: { lat: 1 } as unknown as string });
    assert.equal(lines()[0].dropped, 'status region');
  });

  test(`${name}: an error keeps what finds the cause, and nothing else it carries`, () => {
    const { log, lines } = make();
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND api.met.no'), { code: 'ENOTFOUND' });
    const err = Object.assign(new TypeError('fetch failed', { cause }), { status: 500, body: 'SECRET', route: [1, 2] });
    log.error('build failed', { err, model: 'met-nordic', run: '2026-12-11T06' });
    const line = lines()[0] as Line & { err: { stack: string; cause: { code: string } } };
    assert.equal(line.message, 'build failed');
    assert.equal(line.run, '2026-12-11T06');
    assert.deepEqual(Object.keys(line.err), ['type', 'message', 'status', 'stack', 'cause']);
    assert.match(line.err.stack, /clean\.test\.ts:\d+:\d+/);
    assert.equal(line.err.cause.code, 'ENOTFOUND');
    assert.doesNotMatch(JSON.stringify(line), /SECRET/);
  });

  test(`${name}: a JSON error doesn't quote what it failed on`, () => {
    const { log, lines } = make();
    for (const text of ['{"name":"Tur til "Hytta""}', 'Hytta', '{"a":"Hytta'])
      try {
        JSON.parse(text);
      } catch (err) {
        log.error('unreadable', { err });
      }
    assert.equal(lines().length, 3);
    assert.doesNotMatch(JSON.stringify(lines()), /Hytta|Tur/);
  });

  test(`${name}: the level is shared with children made before it changed`, () => {
    const { log, lines } = make();
    const child = log.child({ part: 'map' });
    log.level = 'error';
    child.warn('no');
    child.error('yes');
    assert.deepEqual(
      lines().map((l) => [l.message, l.part]),
      [['yes', 'map']],
    );
  });

  test(`${name}: logging never throws`, () => {
    const { log } = make();
    const trap = new Proxy(new Error('x'), {
      get() {
        throw new Error('no');
      },
    });
    log.error('x', { err: trap });
  });
}

test('search text and tiles: only where they are allowed', () => {
  const w = LOGS.browser('search');
  w.log.warn('x', { search: 'store skagastølstind', tile: '13/4300/2280' });
  assert.equal(w.lines()[0].search, 'store skagastølstind');
  assert.equal(w.lines()[0].dropped, 'tile');
  const b = LOGS.node('tile');
  b.log.warn('x', { tile: '3/120/45' });
  assert.equal(b.lines()[0].tile, '3/120/45');
});

test('what helps is left as it is', () => {
  for (const text of [
    '  at renderWithHooks (https://whitelark.app/assets/index-BUePHtaZ.js:1:2345678)',
    'draw@https://whitelark.app/assets/index-BUePHtaZ.js:40:123456',
    '503 Service Unavailable, retrying in 61 s',
    'met-nordic 2026-12-23T06:00 stopped at 12:30:45',
    'Whitelark 0.65, hono 5.0.3, 4.174.0',
    '/api/conditions/stations/:id',
    '/api/search/:region/:text',
  ])
    assert.equal(cleanText(text), text);
  assert.equal(
    cleanText('at f (http://localhost:5299/src/App.tsx?t=1798060932746:12:7)'),
    'at f (http://localhost:5299/src/App.tsx:12:7)',
  );
});
