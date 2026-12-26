// Switzerland's wildlife zones and game reserves: saved real answers (geo.admin.ch identify, Siviez and Bernina, 2026-12-26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closedOnRoute } from '@whitelark/core';
import { closedFromSwiss, seasonsFromSwiss, SwissWildlife, type SwissZone } from '../../src/switzerland/wildlife';

const saved = (name: string) => readFileSync(new URL(`../fixtures/swiss-closed-${name}.json`, import.meta.url), 'utf8');
const zones = (JSON.parse(saved('zones')) as { results: SwissZone[] }).results;
const zone = (properties: object) =>
  closedFromSwiss('ch.bafu.wrz-wildruhezonen_portal', {
    ...zones[0],
    properties: { ...zones[0].properties, ...properties },
  })!;

async function near() {
  const real = globalThis.fetch;
  globalThis.fetch = async (input) => new Response(saved(String(input).includes('_select') ? 'reserves' : 'zones'));
  try {
    return await new SwissWildlife().inBox({ box: { south: 46, west: 7, north: 47, east: 10 } });
  } finally {
    globalThis.fetch = real;
  }
}

test('zones one must and is asked to keep out of, reserves for snow sports only, and the open ways', async () => {
  const { areas, ways } = await near();
  assert.deepEqual(
    areas.map((a) => [a.binding, a.snowOnly ?? false]),
    [
      [true, false],
      [false, false],
      [true, true],
    ],
  );
  assert.equal(areas[0].name, 'AlouSiviez');
  assert.deepEqual(areas[0].seasons, [{ from: [11, 20], to: [4, 15] }]);
  assert.equal(areas[2].name, 'Bernina-Albris');
  const drawn = (JSON.parse(saved('reserves')) as { results: { properties: { wegtyp_de?: string } }[] }).results;
  assert.equal(ways.length, 1 + drawn.filter((w) => w.properties.wegtyp_de === 'Erlaubter Weg / Route').length);
});

test('skiing along a way drawn as open is fine; the same line without the ways is not', async () => {
  const { areas, ways } = await near();
  const reserve = areas.filter((a) => a.name === 'Bernina-Albris');
  const crossing = ways.filter((w) => closedOnRoute(w, { areas: reserve, ways: [] }).length);
  assert.ok(crossing.length);
  for (const w of crossing) assert.deepEqual(closedOnRoute(w, { areas: reserve, ways }), []);
});

test('seasons as dates; with words in them, the words', () => {
  assert.equal(seasonsFromSwiss('01.01.-31.12.').length, 1);
  assert.deepEqual(seasonsFromSwiss('16.12 – 31.03.'), [{ from: [12, 16], to: [3, 31] }]);
  assert.deepEqual(seasonsFromSwiss('01.12. bis Ostern.'), []);
  const a = zone({ schutzzeit: 'En cas de neige.' });
  assert.deepEqual([a.seasons, a.when], [[], 'En cas de neige.']);
});

test('the rule in the canton’s language, or what "another rule" is', () => {
  assert.match(zone({ kanton: 'VD' }).rule!, /^Accès/);
  assert.match(zone({ kanton: 'UR' }).rule!, /^Betreten/);
  assert.equal(
    zone({ bestimmung: 'R900', zusatzinformation: ' Wintersport verboten.  ' }).rule,
    'Wintersport verboten.',
  );
  assert.equal(zone({ url_kanton: 'http://example.ch' }).url, 'https://www.wildruhezonen.ch');
});
