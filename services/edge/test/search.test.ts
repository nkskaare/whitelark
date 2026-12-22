// Place search (search.ts): the region's place-name APIs asked, answers kept a day, failures told apart and not kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Bucket } from '../src/bucket';
import { makeApp } from '../src/worker';

const noBucket = (): Bucket => {
  throw new Error('search reads no bucket');
};

/** The upstream, answering with `answer`; the requests it saw. */
function upstream(answer: (r: Request) => Response | Promise<Response>) {
  const seen: Request[] = [],
    real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init);
    seen.push(r);
    return answer(r);
  };
  return { seen, done: () => void (globalThis.fetch = real) };
}

const ssr = {
  navn: [
    {
      skrivemåte: 'Galdhøpiggen',
      navneobjekttype: 'Fjell',
      navnestatus: 'hovednavn',
      stedstatus: 'aktiv',
      stedsnummer: 313058,
      representasjonspunkt: { nord: 61.63644, øst: 8.31248 },
      kommuner: [{ kommunenavn: 'Lom' }],
    },
  ],
};

test('Norway: Kartverket asked with the text and our contact; the places kept a day', async () => {
  const u = upstream(() => Response.json(ssr));
  try {
    const res = await makeApp(noBucket).request(
      '/api/search/no/%20Galdh%C3%B8piggen',
      {},
      { SEARCH_CONTACT: 'me@example.org' },
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=86400');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
    const body = (await res.json()) as { region: string; places: { id: string; kind: string }[] };
    assert.equal(body.region, 'no');
    assert.deepEqual(
      body.places.map((p) => [p.id, p.kind]),
      [['ssr:313058', 'peak']],
    );
    const url = new URL(u.seen[0].url);
    assert.equal(url.host, 'api.kartverket.no');
    assert.equal(url.searchParams.get('sok'), 'galdhøpiggen*');
    assert.equal(u.seen[0].headers.get('User-Agent'), 'Whitelark (me@example.org)');
  } finally {
    u.done();
  }
});

test('Switzerland asks geo.admin.ch; regions without a source, and too short a text, are refused', async () => {
  const u = upstream(() => Response.json({ results: [] }));
  try {
    const app = makeApp(noBucket);
    assert.equal((await app.request('/api/search/ch/matterhorn', {}, {})).status, 200);
    assert.equal(new URL(u.seen[0].url).host, 'api3.geo.admin.ch');
    assert.equal(u.seen[0].headers.get('User-Agent'), 'Whitelark (https://whitelark.app)');
    for (const [path, status] of [
      ['/api/search/de/watzmann', 404],
      ['/api/search/se/kebnekaise', 404],
      ['/api/search/xx/a', 404],
      ['/api/search/no/g', 400],
      [`/api/search/no/${'a'.repeat(101)}`, 400],
    ] as const) {
      const res = await app.request(path, {}, {});
      assert.equal(res.status, status, path);
      assert.equal(res.headers.get('Cache-Control'), 'no-store', path);
    }
  } finally {
    u.done();
  }
});

test('busy, slow and broken upstreams: 503 with Retry-After, 504, 502; none kept', async () => {
  for (const [answer, status] of [
    [() => new Response('', { status: 429 }), 503],
    [
      () => {
        const e = new Error('timed out');
        e.name = 'TimeoutError';
        throw e;
      },
      504,
    ],
    [() => new Response('', { status: 500 }), 502],
  ] as const) {
    const u = upstream(answer);
    try {
      const res = await makeApp(noBucket).request('/api/search/no/galdh', {}, {});
      assert.equal(res.status, status);
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
      if (status === 503) assert.equal(res.headers.get('Retry-After'), '60');
    } finally {
      u.done();
    }
  }
});

test('Italy has two sources: one that fails leaves the other, kept only a minute; both failing is a failure', async () => {
  const ortler = {
    features: [
      {
        geometry: { type: 'Point', coordinates: [10.5448, 46.5091] },
        properties: { ID: 1, NAME_DE: 'Ortler', NAME_IT: 'Ortles', CAT_DE: 'Gipfel', ELEVATION: 3905 },
      },
    ],
  };
  const igmiDown = upstream((r) =>
    new URL(r.url).host.startsWith('igmi') ? new Response('', { status: 500 }) : Response.json(ortler),
  );
  try {
    const res = await makeApp(noBucket).request('/api/search/it/ortler', {}, {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=60');
    const { places } = (await res.json()) as { places: { name: string }[] };
    assert.deepEqual(
      places.map((p) => p.name),
      ['Ortler'],
    );
  } finally {
    igmiDown.done();
  }
  const down = upstream(() => new Response('', { status: 500 }));
  try {
    assert.equal((await makeApp(noBucket).request('/api/search/it/ortler', {}, {})).status, 502);
  } finally {
    down.done();
  }
});
