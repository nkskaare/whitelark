// Switzerland's ski and snowshoe routes: saved real answers (geo.admin.ch identify, near Davos, 2026-12-23).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routeFromSwiss, SwissSnowRoutes, type SwissRoute } from '../../src/switzerland/snowroutes';

const saved = (name: string): { results: SwissRoute[] } =>
  JSON.parse(readFileSync(new URL(`../fixtures/swiss-${name}-routes.json`, import.meta.url), 'utf8'));
const box = { south: 46.76, west: 9.85, north: 46.79, east: 9.88 };

/** geo.admin.ch, answering with `answer`; the addresses it was asked for. */
async function asking<T>(answer: (u: URL) => Response, run: () => Promise<T>) {
  const real = globalThis.fetch,
    seen: URL[] = [];
  globalThis.fetch = async (input) => {
    const u = new URL(String(input));
    seen.push(u);
    return answer(u);
  };
  try {
    return { result: await run(), seen };
  } finally {
    globalThis.fetch = real;
  }
}

test('a graded ski route: name, grade, target, climb, credit and link', () => {
  const f = saved('ski').results.find((r) => r.properties.name === 'Von Teufi (Dischma)')!,
    r = routeFromSwiss('ski', f)!;
  assert.equal(r.id, `swiss-snow-routes:ski:${f.id}`);
  assert.equal(r.name, `${f.properties.target_name}: Von Teufi (Dischma)`);
  assert.deepEqual(r.meta.activities, ['ski-tour']);
  assert.equal(r.meta.grade?.value, f.properties.difficulty_en);
  assert.equal(r.meta.stated?.upHours, 3);
  assert.equal(r.meta.target?.elevation, f.properties.target_altitude);
  assert.match(r.credit.url!, /^https:\/\/www\.sac-cas\.ch\/en\//);
  assert.ok(r.lines[0].every((p) => p.lat > 46 && p.lat < 48 && p.lon > 9 && p.lon < 11));
});

test('a descent runs down, though its line is drawn from the valley up', () => {
  const f = saved('ski').results.find((r) => r.properties.name === 'Abfahrt nach Hof (Dischma)')!,
    r = routeFromSwiss('ski', f)!;
  const drawn = f.geometry!.type === 'LineString' ? f.geometry!.coordinates : f.geometry!.coordinates.flat();
  const [lon, lat] = drawn[0] as [number, number];
  assert.deepEqual([r.meta.stated?.ascent, r.meta.stated?.descent], [undefined, 900]);
  assert.deepEqual(r.lines.at(-1)!.at(-1), { lat, lon });
});

test('a line without information has no name, grade or link', () => {
  const f = saved('ski').results.find((r) => /^Keine/.test(r.properties.name ?? ''))!;
  const r = routeFromSwiss('ski', f)!;
  assert.equal(r.name, undefined);
  assert.deepEqual(r.meta, { activities: ['ski-tour'] });
  assert.equal(r.credit.url, undefined);
  assert.ok(r.credit.attribution);
});

test('inBox asks for both kinds, and for the next page after a full one', async () => {
  const one = saved('ski').results[0],
    full = Array.from({ length: 200 }, (_, i) => ({ ...one, id: `a${i}` }));
  const { result, seen } = await asking(
    (u) =>
      Response.json(
        u.searchParams.get('layers')!.includes('schneeschuh')
          ? saved('snowshoe')
          : { results: u.searchParams.get('offset') === '0' ? full : [one] },
      ),
    () => new SwissSnowRoutes().inBox({ box }),
  );
  assert.equal(seen.length, 3);
  assert.equal(seen[0].searchParams.get('geometry'), '9.85,46.76,9.88,46.79');
  assert.equal(result.length, 202);
  assert.deepEqual(result.at(-1)!.meta.activities, ['snowshoe']);
  assert.match(result.at(-1)!.meta.grade!.value, /^WT\d/);
});

test('byId asks for that route; an id that is not ours asks nothing; none there gives none', async () => {
  const f = saved('ski').results[0],
    s = new SwissSnowRoutes();
  const { result, seen } = await asking(
    () => Response.json({ feature: f }),
    () => s.byId({ id: `ski:${f.id}` }),
  );
  assert.equal(result?.credit.sourceId, `ski:${f.id}`);
  assert.ok(seen[0].pathname.endsWith(`/ch.swisstopo-karto.skitouren/${encodeURIComponent(f.id)}`));
  for (const id of ['ski:../x', 'toString:abc', 'nothing']) {
    const none = await asking(
      () => Response.json({}),
      () => s.byId({ id }),
    );
    assert.deepEqual([none.result, none.seen.length], [undefined, 0], id);
  }
  const gone = await asking(
    () => new Response('', { status: 404 }),
    () => s.byId({ id: 'ski:gone' }),
  );
  assert.equal(gone.result, undefined);
});
