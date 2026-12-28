// Photos, whole: the app's own sync and client (apps/app) on several devices, against this Worker, its database and a bucket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_LIMITS } from '@whitelark/core/src/routePhotos';
import type { LatLon } from '@whitelark/core/src/domain';
import { accountClient } from '../../../apps/app/src/account/client';
import {
  syncPhotos,
  type KeptPhoto,
  type PhotoRefusal,
  type PhotoStore,
} from '../../../apps/app/src/account/photoSync';
import { cleanJpeg } from '../src/picture';
import { JPEG } from './jpeg';
import { SCANNER_KEY, server } from './server';

const plain = cleanJpeg(JPEG)!;
const table = plain.findIndex((b, i) => b === 0xff && plain[i + 1] === 0xdb) + 10;
const picture = (n: number) => new Blob([plain.with(table, n).slice()], { type: 'image/jpeg' });
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Up and down the same way: 61.51 is passed twice. */
const LINE: LatLon[] = [61.5, 61.52, 61.5].map((lat) => ({ lat, lon: 8.3 }));

type Server = ReturnType<typeof server>;
async function device(s: Server, email = 'ada@example.test') {
  const kept = new Map<string, KeptPhoto>(),
    deleted = new Map<string, string>(),
    refused = new Map<string, PhotoRefusal>(),
    routes = new Set(['r1']);
  const store: PhotoStore = {
    all: async () => [...kept.values()],
    async update(id, f) {
      if (deleted.has(id)) return;
      const next = f(kept.get(id));
      if (next) kept.set(id, next);
      else kept.delete(id);
    },
    deleted: async (user) => [...deleted].flatMap(([id, to]) => (to === user ? [id] : [])),
    deletionSent: async (id) => void deleted.delete(id),
  };
  const headers = await s.signIn(email);
  const user = (await s.call('/get-session', { headers })).body.user.id as string;
  const net = { lose: false, asked: [] as string[], during: () => {} };
  const app = s.asApp(headers);
  const { photos } = accountClient('https://app.test', undefined, (async (url: string, init: RequestInit) => {
    net.asked.push(url.split('/').at(-1)!);
    const res = await app(url, init);
    if (url.endsWith('/add')) net.during();
    if (net.lose && !url.endsWith('/list')) throw new Error('no answer');
    return res;
  }) as typeof fetch);
  return {
    kept,
    routes,
    refused,
    net,
    headers,
    sync: () =>
      syncPhotos(store, photos, { user, line: (r) => (routes.has(r) ? LINE : undefined), may: () => true, refused }),
    add: (n: number, more: Partial<KeptPhoto> = {}) =>
      void kept.set(idOf(n), {
        id: idOf(n),
        route: 'r1',
        width: 1600,
        height: 1067,
        large: picture(n),
        small: picture(n),
        ...more,
      }),
    caption: (n: number, caption: string) => {
      const p = kept.get(idOf(n))!;
      kept.set(p.id, { ...p, caption, edits: (p.edits ?? 0) + 1 });
    },
    remove: (n: number) => {
      const p = kept.get(idOf(n));
      if (p?.to) deleted.set(p.id, p.to);
      kept.delete(idOf(n));
    },
    ids: () => [...kept.keys()].map((id) => Number(id.slice(-12))).sort((a, b) => a - b),
    one: (n: number) => kept.get(idOf(n)),
  };
}

test('a photo gets to the other device, with changes and its deletion', async () => {
  const s = server(),
    phone = await device(s),
    laptop = await device(s);
  phone.add(1, { caption: 'Up', taken: 1, at: LINE[0] });
  assert.equal(await phone.sync(), true);
  assert.equal(await laptop.sync(), true);
  const got = laptop.one(1)!;
  assert.deepEqual([got.caption, got.route, got.state, got.taken], ['Up', 'r1', 'waiting', undefined]);
  assert.deepEqual(await got.large.arrayBuffer(), await picture(1).arrayBuffer());
  laptop.caption(1, 'Down');
  await laptop.sync();
  await phone.sync();
  assert.deepEqual([phone.one(1)!.caption, phone.one(1)!.taken], ['Down', 1], 'the time stays where it was');
  phone.net.asked = [];
  await phone.sync();
  assert.deepEqual(phone.net.asked, ['list'], 'nothing new: one request');
  laptop.remove(1);
  await laptop.sync();
  await phone.sync();
  assert.deepEqual([phone.ids(), laptop.ids(), s.count('photos')], [[], [], 0]);
});

test('which way it was taken is told, not when', async () => {
  const s = server(),
    phone = await device(s),
    laptop = await device(s);
  const at = { lat: 61.51, lon: 8.3 };
  phone.add(1, { at, taken: 1 });
  phone.add(2, { at: LINE[1], taken: 2 });
  phone.add(3, { at, taken: 3 });
  await phone.sync();
  await laptop.sync();
  const [up, top, down] = [1, 2, 3].map((n) => laptop.one(n)!.pass);
  assert.ok(up! < 1500 && down! > 3000, `${up} ${down}`);
  assert.equal(top, undefined, 'passed once');
});

test('an answer that is lost costs nothing', async () => {
  const s = server(),
    phone = await device(s);
  phone.add(1);
  phone.net.lose = true;
  await assert.rejects(phone.sync());
  assert.equal(phone.one(1)!.there, false);
  phone.net.lose = false;
  await phone.sync();
  assert.deepEqual([phone.one(1)!.there, s.count('photos')], [true, 1]);
  phone.add(2);
  phone.net.lose = true;
  await assert.rejects(phone.sync());
  phone.remove(2); // the server has it, though this device never heard
  phone.net.lose = false;
  await phone.sync();
  assert.equal(s.count('photos'), 1);
});

test('what is done while it is on its way is not lost', async () => {
  const s = server(),
    phone = await device(s);
  phone.add(1);
  phone.net.during = () => phone.caption(1, 'Meanwhile');
  await phone.sync();
  phone.add(2);
  phone.net.during = () => phone.remove(2);
  await phone.sync();
  assert.deepEqual(phone.ids(), [1], 'not back again');
  phone.net.during = () => {};
  await phone.sync();
  const laptop = await device(s);
  await laptop.sync();
  assert.deepEqual([laptop.ids(), laptop.one(1)!.caption], [[1], 'Meanwhile']);
});

test('a server that has lost its photos takes none from the device', async () => {
  const s = server(),
    phone = await device(s);
  phone.add(1);
  await phone.sync();
  s.db.exec('DELETE FROM photos');
  await phone.sync();
  assert.deepEqual([phone.ids(), s.count('photos')], [[1], 1], 'sent again');
});

test('only with its route, and only where photos are kept', async () => {
  const s = server(),
    phone = await device(s),
    laptop = await device(s);
  phone.add(1);
  phone.add(2, { route: 'not synced' });
  laptop.routes.clear();
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([s.count('photos'), laptop.ids()], [1, []]);
  const off = await device(server({ PHOTOS: 'off' }));
  off.add(1);
  assert.equal(await off.sync(), false);
  assert.deepEqual(off.net.asked, ['list']);
  assert.equal(off.one(1)!.to, undefined);
});

test('without review nothing says that it waits', async () => {
  const s = server({ REVIEW: 'off', PHOTOS_SCANNER_KEY: undefined }),
    phone = await device(s),
    laptop = await device(s);
  phone.add(1);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([phone.one(1)!.state, laptop.one(1)!.state], ['clear', 'clear']);
});

test('one too many is not sent over and over, until there is room', async () => {
  const s = server(),
    phone = await device(s);
  for (let n = 1; n <= PHOTO_LIMITS.route + 1; n++) phone.add(n);
  await phone.sync();
  assert.deepEqual([...phone.refused.values()], ['full']);
  phone.net.asked = [];
  await phone.sync();
  assert.deepEqual(phone.net.asked, ['list']);
  phone.remove(1);
  await phone.sync();
  assert.equal(s.count('photos'), PHOTO_LIMITS.route);
  assert.equal(phone.one(PHOTO_LIMITS.route + 1)!.there, true);
});

test('a refused photo is marked where it is, and goes to no other device', async () => {
  const s = server(),
    phone = await device(s);
  phone.add(1);
  await phone.sync();
  const headers = { Authorization: `Bearer ${SCANNER_KEY}` };
  const [one] = (await s.call('/scan/waiting', { headers })).body.photos;
  await s.call('/scan/verdict', { body: { ...one, verdict: 'refused' }, headers });
  const laptop = await device(s);
  await phone.sync();
  await laptop.sync();
  assert.deepEqual([phone.one(1)!.state, laptop.ids()], ['refused', []]);
});

test('another account gets its own copy, and the first keeps its', async () => {
  const s = server(),
    ada = await device(s),
    bo = await device(s, 'bo@example.test');
  ada.add(1);
  await ada.sync();
  bo.kept.set(idOf(1), ada.one(1)!); // the same phone, signed in as someone else
  await bo.sync();
  bo.remove(1);
  await bo.sync();
  await ada.sync();
  assert.deepEqual([ada.ids(), s.count('photos')], [[1], 1]);
});
