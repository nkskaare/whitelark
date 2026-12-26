// The item store (src/store): what is saved, what waits to be sent, and that old data is read as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalItems } from '../src/store/localItems';
import { DEFAULT_SCALES, type SyncItem, type SyncResult } from '@whitelark/core';
import { readScales } from '../src/scaleEdits';
import type { Change } from '../src/store/items';
import { trackedList, trackedSetting } from '../src/store/tracked';

/** localStorage, in memory. */
function memory(start: Record<string, unknown> = {}) {
  const m = new Map(Object.entries(start).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    json: (k: string) => JSON.parse(m.get(k) ?? 'null'),
  };
}
type R = { id: string; name: string; pace?: number };
const withPace = (r: R): R => ({ ...r, pace: r.pace ?? 4 });
const brief = (s: LocalItems) => s.changes().map((c) => `${c.deleted ? '-' : '+'}${c.kind}/${c.id}@${c.rev}`);

/** The server's answer to these changes, and what others changed. */
const answer = (store: LocalItems, sent: Change[], results: SyncResult[], items: SyncItem[] = []) =>
  store.apply(sent, { user: 'u', results, items, seen: 1, more: false });
const sent = (store: LocalItems, change: Change, rev: number) => answer(store, [change], [{ rev }]);
const receive = (store: LocalItems, kind: SyncItem['kind'], id: string, rev: number, body: unknown) =>
  answer(store, [], [], [{ kind, id, rev, body, deleted: false }]);

test('routes from before this store are read as they were, and all wait to be sent', () => {
  const kv = memory({ 'whitelark.routes': [{ id: 'a', name: 'A' }] });
  const store = new LocalItems(kv),
    routes = trackedList(store, 'route', withPace);
  assert.deepEqual(routes.load(), [{ id: 'a', name: 'A', pace: 4 }]);
  assert.deepEqual(brief(store), ['+route/a@0']);
});

test('saving an unchanged list writes nothing, though a field was filled in when it was read', () => {
  const kv = memory({ 'whitelark.routes': [{ id: 'a', name: 'A' }] });
  const store = new LocalItems(kv),
    routes = trackedList(store, 'route', withPace);
  sent(store, store.changes()[0], 1);
  const before = new Map(kv.m);
  routes.save(routes.load());
  assert.deepEqual(kv.m, before);
  assert.deepEqual(store.changes(), []);
});

test('only what changed waits; a deletion leaves a marker until the server has it', () => {
  const kv = memory({
    'whitelark.routes': [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ],
  });
  const store = new LocalItems(kv),
    routes = trackedList(store, 'route', withPace);
  store.changes().forEach((c, i) => sent(store, c, i + 1));
  const [a, b] = routes.load();
  routes.save([a, { ...b, name: 'B2' }]);
  assert.deepEqual(brief(store), ['-route/c@3', '+route/b@2']);
  assert.deepEqual(
    kv.json('whitelark.routes').map((r: R) => r.name),
    ['A', 'B2'],
  );
  for (const c of store.changes()) sent(store, c, 4);
  assert.deepEqual(store.changes(), []);
  assert.equal(kv.json('whitelark.items')['route/c'], undefined);
});

test('an edit made while sending still waits, from the new version', () => {
  const store = new LocalItems(memory());
  store.put('route', 'a', { name: 'one' });
  const [sending] = store.changes();
  store.put('route', 'a', { name: 'two' });
  sent(store, sending, 7);
  assert.deepEqual(brief(store), ['+route/a@7']);
  store.remove('route', 'a');
  assert.deepEqual(brief(store), ['-route/a@7']);
  store.put('route', 'a', { name: 'back' });
  assert.deepEqual(brief(store), ['+route/a@7']);
});

test('two tabs: a tab with an old list does not delete or undo what the other one saved', () => {
  const kv = memory();
  const one = new LocalItems(kv),
    two = new LocalItems(kv);
  const here = trackedList(one, 'view', (v: R) => v),
    there = trackedList(two, 'view', (v: R) => v);
  here.load();
  there.load();
  there.save([{ id: 'x', name: 'theirs' }]);
  here.save([{ id: 'y', name: 'ours' }]);
  assert.deepEqual(
    kv
      .json('whitelark.views')
      .map((v: R) => v.id)
      .sort(),
    ['x', 'y'],
  );
  let told: R[] = [];
  there.onElsewhere((l) => (told = l));
  two.writtenElsewhere('whitelark.views');
  assert.equal(told.length, 2);
});

test('the list keeps the order the app gives it', () => {
  const kv = memory();
  const list = trackedList(new LocalItems(kv), 'route', (r: R) => r);
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id, name: id }));
  list.save([a, b]);
  list.save([c, b, a]);
  assert.deepEqual(
    list.load().map((r) => r.id),
    ['c', 'b', 'a'],
  );
});

test('what the server sends replaces ours, tells the app, and does not wait to be sent back', () => {
  const kv = memory();
  const store = new LocalItems(kv),
    routes = trackedList(store, 'route', withPace);
  let shown = routes.load();
  routes.onElsewhere((l) => (shown = l));
  receive(store, 'route', 'a', 3, { id: 'a', name: 'From the server', newField: 1 });
  assert.equal(shown[0].name, 'From the server');
  routes.save(shown);
  assert.deepEqual(store.changes(), []);
  routes.save([{ ...shown[0], name: 'Mine' }]);
  assert.equal(kv.json('whitelark.routes')[0].newField, 1, 'a field this version does not know is kept');
  const deleted: SyncItem = { kind: 'route', id: 'a', rev: 9, deleted: true };
  answer(store, [], [], [deleted]);
  assert.equal(store.changes().length, 1, 'an edit of ours that waits is not thrown away');
  sent(store, store.changes()[0]!, 8);
  answer(store, [], [], [deleted]);
  shown = routes.load();
  assert.deepEqual(shown, []);
  assert.deepEqual(store.changes(), []);
});

test('settings: a default is not saved until it is changed; an old place is moved over once', () => {
  const kv = memory();
  const store = new LocalItems(kv);
  const theme = trackedSetting(store, 'theme', (v) => (v as string) ?? 'light');
  theme.save(theme.load());
  assert.deepEqual(brief(store), []);
  theme.save('dark');
  assert.deepEqual(brief(store), ['+setting/theme@0']);
  const search = trackedSetting(
    store,
    'search',
    (v) => (v as boolean) ?? true,
    () => false,
  );
  assert.equal(search.load(), false);
  assert.equal(kv.json('whitelark.search'), false);
});

test('settings: a change from the server reaches only the setting it is for; an unknown one is left alone', () => {
  const kv = memory();
  const store = new LocalItems(kv);
  const theme = trackedSetting(store, 'theme', (v) => (v as string) ?? 'light'),
    rail = trackedSetting(store, 'rail', (v) => (v as string[]) ?? []);
  theme.load();
  rail.load();
  const told: unknown[] = [];
  theme.onElsewhere((v) => told.push(v));
  rail.onElsewhere((v) => told.push(v));
  receive(store, 'setting', 'theme', 2, 'night');
  receive(store, 'setting', 'disclaimer', 3, { version: 99 });
  assert.deepEqual(told, ['night']);
  assert.equal(kv.m.has('whitelark.disclaimer'), false);
  assert.deepEqual(store.changes(), []);
});

test('another account: the items stay, as if never sent; deletions and the time of settings are forgotten', () => {
  const store = new LocalItems(
    memory({
      'whitelark.routes': [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    }),
  );
  store.changes().forEach((c) => sent(store, c, 5));
  store.remove('route', 'b');
  store.put('setting', 'theme', 'dark');
  store.startOver('someone');
  assert.deepEqual(brief(store), ['+route/a@0', '+setting/theme@0']);
  assert.equal(store.changes()[1]!.at, 0);
  assert.deepEqual(store.server(), { user: 'someone', seen: 0 });
});

test('taking the lists off the device deletes nothing on the server, and they all come back', () => {
  const kv = memory({ 'whitelark.routes': [{ id: 'a', name: 'A' }], 'whitelark.theme': 'dark' });
  const store = new LocalItems(kv);
  const changes = store.changes();
  answer(store, changes, [{ rev: 1 }, { rev: 2 }]);
  let told = 0;
  store.onElsewhere('route', () => told++);
  store.takeOff(['route', 'view']);
  assert.deepEqual([store.list('route'), store.changes(), store.server()?.seen, told], [[], [], 0, 1]);
  assert.equal(store.get('setting', 'theme'), 'dark');
});

test('broken or blocked storage reads as empty', () => {
  const kv = memory();
  kv.m.set('whitelark.routes', '{not json');
  assert.deepEqual(new LocalItems(kv).list('route'), []);
  const blocked = {
    ...kv,
    getItem: (): string => {
      throw new Error('blocked');
    },
  };
  assert.deepEqual(new LocalItems(blocked).changes(), []);
});

test('a scale edited in a newer version of the app survives an edit here', () => {
  const id = Object.keys(DEFAULT_SCALES)[0] as keyof typeof DEFAULT_SCALES,
    ours = DEFAULT_SCALES[id];
  const newer = { ...ours, rev: (ours.rev ?? 0) + 1 };
  assert.deepEqual(readScales({ [id]: newer, ozone: { stops: [[0, 'red']] } }), {
    usable: {},
    newer: { [id]: newer, ozone: { stops: [[0, 'red']] } },
  });
  assert.deepEqual(readScales({ [id]: { ...ours, rev: -1 } }), { usable: {}, newer: {} }, 'an old one is dropped');
});
