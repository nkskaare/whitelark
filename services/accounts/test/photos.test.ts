// Photos on a server: whose they are, that they wait for the scanner, and that nothing is left of a deleted one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_BYTES, PHOTO_LIMITS } from '@whitelark/core/src/routePhotos';
import { cleanJpeg } from '../src/picture';
import { JPEG } from './jpeg';
import { SCANNER_KEY, server } from './server';

const plain = cleanJpeg(JPEG)!;
const table = plain.findIndex((b, i) => b === 0xff && plain[i + 1] === 0xdb) + 10;
/** Pictures that differ: another number in a table. */
const picture = (n = 1) => plain.with(table, n);
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FACTS = { caption: 'The col', at: { lat: 61.5, lon: 8.3 }, heading: 90, width: 1600, height: 1067 };

type Form = { route?: string; facts?: unknown; large?: Uint8Array; small?: Uint8Array };
function form(n: number, { route = 'r1', facts = FACTS, large = picture(n), small = picture(n) }: Form = {}) {
  const f = new FormData();
  f.set('id', idOf(n));
  f.set('route', route);
  f.set('facts', JSON.stringify(facts));
  f.set('large', new Blob([large.slice()]));
  f.set('small', new Blob([small.slice()]));
  return f;
}

type Server = ReturnType<typeof server>;
type Headers = Record<string, string>;
const KEY = { Authorization: `Bearer ${SCANNER_KEY}` };
const add = (s: Server, headers: Headers, n: number, more?: Form) =>
  s.call('/photos/add', { form: form(n, more), headers });
const list = async (s: Server, headers: Headers) => (await s.call('/photos/list', { body: {}, headers })).body.photos;
const see = (s: Server, headers: Headers, n: number, size = 'large') =>
  s.call('/photos/picture', { body: { id: idOf(n), size }, headers });
const waiting = async (s: Server) =>
  (await s.call('/scan/waiting', { headers: KEY })).body.photos as { key: string; hash: string }[];
const say = (s: Server, body: object) => s.call('/scan/verdict', { body, headers: KEY });

test('off unless switched on, with a bucket and a scanner that has a long key', async () => {
  for (const off of [
    { PHOTOS: undefined },
    { PHOTOS: 'off' },
    { PHOTOS_BUCKET: undefined },
    { PHOTOS_SCANNER_KEY: undefined },
    { PHOTOS_SCANNER_KEY: 'short' },
  ]) {
    const s = server(off),
      ada = await s.signIn('ada@example.test');
    const answers = [
      await add(s, ada, 1),
      await s.call('/photos/list', { body: {}, headers: ada }),
      await see(s, ada, 1),
      await s.call('/scan/waiting', { headers: KEY }),
      await s.call('/scan/waiting', { headers: { Authorization: 'Bearer short' } }),
    ];
    assert.deepEqual(new Set(answers.map((a) => a.status)), new Set([404]), JSON.stringify(off));
    assert.equal(s.bucket.kept.size, 0);
  }
});

test('a photo is kept clean, for its owner only', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test'),
    bo = await s.signIn('bo@example.test');
  const exif = new Uint8Array([...plain.slice(0, 2), 0xff, 0xe1, 0, 5, 71, 80, 83, ...picture(1).slice(2)]);
  assert.equal((await add(s, ada, 1, { large: exif, facts: { ...FACTS, taken: 5, more: 'x' } })).status, 200);
  const kept = { id: idOf(1), route: 'r1', state: 'waiting', ...FACTS };
  assert.deepEqual(await list(s, ada), [kept], 'without when it was taken');
  assert.deepEqual((await see(s, ada, 1)).body, picture(1));
  assert.equal((await see(s, ada, 1)).headers.get('Cache-Control'), 'no-store');
  assert.deepEqual((await s.call('/export', { body: {}, headers: ada })).body.photos, [kept]);

  assert.deepEqual(await list(s, bo), []);
  assert.equal((await see(s, bo, 1)).status, 404);
  assert.equal((await s.call('/photos/change', { body: { ...FACTS, id: idOf(1) }, headers: bo })).status, 404);
  await s.call('/photos/remove', { body: { id: idOf(1) }, headers: bo });
  assert.equal((await list(s, ada)).length, 1);
  for (const path of ['/photos/list', '/photos/add', '/photos/picture'])
    assert.equal((await s.call(path, { body: {} })).status, 401, path);
  assert.equal(
    (await s.call('/photos/list', { body: {}, headers: { ...ada, Origin: 'https://evil.test' } })).status,
    403,
  );
});

test('the same one again is fine, another picture with its id is not', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  await add(s, ada, 1);
  assert.equal((await add(s, ada, 1)).status, 200);
  assert.equal((await add(s, ada, 1, { small: picture(9) })).status, 409);
  assert.equal(s.count('photos'), 1);
  const changed = { id: idOf(1), width: 1600, height: 1067, pass: 4200 };
  assert.equal((await s.call('/photos/change', { body: changed, headers: ada })).status, 200);
  assert.deepEqual(await list(s, ada), [{ ...changed, route: 'r1', state: 'waiting' }]);
});

test('one deleted by its user is told of, and does not come back', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  const deleted = async () => (await s.call('/photos/list', { body: {}, headers: ada })).body.deleted;
  await add(s, ada, 1);
  assert.deepEqual(await deleted(), []);
  for (const n of [1, 1, 2]) await s.call('/photos/remove', { body: { id: idOf(n) }, headers: ada });
  assert.deepEqual(await deleted(), [idOf(1)], 'not one that never was here');
  assert.equal((await add(s, ada, 1)).body.code, 'PHOTO_GONE');
  assert.deepEqual((await s.call('/export', { body: {}, headers: ada })).body.deleted, [
    { kind: 'photo', id: idOf(1) },
  ]);
});

test('what is not a photo is refused', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  const wide = plain.slice(),
    frame = wide.findIndex((b, i) => b === 0xff && wide[i + 1]! >= 0xc0 && wide[i + 1]! <= 0xc2);
  wide[frame + 7] = 2; // 528 across: fine for the large one only
  const bad: [Form, number][] = [
    [{ large: new TextEncoder().encode('<svg>') }, 400],
    [{ small: wide }, 400],
    [{ route: '' }, 400],
    [{ facts: { ...FACTS, at: { lat: 95, lon: 8 } } }, 400],
    [{ facts: null }, 400],
    [{ small: new Uint8Array(PHOTO_BYTES.small + 1) }, 413],
    [{ large: new Uint8Array(PHOTO_BYTES.large + 200_000) }, 413],
  ];
  for (const [i, [more, status]] of bad.entries()) assert.equal((await add(s, ada, 1, more)).status, status, `${i}`);
  assert.equal((await s.call('/photos/add', { body: {}, headers: ada })).status, 400, 'not a form');
  assert.equal(s.bucket.kept.size, 0);
  assert.equal((await add(s, ada, 1, { large: wide })).status, 200);
});

test('a route and an account have room for so many', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  for (let n = 1; n <= PHOTO_LIMITS.route; n++) assert.equal((await add(s, ada, n)).status, 200);
  const full = await add(s, ada, 30);
  assert.deepEqual([full.status, full.body.code], [409, 'PHOTOS_FULL']);
  assert.equal((await add(s, ada, 31, { route: 'r2' })).status, 200);
  s.db.exec(`UPDATE photos SET size = ${PHOTO_BYTES.account}  WHERE route = 'r2'`);
  assert.equal((await add(s, ada, 32, { route: 'r3' })).body.code, 'PHOTOS_FULL');
});

test('the scanner sees what waits and nothing else, and a photo is clear only by its word', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  await add(s, ada, 1);
  await add(s, ada, 2);
  for (const Authorization of ['', 'Bearer ', 'Bearer wrong', SCANNER_KEY])
    assert.equal((await s.call('/scan/waiting', { headers: { Authorization } })).status, 401);
  assert.equal((await s.call('/scan/waiting', { headers: ada })).status, 401, 'nor someone signed in');

  const [one, two] = await waiting(s);
  assert.deepEqual(Object.keys(one!).sort(), ['hash', 'key'], 'not whose, nor where');
  const look = (key: string, size = 'small') => s.call(`/scan/picture/${key}/${size}`, { headers: KEY });
  assert.equal((await look(one!.key)).status, 200);
  const [large, small] = [(await look(one!.key, 'large')).body, (await look(one!.key)).body];
  assert.equal(
    Buffer.from(await crypto.subtle.digest('SHA-256', new Uint8Array([...large, ...small]))).toString('hex'),
    one!.hash,
  );
  assert.equal((await look(one!.key, 'huge')).status, 404);
  assert.deepEqual(
    (await s.call(`/scan/waiting?after=${one!.key}`, { headers: KEY })).body.photos,
    [two],
    'the next ones',
  );

  assert.equal((await say(s, { ...one, verdict: 'waiting' })).status, 400);
  assert.equal((await say(s, { ...one, hash: two!.hash, verdict: 'clear' })).status, 409, 'other bytes');
  assert.equal((await say(s, { ...one, verdict: 'clear' })).status, 200);
  assert.equal((await say(s, { ...one, verdict: 'clear' })).status, 200, 'said again');
  assert.equal((await say(s, { ...two, verdict: 'refused' })).status, 200);
  assert.equal((await say(s, { ...two, verdict: 'clear' })).status, 409, 'refused stays refused');
  assert.deepEqual((await list(s, ada)).map((p: { state: string }) => p.state).sort(), ['clear', 'refused']);
  assert.deepEqual(await waiting(s), []);
  assert.equal((await look(one!.key)).status, 404, 'no longer waits');
  assert.equal((await say(s, { ...one, verdict: 'refused' })).status, 200, 'refused later');
  assert.deepEqual([(await see(s, ada, 1)).status, (await see(s, ada, 2)).status], [404, 404], 'for nobody');
});

test('a wrong key can’t be tried for long, and the right one still works', async () => {
  const s = server();
  const guess = () => s.call('/scan/waiting', { headers: { Authorization: 'Bearer guess' } });
  for (let i = 0; i < 20; i++) assert.equal((await guess()).status, 401);
  assert.equal((await guess()).status, 429);
  assert.deepEqual(await waiting(s), []);
});

test('the pictures go with the photo, its route and the account', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test'),
    bo = await s.signIn('bo@example.test');
  const { user } = (await s.call('/get-session', { headers: ada })).body;
  const route = async (deleted: boolean, rev: number) => {
    const body = { id: 'r1', name: 'A', points: [] };
    const change = { kind: 'route', id: 'r1', deleted, rev, at: 1, ...(deleted ? {} : { body }) };
    const res = await s.call('/sync', { body: { user: user.id, since: 0, changes: [change] }, headers: ada });
    assert.equal(res.status, 200);
  };
  await route(false, 0);
  await add(s, ada, 1);
  await add(s, ada, 2);
  await add(s, ada, 3, { route: 'r2' });
  await add(s, bo, 4);
  assert.equal(s.bucket.kept.size, 8);
  await s.call('/photos/remove', { body: { id: idOf(1) }, headers: ada });
  await s.settled();
  assert.equal(s.bucket.kept.size, 6);
  await route(true, 1);
  await s.settled(true);
  assert.deepEqual(
    (await list(s, ada)).map((p: { id: string }) => p.id),
    [idOf(3)],
  );
  assert.equal(s.bucket.kept.size, 4);
  assert.equal((await add(s, ada, 5)).body.code, 'ROUTE_GONE');
  assert.equal(s.count('photos_deleted'), 1, 'only the one deleted by itself');

  assert.equal((await s.call('/delete-user', { body: {}, headers: ada })).status, 200);
  await s.settled();
  assert.deepEqual([s.count('photos'), (await list(s, bo)).length], [1, 1]);
  // One that was refused for its route is cleared when an upload would long have ended.
  s.db.exec('UPDATE photos_gone SET at = 1');
  await s.settled(true);
  assert.deepEqual([s.bucket.kept.size, s.count('photos_gone')], [2, 0]);
});

test('when the bucket fails, nothing is lost sight of', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  s.bucket.fail.add('put');
  assert.equal((await add(s, ada, 1)).status, 500);
  assert.deepEqual([s.count('photos'), s.count('photos_gone')], [0, 1]);
  s.bucket.fail.clear();
  assert.equal((await add(s, ada, 1)).status, 200, 'tried again');
  await s.settled(true);
  assert.equal(s.count('photos_gone'), 1, 'not while it may still be under way');

  s.bucket.fail.add('delete');
  await s.call('/photos/remove', { body: { id: idOf(1) }, headers: ada });
  await s.settled();
  assert.equal(s.bucket.kept.size, 2);
  assert.equal((await see(s, ada, 1)).status, 404, 'gone for its owner all the same');
  s.bucket.fail.clear();
  await s.settled(true);
  assert.equal(s.bucket.kept.size, 0);
});

test('without review: no scanner needed, nothing waits, and all do once it is turned on', async () => {
  const s = server({ REVIEW: 'off', PHOTOS_SCANNER_KEY: undefined }),
    ada = await s.signIn('ada@example.test');
  assert.equal((await add(s, ada, 1)).status, 200);
  const states = async () => (await list(s, ada)).map((p: { state: string }) => p.state);
  assert.deepEqual(await states(), ['clear']);
  assert.equal((await s.call('/export', { body: {}, headers: ada })).body.photos[0].state, 'clear');
  assert.equal((await s.call('/scan/waiting', { headers: KEY })).status, 404);

  Object.assign(s.env, { REVIEW: undefined });
  assert.equal((await s.call('/photos/list', { body: {}, headers: ada })).status, 404, 'no scanner: off');
  Object.assign(s.env, { PHOTOS_SCANNER_KEY: SCANNER_KEY });
  assert.deepEqual(await states(), ['waiting']);
  const [one] = await waiting(s);
  await say(s, { ...one, verdict: 'refused' });
  Object.assign(s.env, { REVIEW: 'off' });
  assert.deepEqual(await states(), ['refused'], 'a verdict stays');
  assert.equal((await s.call('/scan/waiting', { headers: KEY })).status, 404, 'also with a key');
});
