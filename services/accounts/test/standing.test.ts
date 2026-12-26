// The total and the badges of someone who shares, over the real database: whose hearts count, and which routes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { server } from './server';

type Server = ReturnType<typeof server>;
type Headers = Record<string, string>;
const post = (s: Server, path: string, headers: Headers, body: object = {}) => s.call(path, { body, headers });
async function person(s: Server, tag: string) {
  const headers = await s.signIn(`${tag}@example.test`);
  await post(s, '/profile', headers, { tag });
  return headers;
}
/** `lon`: 8.6 and 9.6 are in different squares. */
async function share(s: Server, who: Headers, origin: string, lon = 8.6, activity = 'ski-tour'): Promise<string> {
  const points = [
    { lat: 61.5, lon },
    { lat: 61.505, lon: lon + 0.01 },
  ];
  const { body } = await post(s, '/shared/add', who, { origin, name: origin, activity, points });
  // One after the other, also within the same millisecond.
  s.db.prepare('update shared set at = (select max(at) from shared) + 1 where origin = ?').run(origin);
  return body.shared.find((r: { origin: string }) => r.origin === origin).id;
}
/** Straight into the table: the way through sync is in everyone.test.ts. */
const givers = new WeakMap<Server, number>();
function hearts(s: Server, route: string, from: string) {
  const rev = (givers.get(s) ?? 0) + 1;
  givers.set(s, rev);
  s.db
    .prepare(
      `insert into items ("user", kind, id, rev, deleted, at, session, size, body)
       select id, 'heart', ?, ?, 0, 1, 'x', 2, '{}' from "user" where email = ?`,
    )
    .run(`user:${route}`, rev, `${from}@example.test`);
}
const FIVE = ['ann', 'ben', 'cat', 'dan', 'eli'];
const own = async (s: Server, who: Headers) => (await post(s, '/shared/list', who)).body.standing;

test('one’s own hearts don’t count, and three from the same person at most towards badges', async () => {
  const s = server(),
    ada = await person(s, 'ada');
  await person(s, 'ben');
  assert.deepEqual(await own(s, ada), { hearts: 0, counted: 0, badges: [] });
  for (let i = 0; i < 5; i++) {
    const id = await share(s, ada, `r${i}`);
    hearts(s, id, 'ben');
    hearts(s, id, 'ada');
  }
  assert.deepEqual(await own(s, ada), { hearts: 5, counted: 3, badges: ['first-tracks'] });

  const { person: id } = (await post(s, '/shared/list', ada)).body;
  const page = (await s.call(`/api/routes/user/person/${id}`)).body.person;
  assert.deepEqual([page.hearts, page.badges, page.counted], [5, ['first-tracks'], undefined]);
});

test('new ground: the first route in its part of the map, with five hearts', async () => {
  const s = server(),
    [ada, eve] = [await person(s, 'ada'), await person(s, 'eve')];
  for (const p of FIVE) await person(s, p);
  const first = await share(s, ada, 'first'),
    second = await share(s, eve, 'second');
  for (const p of FIVE.slice(1)) hearts(s, first, p);
  for (const p of FIVE) hearts(s, second, p);
  assert.ok(!(await own(s, ada)).badges.includes('new-ground'), 'four hearts');
  assert.ok(!(await own(s, eve)).badges.includes('new-ground'), 'somebody was there before');
  hearts(s, first, 'ann');
  assert.ok((await own(s, ada)).badges.includes('new-ground'));
  const away = await share(s, eve, 'away', 9.6);
  for (const p of FIVE) hearts(s, away, p);
  assert.ok((await own(s, eve)).badges.includes('new-ground'));
});

test('a route that is taken down takes its hearts and badges along', async () => {
  const s = server({ MODERATORS: 'mod@example.test' }),
    [ada, mod] = [await person(s, 'ada'), await person(s, 'mod')];
  for (const p of FIVE) await person(s, p);
  const id = await share(s, ada, 'r1');
  for (const p of FIVE) hearts(s, id, p);
  assert.deepEqual(await own(s, ada), { hearts: 5, counted: 5, badges: ['first-tracks', 'new-ground'] });
  await post(s, '/moderate', mod, { act: 'down', route: id, reason: 'closed' });
  assert.deepEqual(await own(s, ada), { hearts: 0, counted: 0, badges: [] });
});
