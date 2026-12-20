import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxInShape, shape } from '../src/shapes';
import {
  BUILD_AREAS,
  ORDER,
  REGIONS,
  SOURCES,
  WORLD_REGION,
  pick,
  ranked,
  regionAt,
  sourceInfo,
  sourcesFor,
} from '../src/sources';

const jotunheimen = { lat: 61.6, lon: 8.3 };
/** Grindelwald, Bernese Oberland. */
const alps = { lat: 46.5, lon: 8.0 };
/** Chamonix: France, no region of its own, inside ICON-CH's domain. */
const chamonix = { lat: 45.92, lon: 6.87 };
/** Innsbruck, Tyrol. */
const innsbruck = { lat: 47.27, lon: 11.39 };
/** Southern Spain: no region, outside every regional model. */
const sierraNevada = { lat: 37.1, lon: -3.4 };

test('every id in a profile is in the catalog, with that port', () => {
  for (const r of [...REGIONS, WORLD_REGION]) {
    for (const [port, ids] of Object.entries(r.prefer)) {
      for (const id of ids ?? []) {
        const s = sourceInfo(id);
        assert.ok(s, `${r.id}: ${id} is not in the catalog`);
        assert.ok(s.ports.includes(port as never), `${r.id}: ${id} does not fill ${port}`);
      }
    }
  }
  for (const a of BUILD_AREAS)
    for (const [port, ids] of Object.entries(a.prefer ?? {}))
      for (const id of ids ?? [])
        assert.ok(sourceInfo(id)?.ports.includes(port as never), `${a.id}: ${id} for ${port}`);
  for (const [port, ids] of Object.entries(ORDER))
    for (const id of ids) assert.ok(sourceInfo(id)?.ports.includes(port as never), `order: ${id} for ${port}`);
  for (const s of SOURCES)
    for (const port of s.ports) assert.ok(ORDER[port].includes(s.id), `${s.id} is in the global order for ${port}`);
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length, 'ids are unique');
});

test('regionAt finds Norway by its outline, and the world elsewhere', () => {
  assert.equal(regionAt(jotunheimen).id, 'no');
  assert.equal(regionAt({ lat: 78.2, lon: 15.6 }).id, 'no', 'Longyearbyen, Svalbard');
  for (const [name, lat, lon] of [
    ['Tromsø', 69.65, 18.96],
    ['Ålesund', 62.47, 6.15],
    ['Bodø', 67.28, 14.4],
    ['Lofoten', 68.23, 14.57],
    ['Hammerfest', 70.66, 23.68],
  ] as const) {
    assert.equal(regionAt({ lat, lon }).id, 'no', name);
  }
  assert.equal(regionAt({ lat: 65, lon: 2 }).id, 'world', 'the Norwegian Sea, far from the coast');
  assert.equal(regionAt({ lat: 67.9, lon: 18.5 }).id, 'se', 'Kebnekaise');
  assert.equal(regionAt({ lat: 61.16, lon: 13.27 }).id, 'se', 'Sälen');
  // Near the border, being inside an outline wins over being near another.
  assert.equal(regionAt({ lat: 61.0, lon: 12.45 }).id, 'se', 'Sweden, a few km from the border');
  assert.equal(regionAt({ lat: 63.4, lon: 12.0 }).id, 'no', 'Norway, a few km from the border (Meråker)');
  assert.equal(regionAt(alps).id, 'ch');
  assert.equal(regionAt({ lat: 46.8, lon: 9.84 }).id, 'ch', 'Davos');
  assert.equal(regionAt({ lat: 46.02, lon: 7.75 }).id, 'ch', 'Zermatt');
  assert.equal(regionAt(chamonix).id, 'world');
  assert.equal(regionAt(innsbruck).id, 'at');
  assert.equal(regionAt({ lat: 47.07, lon: 12.69 }).id, 'at', 'Großglockner');
  assert.equal(regionAt({ lat: 47.15, lon: 9.82 }).id, 'at', 'Arlberg');
  assert.equal(regionAt({ lat: 48.21, lon: 16.37 }).id, 'at', 'Vienna');
  assert.equal(regionAt({ lat: 46.85, lon: 10.1 }).id, 'ch', 'Switzerland, a few km from the Austrian border');
  assert.equal(regionAt({ lat: 46.5, lon: 11.35 }).id, 'world', 'Bolzano, South Tyrol (Italy)');
  assert.equal(regionAt({ lat: 47.14, lon: 9.52 }).id, 'ch', 'Vaduz, Liechtenstein: with Switzerland');
  assert.equal(regionAt({ lat: 47.115, lon: 9.57 }).id, 'ch', 'Steg, Liechtenstein');
});

test('the outlines are there for the countries to come', async () => {
  const { OUTLINES } = await import('../src/outlines');
  for (const id of ['no', 'se', 'ch', 'at']) assert.ok(OUTLINES[id]?.length, id);
});

test('Norway prefers MET Nordic, Switzerland ICON-CH; elsewhere the finest that covers, then the global models', () => {
  assert.equal(pick('weather', jotunheimen)?.id, 'met-nordic');
  assert.equal(pick('weather', alps)?.id, 'icon-ch');
  assert.equal(pick('weather', chamonix)?.id, 'icon-ch', "outside Switzerland but in ICON-CH's domain");
  assert.equal(pick('aloft', alps)?.id, 'icon', 'ICON-CH has no pressure levels');
  assert.equal(pick('avalanche', alps)?.id, 'slf');
  assert.deepEqual(
    ranked('stations', alps).map((s) => s.id),
    ['meteoswiss', 'imis'],
  );
  assert.equal(pick('weather', { lat: 67.9, lon: 18.5 })?.id, 'met-nordic', 'Kebnekaise');
  assert.equal(pick('avalanche', { lat: 67.9, lon: 18.5 }), undefined, 'no open avalanche feed in Sweden yet');
  assert.deepEqual(
    ranked('weather', sierraNevada).map((s) => s.id),
    ['ecmwf', 'icon', 'gfs'],
  );
});

test('Austria: ICON-CH where its domain reaches, ICON east of it; wind aloft from ICON', () => {
  assert.equal(pick('weather', innsbruck)?.id, 'icon-ch');
  assert.equal(pick('weather', { lat: 47.7, lon: 15.75 })?.id, 'icon-ch', 'Rax');
  assert.equal(pick('weather', { lat: 47.8, lon: 16.9 })?.id, 'icon', "Neusiedl, past ICON-CH's edge");
  assert.equal(pick('aloft', innsbruck)?.id, 'icon');
  assert.equal(pick('avalanche', innsbruck)?.id, 'eaws-at');
  assert.deepEqual(
    ranked('stations', innsbruck).map((s) => s.id),
    ['tawes', 'lwd-tirol'],
  );
  assert.deepEqual(
    ranked('stations', { lat: 47.8, lon: 13.05 }).map((s) => s.id),
    ['tawes'],
    'Salzburg: no Tirol stations',
  );
});

test('an unavailable source falls through to the next one', () => {
  assert.equal(pick('weather', jotunheimen, (id) => id !== 'met-nordic')?.id, 'ecmwf');
  assert.equal(
    pick('avalanche', jotunheimen, () => false),
    undefined,
  );
});

test('a source is only picked where it covers the place', () => {
  assert.equal(pick('avalanche', chamonix), undefined, 'no French feed');
  assert.equal(pick('avalanche', jotunheimen)?.id, 'varsom');
  assert.equal(pick('radar', alps)?.id, 'rainviewer');
});

test('all station networks of a region, in order', () => {
  assert.deepEqual(
    ranked('stations', jotunheimen).map((s) => s.id),
    ['frost', 'nve', 'vegvesen'],
  );
  assert.deepEqual(
    ranked('stations', { lat: 67.9, lon: 18.5 }).map((s) => s.id),
    ['smhi'],
  );
});

test('sourcesFor lists what the services build', () => {
  assert.deepEqual(
    sourcesFor('weather').map((s) => s.id),
    ['met-nordic', 'ecmwf', 'icon', 'gfs', 'icon-ch'],
  );
  assert.deepEqual(
    [...sourcesFor('dailyWeather'), ...sourcesFor('snowpack')].map((s) => s.id),
    ['met-nordic-daily', 'senorge', 'snowgrid'],
  );
});

test('boxInShape: a box wholly inside Norway, and not across the border, in Sweden or at sea', () => {
  const no = shape('no');
  const box = (lat: number, lon: number, d = 0.05) => ({
    south: lat - d,
    north: lat + d,
    west: lon - d,
    east: lon + d,
  });
  assert.equal(boxInShape(no, box(61.6, 8.4), 2), true); // Jotunheimen
  assert.equal(boxInShape(no, box(61.6, 8.4, 0.5), 2), true); // a z8-sized box around it
  assert.equal(boxInShape(no, box(61.6, 8.4, 1), 2), false); // larger: it reaches the Sognefjord
  assert.equal(boxInShape(no, box(61.05, 12.71), 2), false); // on the Swedish border (12.71° E here)
  assert.equal(boxInShape(no, box(61.5, 14.0), 2), false); // Sweden
  assert.equal(boxInShape(no, box(60.0, 3.0), 2), false); // the North Sea
  // Inside, but the margin reaches the border: still fetched.
  assert.equal(boxInShape(no, box(61.05, 12.4, 0.01), 0.1), true);
  assert.equal(boxInShape(no, box(61.05, 12.4, 0.01), 20), false);
});
