import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS, SOURCES, WORLD_REGION, pick, ranked, regionAt, sourceInfo, sourcesFor } from '../src/sources';

const jotunheimen = { lat: 61.6, lon: 8.3 };
const alps = { lat: 46.5, lon: 8.0 };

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
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length, 'ids are unique');
});

test('regionAt finds Norway by its outline, and the world elsewhere', () => {
  assert.equal(regionAt(jotunheimen).id, 'no');
  assert.equal(regionAt({ lat: 78.2, lon: 15.6 }).id, 'no', 'Longyearbyen, Svalbard');
  for (const [name, lat, lon] of [['Tromsø', 69.65, 18.96], ['Ålesund', 62.47, 6.15], ['Bodø', 67.28, 14.40], ['Lofoten', 68.23, 14.57], ['Hammerfest', 70.66, 23.68]] as const) {
    assert.equal(regionAt({ lat, lon }).id, 'no', name);
  }
  assert.equal(regionAt({ lat: 65, lon: 2 }).id, 'world', 'the Norwegian Sea, far from the coast');
  assert.equal(regionAt({ lat: 67.9, lon: 18.5 }).id, 'world', 'Kebnekaise: Sweden, inside Norway\'s box');
  assert.equal(regionAt({ lat: 61.16, lon: 13.27 }).id, 'world', 'Sälen: Sweden, inside Norway\'s box');
  // Within NEAR_KM of the border, a place in a country that is not a region yet counts as Norway; once Sweden is a
  // region, being inside its outline wins.
  assert.equal(regionAt({ lat: 61.0, lon: 12.45 }).id, 'no', 'Sweden, a few km from the border');
  assert.equal(regionAt(alps).id, 'world');
});

test('the outlines are there for the countries to come', async () => {
  const { OUTLINES } = await import('../src/outlines');
  for (const id of ['no', 'se', 'ch']) assert.ok(OUTLINES[id]?.length, id);
});

test('Norway prefers MET Nordic; elsewhere the global models', () => {
  assert.equal(pick('weather', jotunheimen)?.id, 'met-nordic');
  assert.equal(pick('weather', alps)?.id, 'ecmwf');
  assert.equal(pick('weather', { lat: 67.9, lon: 18.5 })?.id, 'met-nordic', 'Kebnekaise: not a region yet, but MET Nordic covers it');
  assert.deepEqual(ranked('weather', alps).map((s) => s.id), ['ecmwf', 'icon', 'gfs']);
});

test('an unavailable source falls through to the next one', () => {
  assert.equal(pick('weather', jotunheimen, (id) => id !== 'met-nordic')?.id, 'ecmwf');
  assert.equal(pick('avalanche', jotunheimen, () => false), undefined);
});

test('a source is only picked where it covers the place', () => {
  assert.equal(pick('avalanche', alps), undefined);
  assert.equal(pick('avalanche', jotunheimen)?.id, 'varsom');
  assert.equal(pick('radar', alps)?.id, 'rainviewer');
});

test('all station networks of a region, in order', () => {
  assert.deepEqual(ranked('stations', jotunheimen).map((s) => s.id), ['frost', 'nve', 'vegvesen']);
});

test('sourcesFor lists what the services build, today the same as before the registry', () => {
  assert.deepEqual(sourcesFor('weather').map((s) => s.id), ['met-nordic', 'ecmwf', 'icon', 'gfs']);
  assert.deepEqual([...sourcesFor('dailyWeather'), ...sourcesFor('snowpack')].map((s) => s.id), ['met-nordic-daily', 'senorge']);
});
