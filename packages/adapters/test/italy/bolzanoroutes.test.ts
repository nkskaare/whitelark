// South Tyrol's and Tirol's routes: saved real answers (Province of Bolzano's WFS, 2026-12-23; lines cut to three points).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BolzanoRoutes, routeFromBolzano, type BolzanoKind, type BolzanoRoute } from '../../src/italy/bolzanoroutes';

const saved = (f: string): { features: BolzanoRoute[] } =>
  JSON.parse(readFileSync(new URL(`../fixtures/${f}-routes.json`, import.meta.url), 'utf8'));
const read = (kind: BolzanoKind, f: string) => saved(f).features.map((x) => routeFromBolzano(kind, x));

test('hiking trails: the number they are signed with, their name, or both', () => {
  const [numbered, dot, both, named] = read('southtyrol-hiking', 'southtyrol-hiking');
  assert.equal(numbered!.name, 'Trail 8B');
  assert.equal(dot!.name, undefined);
  assert.match(both!.name!, /^\S+ \S{4,}/);
  assert.equal(named!.name, 'Panoramaweg');
  assert.deepEqual(numbered!.meta, { activities: ['hike'] });
  assert.ok(numbered!.lines[0].every((p) => p.lat > 46 && p.lat < 47.1 && p.lon > 10 && p.lon < 13));
});

test('mountain bike routes: both names, the grade and the link', () => {
  const [r] = read('southtyrol-mountainbiking', 'southtyrol-mtb');
  assert.equal(r!.name, 'Regensburger Hütte Tour Variante / Variante Tour Rifugio Firenze');
  assert.equal(r!.meta.grade?.value, 'Difficult');
  assert.match(r!.credit.url!, /^https:\/\/www\.mysuedtirol\.info\//);
});

test('Tirol: climb and time as stated; a route closed for bikes is left out; cycling is not mountain biking', () => {
  const [alm, closed, road] = read('tirol-cycling', 'tirol-cycling');
  assert.equal(alm!.name, 'Miederer Berg');
  assert.deepEqual([alm!.meta.activities, alm!.meta.stated?.ascent], [['mtb'], 710]);
  assert.ok(alm!.meta.stated!.hours! > 2 && alm!.meta.stated!.hours! < 3);
  assert.equal(closed, undefined);
  assert.deepEqual(road!.meta.activities, ['bike']);
});

test('asks by box with latitude first, and by a number only', async () => {
  const real = globalThis.fetch,
    seen: URL[] = [];
  globalThis.fetch = async (u) => (seen.push(new URL(String(u))), Response.json(saved('tirol-cycling')));
  try {
    const s = new BolzanoRoutes('tirol-cycling');
    const found = await s.inBox({ box: { south: 47, west: 11, north: 47.1, east: 11.2 } });
    assert.equal(found.length, 2);
    assert.equal(seen[0].searchParams.get('bbox'), '47,11,47.1,11.2,urn:ogc:def:crs:EPSG::4326');
    assert.equal((await s.byId({ id: '20697' }))?.name, 'Miederer Berg');
    assert.equal(seen[1].searchParams.get('cql_filter'), 'ID=20697');
    assert.equal(await s.byId({ id: '1 OR 1=1' }), undefined);
    assert.equal(seen.length, 2);
  } finally {
    globalThis.fetch = real;
  }
});
