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

test('regionAt finds Norway, and the world elsewhere', () => {
  assert.equal(regionAt(jotunheimen).id, 'no');
  assert.equal(regionAt(alps).id, 'world');
});

test('Norway prefers MET Nordic; elsewhere the global models', () => {
  assert.equal(pick('weather', jotunheimen)?.id, 'met-nordic');
  assert.equal(pick('weather', alps)?.id, 'ecmwf');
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
