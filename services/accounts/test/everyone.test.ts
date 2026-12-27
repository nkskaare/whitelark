// What everyone sees of shared routes: by map square, one route, and one person. Never what is hidden, nor who the account is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeSquares } from '@whitelark/core/src/sharedRoute';
import { server } from './server';

type Headers = Record<string, string>;
type Server = ReturnType<typeof server>;
const START = { lat: 61.5, lon: 8.6 };
const draft = (origin: string, more: object = {}) => ({
  origin,
  name: origin,
  activity: 'ski-tour',
  description: 'Starts at the lake.',
  points: [START, { lat: 61.505, lon: 8.61 }, { lat: 61.51, lon: 8.62 }],
  ...more,
});
const post = (s: Server, path: string, headers: Headers, body: object = {}) => s.call(path, { body, headers });
async function person(s: Server, tag: string) {
  const headers = await s.signIn(`${tag}@example.test`);
  await post(s, '/profile', headers, { tag });
  return headers;
}
async function share(s: Server, who: Headers, origin = 'r1', more?: object): Promise<string> {
  const { shared } = (await post(s, '/shared/add', who, draft(origin, more))).body;
  return shared.find((r: { origin: string }) => r.origin === origin).id;
}
let mark = 0;
const heart = (s: Server, who: Headers, route: string) =>
  post(s, '/sync', who, { user: '', since: 0, changes: [] }).then(({ body }) =>
    post(s, '/sync', who, {
      user: body.user,
      since: 0,
      changes: [
        {
          kind: 'heart',
          id: `user:${route}`,
          deleted: false,
          rev: 0,
          at: ++mark,
          body: {
            id: `user:${route}`,
            meta: { activities: ['ski-tour'] },
            credit: { source: 'user', sourceId: route, licence: 'CC BY 4.0', attribution: 'Whitelark' },
          },
        },
      ],
    }),
  );
const [x, y] = routeSquares([START])[0]!;
const square = async (s: Server, at = `${x}/${y}`) => (await s.call(`/api/routes/user/11/${at}`)).body.routes;

test('a shared route is in its squares, whole when it is opened, with its author’s tag and nothing of the account', async () => {
  const s = server(),
    ada = await person(s, 'ada'),
    id = await share(s, ada);
  assert.deepEqual((await s.call('/api/routes/user')).body, { sharing: true });
  const [route] = await square(s);
  assert.deepEqual([route.id, route.name, route.credit.author, route.hearts], [`user:${id}`, 'r1', '@ada', 0]);
  assert.equal(route.lines[0].length, 2, 'thinned');
  assert.equal(route.meta.description, undefined);
  assert.deepEqual(await square(s, `${x + 9}/${y}`), []);

  const whole = await s.call(`/api/routes/user/route/${id}`);
  assert.equal(whole.body.route.lines[0].length, 3);
  assert.equal(whole.body.route.meta.description, 'Starts at the lake.');
  assert.match(whole.headers.get('Cache-Control')!, /max-age=60/);

  assert.equal((await post(s, '/shared/list', ada)).body.person, route.credit.authorId, 'told to its owner');
  const page = await s.call(`/api/routes/user/person/${route.credit.authorId}`);
  assert.deepEqual(page.body.person.routes, [
    { id, name: 'r1', activity: 'ski-tour', shared: route.credit.shared, hearts: 0, at: START },
  ]);
  const users = s.db.prepare('select id from "user"').all() as { id: string }[];
  const said = JSON.stringify([route, whole.body, page.body]);
  assert.doesNotMatch(said, /example\.test|origin/);
  for (const u of users) assert.ok(!said.includes(u.id));
});

test('a long route is in every square it crosses, and in none once it is taken back', async () => {
  const s = server(),
    ada = await person(s, 'ada'),
    points = [START, { lat: 61.5, lon: 9.4 }],
    id = await share(s, ada, 'r1', { points });
  const squares = routeSquares(points);
  assert.ok(squares.length > 4);
  for (const at of squares) assert.equal((await square(s, at.join('/'))).length, 1);
  await post(s, '/shared/remove', ada, { id });
  assert.deepEqual(await square(s), []);
  assert.equal(s.count('shared_squares'), 0);
});

test('hearts come first and one’s own doesn’t count', async () => {
  const s = server(),
    [ada, eve] = [await person(s, 'ada'), await person(s, 'eve')];
  const old = await share(s, ada, 'old'),
    mid = await share(s, ada, 'mid');
  await share(s, ada, 'new');
  assert.equal((await heart(s, eve, old)).status, 200);
  await heart(s, ada, old);
  await heart(s, ada, mid);
  const found = await square(s);
  assert.deepEqual([found[0].name, found.map((r: { hearts: number }) => r.hearts)], ['old', [1, 0, 0]]);
  assert.equal((await s.call(`/hearts?route=user:${old}`)).body.hearts, 1);
  assert.equal((await s.call('/hearts?route=swiss:1')).body.hearts, 0);
  const page = await s.call(`/api/routes/user/person/${found[0].credit.authorId}`);
  assert.equal(page.body.person.routes[0].name, 'old');
});

test('hidden, taken down and gone: nowhere to be seen, and the person neither when nothing is left', async () => {
  const s = server({ MODERATORS: 'mod@example.test' }),
    [ada, mod] = [await person(s, 'ada'), await person(s, 'mod')];
  const id = await share(s, ada),
    [{ credit }] = await square(s);
  await post(s, '/moderate', mod, { act: 'down', route: id, reason: 'closed' });
  const missing = async () => {
    assert.deepEqual(await square(s), []);
    for (const p of [`route/${id}`, `person/${credit.authorId}`]) {
      const res = await s.call(`/api/routes/user/${p}`);
      assert.deepEqual([res.status, res.headers.get('Cache-Control')], [404, 'no-store'], p);
    }
  };
  await missing();
  await post(s, '/moderate', mod, { act: 'keep', route: id });
  assert.equal((await square(s)).length, 1);
  await post(s, '/delete-user', ada);
  await missing();
});

test('a reported route says so, also on the map', async () => {
  const s = server(),
    ada = await person(s, 'ada'),
    id = await share(s, ada);
  for (const who of ['ann', 'ben', 'cat'])
    await post(s, '/report', await person(s, who), { route: id, reason: 'unsafe' });
  assert.deepEqual((await square(s))[0].meta.reported, ['unsafe']);
});

test('nothing where sharing is off, and nothing is written this way', async () => {
  const off = server({ SHARING: undefined });
  for (const p of ['', `/11/${x}/${y}`, '/route/a', '/person/a'])
    assert.equal((await off.call(`/api/routes/user${p}`)).status, 404);
  const s = server();
  assert.equal((await s.call('/api/routes/user/route/a', { body: {} })).status, 404);
  assert.equal((await s.call('/api/routes/users')).status, 404);
});

test('a square holds the 20 best of each activity, so that one can’t push out another', async () => {
  const s = server(),
    ada = await person(s, 'ada'),
    eve = await person(s, 'eve');
  const { id: user } = s.db.prepare('select "user" as id from profiles where tag = ?').get('ada') as { id: string };
  const first = await share(s, ada, 'hike-0', { activity: 'hike' });
  const tour = await share(s, ada, 'tour');
  // More than one account may share in a day: straight into the tables.
  for (let i = 1; i < 25; i++) {
    s.db.exec(
      `insert into shared select 'h${i}', '${user}', 'hike-${i}', name, meta, at + ${i}, points, state, why, note from shared where id = '${first}'`,
    );
    s.db.exec(`insert into shared_squares select x, y, 'h${i}' from shared_squares where route = '${first}'`);
  }
  await heart(s, eve, first);
  const routes: { id: string; meta: { activities: string[] } }[] = await square(s);
  const hikes = routes.filter((r) => r.meta.activities[0] === 'hike').map((r) => r.id);
  assert.equal(hikes.length, 20);
  assert.deepEqual(hikes.slice(0, 2), [`user:${first}`, 'user:h24'], 'the hearts first, then the newest');
  assert.ok(routes.some((r) => r.id === `user:${tour}`));
});
