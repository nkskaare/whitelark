// Switzerland's signposted routes: a saved real answer (geo.admin.ch, near Davos, 2026-12-23; lines cut to three points).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routeFromMobility, SwitzerlandMobility, type MobilityRoute } from '../../src/switzerland/mobility';

const { results } = JSON.parse(
  readFileSync(new URL('../fixtures/swiss-mobility-routes.json', import.meta.url), 'utf8'),
) as { results: MobilityRoute[] };
const by = (id: string) => routeFromMobility('hiking', results.find((r) => r.id === id)!)!;

test('a stage of a long route: name, activity, marked, and the page about the stage', () => {
  const r = by('30.03');
  assert.equal(r.id, 'swiss-hiking:30.03');
  assert.equal(r.name, 'ViaValtellina (Klosters (Schlappin) - Davos)');
  assert.deepEqual(r.meta, { activities: ['hike'], marked: true });
  assert.equal(r.credit.url, 'https://schweizmobil.ch/en/hiking-in-switzerland/route-30/stage-3');
  assert.ok(r.lines[0].every((p) => p.lat > 46 && p.lat < 48 && p.lon > 9 && p.lon < 11));
});

test('a round trip in one stage: the start once, and the page about the route', () => {
  const r = by('704.00');
  assert.deepEqual([r.name, r.meta.shape], ['Davosersee Rundweg (Davos Dorf)', 'loop']);
  assert.equal(r.credit.url, 'https://schweizmobil.ch/en/hiking-in-switzerland/route-704');
});

test('byId: an id that is not theirs asks nothing', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = () => assert.fail('asked');
  try {
    assert.equal(await new SwitzerlandMobility('cycling').byId({ id: '../30' }), undefined);
  } finally {
    globalThis.fetch = real;
  }
});
