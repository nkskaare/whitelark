// Sync, whole: the app's own store and sync code (apps/app) on several devices, against this Worker and its database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYNC_LIMITS, type Heart, type SyncAnswer, type SyncChange, type SyncRequest } from '@whitelark/core/src/sync';
import { syncOnce } from '../../../apps/app/src/account/sync';
import { LocalItems } from '../../../apps/app/src/store/localItems';
import { server } from './server';

type Server = ReturnType<typeof server>;
type Cookie = Record<string, string>;
const ADA = 'ada@example.test';

function storage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

/** A device with its own storage. `lose`: the server does it, but the answer never arrives. */
async function device(s: Server, email: string, items = new LocalItems(storage())) {
  let cookie: Cookie = await s.signIn(email);
  const net = { lose: false, asked: 0 };
  const ask = async (body: SyncRequest) => {
    net.asked++;
    const res = await s.call('/sync', { body, headers: cookie });
    if (net.lose) throw new Error('no answer');
    if (res.status === 409) return { other: res.body.user as string };
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body as SyncAnswer;
  };
  return {
    items,
    net,
    sync: () => syncOnce(items, ask, () => true),
    signInAs: async (other: string) => void (cookie = await s.signIn(other)),
    route: (id: string, name: string, more = {}) =>
      items.put('route', id, { id, name, points: [{ lat: 61, lon: 8 }], ...more }),
    view: (id: string, name: string) => items.put('view', id, { id, name, state: {} }),
    names: (kind: 'route' | 'view' = 'route') =>
      items
        .list(kind)
        .map((i) => (i.body as { name: string }).name)
        .sort(),
  };
}

test('what one device saves, changes and deletes, the other gets', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('a', 'A', { fromTheFuture: 1 });
  phone.route('b', 'B');
  phone.view('v', 'V');
  phone.items.put('setting', 'theme', 'dark');
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(laptop.items.list('route'), phone.items.list('route'), 'unknown fields too');
  assert.deepEqual([laptop.names('view'), laptop.items.get('setting', 'theme')], [['V'], 'dark']);
  laptop.route('a', 'A2');
  laptop.items.remove('route', 'b');
  await laptop.sync();
  await phone.sync();
  assert.deepEqual(phone.names(), ['A2']);
  const before = phone.net.asked;
  await phone.sync();
  assert.equal(phone.net.asked, before + 1, 'nothing new: one request');
  assert.deepEqual(phone.items.changes(), []);
  assert.equal(s.db.prepare("select body from items where id = 'b'").get()!.body, null, 'the deleted body is emptied');
});

test('two devices change the same route offline: both are kept, on both', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('a', 'Plan');
  await phone.sync();
  await laptop.sync();
  phone.route('a', 'From the phone');
  laptop.route('a', 'From the laptop');
  await laptop.sync();
  await phone.sync();
  await laptop.sync();
  assert.deepEqual(phone.names(), ['From the laptop', 'From the phone (copy)']);
  assert.deepEqual(laptop.names(), phone.names());
});

test('two devices change the same view or setting offline: the change made last wins, whoever syncs first', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T12:00:00Z') });
  for (const lateFirst of [true, false]) {
    const s = server(),
      phone = await device(s, ADA),
      laptop = await device(s, ADA);
    phone.view('v', 'V');
    phone.items.put('setting', 'theme', 'light');
    await phone.sync();
    await laptop.sync();
    t.mock.timers.tick(1000);
    phone.view('v', 'early');
    phone.items.put('setting', 'theme', 'dark');
    t.mock.timers.tick(1000);
    laptop.view('v', 'late');
    laptop.items.put('setting', 'theme', 'night');
    for (const d of lateFirst ? [laptop, phone, laptop] : [phone, laptop, phone]) await d.sync();
    for (const d of [phone, laptop])
      assert.deepEqual(
        [d.names('view'), d.items.get('setting', 'theme')],
        [['late'], 'night'],
        `late first: ${lateFirst}`,
      );
  }
});

test('an edit wins over a deletion, whoever syncs first', async () => {
  for (const kind of ['route', 'view'] as const)
    for (const editFirst of [true, false]) {
      const s = server(),
        phone = await device(s, ADA),
        laptop = await device(s, ADA);
      phone[kind]('a', 'A');
      await phone.sync();
      await laptop.sync();
      phone.items.remove(kind, 'a');
      laptop[kind]('a', 'A, better');
      for (const d of editFirst ? [laptop, phone, laptop] : [phone, laptop, phone]) await d.sync();
      assert.deepEqual([phone.names(kind), laptop.names(kind)], [['A, better'], ['A, better']], `${kind} ${editFirst}`);
    }
});

test('an old phone does not bring a deleted route back', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('a', 'A');
  await phone.sync();
  await laptop.sync();
  laptop.items.remove('route', 'a');
  await laptop.sync();
  phone.route('b', 'B');
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([phone.names(), laptop.names()], [['B'], ['B']]);
});

test('signing in with items on both sides joins them; settings of the account win', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('a', 'A');
  phone.items.put('setting', 'theme', 'dark');
  await phone.sync();
  laptop.route('b', 'B');
  laptop.items.put('setting', 'theme', 'night'); // later, but before signing in here
  laptop.items.put('setting', 'search', false);
  await laptop.sync();
  await phone.sync();
  for (const d of [phone, laptop]) {
    assert.deepEqual(d.names(), ['A', 'B']);
    assert.deepEqual([d.items.get('setting', 'theme'), d.items.get('setting', 'search')], ['dark', false]);
  }
});

test('an answer that is lost makes no copy, also when the route is edited again before the next try', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('a', 'one');
  await phone.items.startOver(); // never synced
  await phone.sync();
  phone.route('a', 'two');
  phone.net.lose = true;
  await assert.rejects(phone.sync());
  phone.route('a', 'three');
  phone.route('n', 'new');
  await assert.rejects(phone.sync());
  phone.items.remove('route', 'n');
  phone.net.lose = false;
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([phone.names(), laptop.names()], [['three'], ['three']]);
});

test('an edit made while the request is under way is sent next', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('a', 'one');
  const syncing = phone.sync();
  phone.route('a', 'two');
  await syncing;
  await laptop.sync();
  assert.deepEqual(laptop.names(), ['two']);
});

test('one user never sees or touches the items of another, even with the same id', async () => {
  const s = server(),
    ada = await device(s, ADA),
    eve = await device(s, 'eve@example.test');
  ada.route('a', 'Ada’s');
  await ada.sync();
  eve.route('a', 'Eve’s');
  await eve.sync();
  eve.items.remove('route', 'a');
  await eve.sync();
  await ada.sync();
  assert.deepEqual([ada.names(), eve.names()], [['Ada’s'], []]);
  // Naming Ada's account in the request is no way in.
  const adas = ada.items.server()!.user;
  const cookie = await s.signIn('eve@example.test');
  const change: SyncChange = { kind: 'route', id: 'a', deleted: true, rev: 1, at: 1 };
  const res = await s.call('/sync', { body: { user: adas, since: 0, changes: [change] }, headers: cookie });
  assert.equal(res.status, 409);
  assert.doesNotMatch(JSON.stringify(res.body), /Ada/);
  await ada.sync();
  assert.deepEqual(ada.names(), ['Ada’s']);
});

test('another account on the same device: what is here joins it, deletions made for the first one do not', async () => {
  const s = server(),
    shared = await device(s, ADA);
  shared.route('a', 'A');
  shared.route('b', 'B');
  await shared.sync();
  shared.items.remove('route', 'b');
  await shared.signInAs('eve@example.test');
  await shared.sync();
  const eve = await device(s, 'eve@example.test'),
    ada = await device(s, ADA);
  await eve.sync();
  await ada.sync();
  assert.deepEqual([eve.names(), ada.names()], [['A'], ['A', 'B']]);
});

test('signing in again to the same account goes on where it was', async () => {
  const s = server(),
    phone = await device(s, ADA);
  phone.route('a', 'A');
  phone.route('b', 'B');
  await phone.sync();
  phone.route('a', 'A2'); // while signed out
  phone.items.remove('route', 'b');
  await phone.signInAs(ADA);
  await phone.sync();
  assert.deepEqual(phone.names(), ['A2']);
  phone.items.takeOff(['route', 'view']);
  assert.deepEqual(phone.names(), []);
  await phone.sync();
  assert.deepEqual(phone.names(), ['A2']);
});

test('many and large items come over in parts', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  for (let i = 0; i < 260; i++) phone.route(`r${i}`, `R${i}`);
  for (let i = 0; i < 6; i++) phone.route(`big${i}`, `Big ${i}`, { note: 'x'.repeat(590_000) });
  assert.deepEqual(await phone.sync(), []);
  await laptop.sync();
  assert.equal(laptop.names().length, 266);
  assert.ok(laptop.net.asked >= 4);
});

test('what cannot be kept is refused by name, and the rest goes through', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA);
  phone.route('big', 'Big', { note: 'x'.repeat(SYNC_LIMITS.item) });
  phone.items.put('route', 'odd', { name: 'No points' });
  phone.route('a', 'A');
  const refused = await phone.sync();
  assert.deepEqual(refused.map((r) => [r.change.id, r.why]).sort(), [
    ['big', 'large'],
    ['odd', 'invalid'],
  ]);
  await laptop.sync();
  assert.deepEqual([phone.names().length, laptop.names()], [3, ['A']]);
});

test('an account has room for so much; making it smaller helps', async () => {
  const s = server(),
    phone = await device(s, ADA);
  const note = 'x'.repeat(SYNC_LIMITS.item - 200);
  for (let i = 0; i < 9; i++) phone.route(`r${i}`, `R${i}`, { note });
  const refused = await phone.sync();
  assert.deepEqual([refused.length, refused[0]!.why], [1, 'full']);
  phone.items.remove('route', 'r0');
  assert.deepEqual(await phone.sync(), []);
});

test('only the signed in, from our own pages, with a real request', async () => {
  const s = server(),
    cookie = await s.signIn(ADA);
  const body = { user: '', since: 0, changes: [] };
  assert.equal((await s.call('/sync', { body })).status, 401);
  assert.equal((await s.call('/sync', { body, headers: { ...cookie, Origin: 'https://evil.test' } })).status, 403);
  assert.equal((await s.call('/sync', { headers: cookie })).status, 404, 'GET');
  const change = { kind: 'route', id: 'a', deleted: false, rev: 0, at: 0, body: {} };
  for (const bad of [
    {},
    { ...body, since: -1 },
    { ...body, changes: [{ ...change, kind: 'user' }] },
    { ...body, changes: [{ ...change, rev: '1 OR 1=1' }] },
    { ...body, changes: [change, change] },
    { ...body, changes: Array.from({ length: 51 }, (_, i) => ({ ...change, id: `${i}` })) },
  ])
    assert.equal((await s.call('/sync', { body: bad, headers: cookie })).status, 400, JSON.stringify(bad).slice(0, 80));
  const ok = await s.call('/sync', { body, headers: cookie });
  assert.equal(ok.headers.get('Cache-Control'), 'no-store');
  assert.equal(s.count('items'), 0);
});

test('deleting the account deletes its items, and no one else’s', async () => {
  const s = server(),
    ada = await device(s, ADA),
    eve = await device(s, 'eve@example.test');
  for (const d of [ada, eve]) {
    d.route('a', 'A');
    await d.sync();
  }
  assert.equal((await s.call('/delete-user', { body: {}, headers: await s.signIn(ADA) })).status, 200);
  assert.equal(s.count('items'), 1);
  assert.deepEqual(eve.names(), ['A']);
  await eve.sync();
  assert.deepEqual(eve.names(), ['A']);
});

const TRAIL = 'nve-trails:n:ron18v';
const heart = (id = TRAIL): Heart => ({
  id,
  name: 'Round the lake',
  at: { lat: 61.5, lon: 8.2 },
  meta: { activities: ['hike'] },
  credit: {
    source: id.split(':')[0]!,
    sourceId: id.slice(id.indexOf(':') + 1),
    licence: 'CC BY 4.0',
    attribution: '©',
  },
});
const hearts = async (s: Server, id = TRAIL) =>
  (await s.call(`/hearts?route=${encodeURIComponent(id)}`)).body.hearts as number;

test('an account gives a route one heart, from however many devices and however often', async () => {
  const s = server(),
    phone = await device(s, ADA),
    laptop = await device(s, ADA),
    eve = await device(s, 'eve@example.test');
  for (const d of [phone, laptop, eve, phone]) {
    d.items.put('heart', TRAIL, heart());
    await d.sync();
  }
  assert.equal(await hearts(s), 2);
  assert.equal(await hearts(s, 'nve-trails:other'), 0);
  // The same again, straight to the server, as a bot would.
  const cookie = await s.signIn(ADA),
    { user } = phone.items.server()!;
  for (let i = 0; i < 3; i++) {
    const change = { kind: 'heart', id: TRAIL, body: heart(), deleted: false, rev: 0, at: Date.now() };
    await s.call('/sync', { body: { user, since: 0, changes: [change] }, headers: cookie });
  }
  assert.equal(await hearts(s), 2);
});

test('of giving and taking back, what was done last holds, whoever syncs first', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T12:00:00Z') });
  for (const last of ['given', 'taken back'])
    for (const lateFirst of [true, false]) {
      const s = server(),
        phone = await device(s, ADA),
        laptop = await device(s, ADA);
      phone.items.put('heart', TRAIL, heart());
      await phone.sync();
      await laptop.sync();
      const give = () => (laptop.items.remove('heart', TRAIL), laptop.items.put('heart', TRAIL, heart())),
        take = () => phone.items.remove('heart', TRAIL);
      const [first, second] = last === 'given' ? [take, give] : [give, take];
      t.mock.timers.tick(1000);
      first();
      t.mock.timers.tick(1000);
      second();
      const late = last === 'given' ? laptop : phone,
        early = last === 'given' ? phone : laptop;
      for (const d of lateFirst ? [late, early, late] : [early, late, early]) await d.sync();
      const n = last === 'given' ? 1 : 0;
      assert.deepEqual(
        [await hearts(s), phone.items.list('heart').length, laptop.items.list('heart').length],
        [n, n, n],
        `${last}, late first: ${lateFirst}`,
      );
    }
});

test('deleting an account takes its hearts away', async () => {
  const s = server(),
    ada = await device(s, ADA);
  ada.items.put('heart', TRAIL, heart());
  await ada.sync();
  assert.equal(await hearts(s), 1);
  await s.call('/delete-user', { body: {}, headers: await s.signIn(ADA) });
  assert.equal(await hearts(s), 0);
});

test('hearts belong to the account: they do not go over to the next one on the same device', async () => {
  const s = server(),
    shared = await device(s, ADA);
  shared.route('a', 'A');
  shared.items.put('heart', TRAIL, heart());
  await shared.sync();
  await shared.signInAs('eve@example.test');
  await shared.sync();
  assert.deepEqual([shared.items.list('heart'), shared.names(), await hearts(s)], [[], ['A'], 1]);
  await shared.signInAs(ADA);
  await shared.sync();
  assert.equal(shared.items.list('heart').length, 1, 'and are there again for the one who gave them');
});

test('the number is for anyone, and only the number; a heart must be on a ready-made route', async () => {
  const s = server(),
    ada = await device(s, ADA);
  ada.items.put('heart', TRAIL, heart());
  ada.items.put('heart', 'mine', { ...heart(), id: 'mine' });
  ada.items.put('heart', 'nve-trails:big', { ...heart('nve-trails:big'), note: 'x'.repeat(SYNC_LIMITS.heart) });
  assert.deepEqual((await ada.sync()).map((r) => [r.change.id, r.why]).sort(), [
    ['mine', 'invalid'],
    ['nve-trails:big', 'large'],
  ]);
  assert.deepEqual((await s.call(`/hearts?route=${TRAIL}`)).body, { hearts: 1 });
  assert.equal((await s.call('/hearts')).status, 400);
  const plan = s.db
    .prepare("explain query plan SELECT COUNT(*) AS n FROM items WHERE kind = 'heart' AND deleted = 0 AND id = 'x'")
    .all();
  assert.match(JSON.stringify(plan), /items_hearts/);
});

test('the export has everything the server keeps about the user, and nothing of others', async () => {
  const s = server(),
    ada = await device(s, ADA),
    eve = await device(s, 'eve@example.test');
  // More than one part: they are read in parts of SYNC_LIMITS.request characters.
  const long = 'x'.repeat(500_000);
  for (let i = 0; i < 6; i++) ada.route(`big-${i}`, `Big ${i}`, { long });
  ada.route('gone', 'Secret hut');
  ada.view('v', 'My view');
  ada.items.put('heart', TRAIL, heart());
  ada.items.put('setting', 'theme', 'night');
  await ada.sync();
  ada.items.remove('route', 'gone');
  await ada.sync();
  eve.route('e', 'Eve’s route');
  await eve.sync();

  const cookie = await s.signIn(ADA);
  await s.call('/profile', { body: { tag: 'fjellrev', avatar: { symbol: 'ski', colour: 'blue' } }, headers: cookie });
  const { status, body, headers } = await s.call('/export', { body: {}, headers: cookie });
  assert.equal(status, 200);
  assert.equal(headers.get('Cache-Control'), 'no-store');
  assert.equal(body.email, ADA);
  assert.deepEqual(body.profile, { tag: 'fjellrev', avatar: { symbol: 'ski', colour: 'blue' } });
  assert.equal(body.signedIn.length, 2);
  const ids = (list: { id: string }[]) => list.map((i) => i.id).sort();
  assert.deepEqual(ids(body.routes), ['big-0', 'big-1', 'big-2', 'big-3', 'big-4', 'big-5']);
  assert.deepEqual([ids(body.views), ids(body.hearts), ids(body.settings)], [['v'], [TRAIL], ['theme']]);
  assert.equal(body.settings[0].value, 'night');
  assert.deepEqual(
    body.routes.map((r: { value: unknown }) => r.value).find((r: { id: string }) => r.id === 'big-3'),
    ada.items.get('route', 'big-3'),
  );
  assert.deepEqual([ids(body.deleted), body.deleted[0].kind], [['gone'], 'route']);
  assert.ok(!Number.isNaN(Date.parse(body.routes[0].changed)) && !Number.isNaN(Date.parse(body.since)));
  const text = JSON.stringify(body);
  assert.doesNotMatch(text, /eve|Eve|Secret hut/);
  // Nothing that lets anyone in.
  for (const { token, id } of s.db.prepare('select token, id from session').all() as { token: string; id: string }[])
    assert.ok(!text.includes(token) && !text.includes(id));
});

test('the export is for the signed-in user, from our own pages, and not without end', async () => {
  const s = server();
  assert.equal((await s.call('/export', { body: {} })).status, 401);
  const cookie = await s.signIn(ADA);
  assert.equal(
    (await s.call('/export', { body: {}, headers: { ...cookie, Origin: 'https://evil.test' } })).status,
    403,
  );
  assert.equal((await s.call('/export', { headers: cookie })).status, 404, 'a GET a link could make');
  const empty = await s.call('/export', { body: {}, headers: cookie });
  assert.deepEqual([empty.status, empty.body.routes, empty.body.deleted], [200, [], []]);
  for (let i = 1; i < 20; i++) await s.call('/export', { body: {}, headers: cookie });
  assert.equal((await s.call('/export', { body: {}, headers: cookie })).status, 429);
});
