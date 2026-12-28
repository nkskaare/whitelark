// Views (src/viewChanges.ts): what counts as a change, and built-in ones saved over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allViews, mainMap, nextName, sameLook, startView, withView } from '../src/viewChanges';

const base = {
  basemap: 'topo',
  field: 'wind' as string | null,
  options: {},
  layers: { slope: true, filter: false },
  routeKinds: ['hike', 'ski-tour'],
  terrainFilter: [] as object[],
  filterMix: false,
};
type Look = typeof base & { camera?: object };
type View = { id: string; name: string; builtin?: boolean; autosave?: boolean; state: Look };
const look = (s: Partial<Look> = {}): Look => ({ ...base, ...s });
const builtin: View[] = [
  { id: 'touring', name: 'Touring', builtin: true, state: look() },
  { id: 'snow', name: 'Snow', builtin: true, state: look({ field: 'snowDepth' }) },
];
const camera = { center: [8, 61], zoom: 10, pitch: 0, bearing: 0 };

test('what does not show is not a change', () => {
  assert.ok(sameLook(look(), look({ camera, options: { wind: 'gusts' } })));
  assert.ok(sameLook(look(), look({ routeKinds: ['ski-tour', 'hike'], layers: { filter: false, slope: true } })));
  assert.ok(sameLook(look(), look({ terrainFilter: [{ slope: [30, 60], aspects: [] }] })));
});

test('what shows is a change', () => {
  assert.ok(!sameLook(look(), look({ field: null })));
  assert.ok(!sameLook(look(), look({ layers: { slope: false, filter: false } })));
  const filtered = { layers: { slope: true, filter: true } };
  assert.ok(!sameLook(look(filtered), look({ ...filtered, terrainFilter: [{ slope: [30, 60], aspects: [] }] })));
});

test('a built-in view saved over keeps its place and name, and the original comes back without it', () => {
  const saved = withView(builtin, [], { ...builtin[0], state: look({ field: null }) });
  assert.deepEqual(saved, [{ id: 'touring', name: 'Touring', state: look({ field: null }) }]);
  const all = allViews(builtin, [{ id: 'mine', name: 'Mine', state: look() }, ...saved]);
  assert.deepEqual(
    all.map((v) => [v.id, !!v.builtin, v.state.field]),
    [
      ['touring', true, null],
      ['snow', true, 'snowDepth'],
      ['mine', false, 'wind'],
    ],
  );
  assert.deepEqual(withView(builtin, saved, builtin[0]), []);
});

test('a built-in view as it came is kept while it has autosave or a place', () => {
  const auto = withView(builtin, [], { ...builtin[0], autosave: true });
  assert.equal(auto.length, 1);
  assert.equal(withView(builtin, auto, { ...auto[0], autosave: undefined }).length, 0);
  assert.equal(withView(builtin, [], { ...builtin[0], state: look({ camera }) }).length, 1);
});

test('saving one view leaves the others as they are', () => {
  const mine: View = { id: 'mine', name: 'Mine', state: look() },
    other: View = { id: 'other', name: 'Other', state: look() };
  const next = withView(builtin, [mine, other], { ...mine, state: look({ field: null }) });
  assert.equal(next[1], other);
  assert.equal(next[0].state.field, null);
});

test('a view saved with a map that is no longer picked by itself gets one of the two', () => {
  const now = (id: string) => mainMap(id).basemap + (mainMap(id).grey ? ', grey' : '');
  assert.deepEqual(
    ['topo', 'kartverket-n50', 'swisstopo-winter', 'kartverket-topo', 'gone'].map(now),
    Array(5).fill('topo'),
  );
  assert.deepEqual(['grey', 'swisstopo-grey', 'kartverket-greyscale'].map(now), Array(3).fill('topo, grey'));
  assert.deepEqual(['satellite', 'esri-imagery', 'ign-ortho'].map(now), Array(3).fill('satellite'));
});

test('there is always a view to start with', () => {
  assert.equal(startView(builtin, 'snow', look()), 'snow', 'the one picked last');
  assert.equal(startView(builtin, undefined, look({ field: 'snowDepth' })), 'snow', 'the one that looks like this');
  assert.equal(startView(builtin, 'deleted', look({ field: 'temperature' })), 'new', 'else a new one, not saved');
  assert.equal(startView(builtin, 'new', look()), 'new', 'which stays until it is saved');
});

test('a new view gets the first free number', () => {
  assert.equal(nextName(builtin), 'View 1');
  assert.equal(nextName([...builtin, { ...builtin[0], name: 'View 1' }, { ...builtin[0], name: 'View 3' }]), 'View 2');
});
