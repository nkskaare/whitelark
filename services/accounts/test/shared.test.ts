// Sharing routes: by signed-in users with a tag, each their own, and gone with the account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { server } from './server';

type Headers = Record<string, string>;
type Server = ReturnType<typeof server>;
const draft = (origin = 'r1', more: object = {}) => ({
  origin,
  name: 'Besshø from the north',
  activity: 'ski-tour',
  points: [
    { lat: 61.5, lon: 8.6 },
    { lat: 61.51, lon: 8.62 },
  ],
  ...more,
});
const ask = (s: Server, act: string, headers: Headers, body: object = {}) =>
  s.call(`/shared/${act}`, { body, headers });
/** Signed in, with a tag. */
async function person(s: Server, name: string) {
  const headers = await s.signIn(`${name}@example.test`);
  assert.equal((await s.call('/profile', { body: { tag: name }, headers })).status, 200);
  return headers;
}

test('a route is shared, its words changed, and taken back', async () => {
  const s = server(),
    ada = await person(s, 'ada');
  const added = await ask(s, 'add', ada, draft('r1', { months: [5, 4, 4], description: 'Starts at the lake.' }));
  assert.equal(added.status, 200);
  const [route] = added.body.shared;
  assert.deepEqual(
    { ...route, id: '', shared: '' },
    { ...draft(), id: '', shared: '', months: [4, 5], description: 'Starts at the lake.' },
  );
  const edited = await ask(s, 'edit', ada, { id: route.id, name: 'Besshø', activity: 'hike', points: [] });
  assert.deepEqual(edited.body.shared, [
    { id: route.id, origin: 'r1', name: 'Besshø', activity: 'hike', shared: route.shared, points: draft().points },
  ]);
  assert.deepEqual((await ask(s, 'remove', ada, { id: route.id })).body.shared, []);
  assert.equal(s.count('shared'), 0);
});

test('only what is meant to be shared is kept: no times, no heights, nothing unseen', async () => {
  const s = server(),
    ada = await person(s, 'ada');
  const point = { lat: 61.123456789, lon: 8.987654321, ele: 1400, time: '2026-12-25T07:00:00Z' };
  await ask(s, 'add', ada, draft('r1', { points: [point, point], email: 'x', name: ' A\u202eb\u0007 ' }));
  const kept = JSON.stringify(s.db.prepare('select * from shared').all());
  assert.doesNotMatch(kept, /1400|2026-12-25T07|email|\u202e|\\u0007/);
  assert.match(kept, /61\.12346/);
});

test('sharing needs a signed-in user with a tag, from our own pages', async () => {
  const s = server();
  for (const act of ['list', 'add', 'edit', 'remove']) assert.equal((await ask(s, act, {}, draft())).status, 401, act);
  const ada = await s.signIn('ada@example.test');
  const none = await ask(s, 'add', ada, draft());
  assert.deepEqual([none.status, none.body.code], [409, 'TAG_NEEDED']);
  assert.equal((await ask(s, 'add', { ...ada, Origin: 'https://evil.test' }, draft())).status, 403);
  assert.equal((await s.call('/shared/list', { headers: ada })).status, 404, 'a GET a link could make');
  assert.equal(s.count('shared'), 0);
});

test('nobody sees, changes or takes back another’s', async () => {
  const s = server(),
    ada = await person(s, 'ada'),
    eve = await person(s, 'eve');
  const { id } = (await ask(s, 'add', ada, draft())).body.shared[0];
  assert.deepEqual((await ask(s, 'list', eve)).body.shared, []);
  assert.deepEqual((await ask(s, 'edit', eve, { id, name: 'Mine now', activity: 'hike' })).body.shared, []);
  assert.deepEqual((await ask(s, 'remove', eve, { id })).body.shared, []);
  // The same id for her own route is not a clash.
  assert.equal((await ask(s, 'add', eve, draft('r1', { name: 'Eve’s' }))).body.shared[0].name, 'Eve’s');
  assert.equal((await ask(s, 'list', ada)).body.shared[0].name, draft().name);
});

test('what is not a route is refused, and the same one again makes no second copy', async () => {
  const s = server(),
    ada = await person(s, 'ada');
  const one = { lat: 61, lon: 8 };
  for (const more of [
    { name: '  ' },
    { name: 'x'.repeat(101) },
    { activity: 'toString' },
    { months: [13] },
    { description: 'x'.repeat(2001) },
    { points: [one] },
    { points: [one, { lat: 'a', lon: 8 }] },
    { points: [one, { lat: 95, lon: 8 }] },
    { points: Array(2001).fill(one) },
    { origin: '' },
  ]) {
    const res = await ask(s, 'add', ada, draft('r1', more));
    assert.deepEqual([res.status, res.body.code], [400, 'ROUTE_INVALID'], JSON.stringify(more).slice(0, 60));
  }
  await ask(s, 'add', ada, draft());
  assert.equal((await ask(s, 'add', ada, draft())).body.shared.length, 1);
});

test('ten new ones a day, and 200 in all', async () => {
  const s = server(),
    ada = await person(s, 'ada');
  for (let i = 0; i < 10; i++) assert.equal((await ask(s, 'add', ada, draft(`r${i}`))).status, 200);
  assert.equal((await ask(s, 'add', ada, draft('r10'))).status, 429);
  const { user } = s.db.prepare('select "user" from shared limit 1').get() as { user: string };
  s.db.exec('delete from limits');
  const more = s.db.prepare(
    'insert into shared (id, "user", origin, name, meta, at, points) values (?, ?, ?, ?, ?, 0, ?)',
  );
  for (let i = 10; i < 200; i++) more.run(`x${i}`, user, `x${i}`, 'x', '{"activity":"hike"}', '[]');
  const full = await ask(s, 'add', ada, draft('r10'));
  assert.deepEqual([full.status, full.body.code], [409, 'SHARED_FULL']);
});

test('the tag stays while routes are credited to it, but can change', async () => {
  const s = server(),
    ada = await person(s, 'ada');
  const { id } = (await ask(s, 'add', ada, draft())).body.shared[0];
  const profile = (body: object) => s.call('/profile', { body, headers: ada });
  const gone = await profile({ tag: null, avatar: { symbol: 'fish', colour: 'red' } });
  assert.deepEqual([gone.status, gone.body.code], [409, 'TAG_NEEDED']);
  assert.deepEqual((await profile({})).body, { tag: 'ada' });
  assert.deepEqual((await profile({ tag: 'snowy_owl' })).body, { tag: 'snowy_owl' });
  await ask(s, 'remove', ada, { id });
  assert.deepEqual((await profile({ tag: null })).body, {});
});

test('shared routes are in the export, and go with the account', async () => {
  const s = server(),
    ada = await person(s, 'ada'),
    eve = await person(s, 'eve');
  const { shared } = (await ask(s, 'add', ada, draft())).body;
  await ask(s, 'add', eve, draft());
  assert.deepEqual((await s.call('/export', { body: {}, headers: ada })).body.shared, shared);
  assert.equal((await s.call('/delete-user', { body: {}, headers: ada })).status, 200);
  assert.equal(s.count('shared'), 1);
});

test('no sharing unless it is turned on', async () => {
  const s = server({ SHARING: undefined }),
    ada = await person(s, 'ada');
  assert.equal((await ask(s, 'list', ada)).status, 404);
  assert.equal((await ask(s, 'add', ada, draft())).status, 404);
});
