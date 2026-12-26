// Reports on shared routes: three accounts mark or hide one, nobody else does; and what moderators, and only they, can do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { server } from './server';

type Headers = Record<string, string>;
type Server = ReturnType<typeof server>;
const MOD = 'mod@example.test';
const draft = (origin = 'r1', more: object = {}) => ({
  origin,
  name: 'Besshø from the north',
  activity: 'ski-tour',
  description: 'Starts at the lake.',
  points: [
    { lat: 61.5, lon: 8.6 },
    { lat: 61.51, lon: 8.62 },
  ],
  ...more,
});
const start = () => server({ MODERATORS: `someone@example.test, ${MOD.toUpperCase()}` });
const post = (s: Server, path: string, headers: Headers, body: object = {}) => s.call(path, { body, headers });
async function person(s: Server, tag: string) {
  const headers = await s.signIn(`${tag}@example.test`);
  await post(s, '/profile', headers, { tag });
  return headers;
}
const people = (s: Server, ...tags: string[]) =>
  tags.reduce(async (all, tag) => [...(await all), await person(s, tag)], Promise.resolve([] as Headers[]));
const share = async (s: Server, who: Headers, origin?: string): Promise<string> =>
  (await post(s, '/shared/add', who, draft(origin))).body.shared.find((r: any) => r.origin === (origin ?? 'r1')).id;
const report = (s: Server, who: Headers, route: string, reason: string, note?: string) =>
  post(s, '/report', who, { route, reason, note });
const own = async (s: Server, who: Headers) => (await post(s, '/shared/list', who)).body.shared[0];

test('three people saying "unsafe" mark a route, which stays; a new description takes the mark away', async () => {
  const s = start(),
    [ada, a, b, c] = await people(s, 'ada', 'ann', 'ben', 'cat');
  const id = await share(s, ada!);
  await report(s, a!, id, 'unsafe');
  await report(s, b!, id, 'unsafe');
  await report(s, c!, id, 'wrong');
  assert.equal((await own(s, ada!)).marks, undefined, 'two for one reason, one for another');
  await report(s, c!, id, 'unsafe');
  assert.deepEqual([(await own(s, ada!)).marks, (await own(s, ada!)).state], [['unsafe'], undefined]);

  const { name, activity, description } = draft();
  await post(s, '/shared/edit', ada!, { id, name: 'New name', activity, description });
  assert.deepEqual((await own(s, ada!)).marks, ['unsafe'], 'only the name');
  await post(s, '/shared/edit', ada!, { id, name, activity, description: 'Steep. Go left of the stream.' });
  assert.equal((await own(s, ada!)).marks, undefined);
  for (const who of [a, b, c]) await report(s, who!, id, 'unsafe');
  assert.deepEqual((await own(s, ada!)).marks, ['unsafe'], 'three new ones');
});

test('three people hide a route that is not theirs to share, and the author is told why', async () => {
  const s = start(),
    [ada, a, b, c] = await people(s, 'ada', 'ann', 'ben', 'cat');
  const id = await share(s, ada!);
  await report(s, a!, id, 'not-theirs');
  await report(s, b!, id, 'not-theirs');
  assert.equal((await own(s, ada!)).state, undefined);
  assert.equal((await report(s, c!, id, 'not-theirs')).status, 200);
  const hidden = await own(s, ada!);
  assert.deepEqual([hidden.state, hidden.why], ['hidden', 'not-theirs']);
  assert.equal((await report(s, c!, id, 'unsafe')).status, 404, 'hidden: gone for others');
});

test('one account many times, reports without an account, and one’s own do nothing', async () => {
  const s = start(),
    [ada, a, b] = await people(s, 'ada', 'ann', 'ben');
  const id = await share(s, ada!);
  for (let i = 0; i < 5; i++) assert.equal((await report(s, a!, id, 'offensive')).status, 200);
  await report(s, b!, id, 'offensive');
  for (let i = 0; i < 5; i++) assert.equal((await report(s, {}, id, 'offensive')).status, 200);
  await report(s, ada!, id, 'offensive');
  assert.equal((await own(s, ada!)).state, undefined);
  assert.equal(s.count('reports'), 7);
});

test('what is not a report is refused, and so is one from another site; asking has a limit', async () => {
  const s = start(),
    [ada] = await people(s, 'ada');
  const id = await share(s, ada!);
  for (const body of [
    {},
    { person: 'x', reason: 'unsafe' },
    { route: id, person: 'x', reason: 'other' },
    { route: id },
    { route: id, reason: 'toString' },
    { reason: 'unsafe' },
    { route: id, reason: 'other', note: 'x'.repeat(501) },
  ])
    assert.equal((await post(s, '/report', {}, body)).status, 400, JSON.stringify(body).slice(0, 60));
  assert.equal((await report(s, {}, 'nothing', 'unsafe')).status, 404);
  assert.equal((await report(s, { Origin: 'https://evil.test' }, id, 'unsafe')).status, 403);
  const sent = [];
  for (let i = 0; i < 8; i++) sent.push((await report(s, {}, id, 'unsafe')).status);
  assert.equal(sent.at(-1), 429);
});

test('the list is for moderators, and names no address and no reporter', async () => {
  const s = start(),
    [ada, eve] = await people(s, 'ada', 'eve'),
    mod = await s.signIn(MOD);
  const id = await share(s, ada!);
  await report(s, eve!, id, 'closed', 'A wildlife zone');
  await report(s, {}, id, 'other');
  for (const body of [{}, { act: 'down', route: id, reason: 'closed' }, { act: 'stop', person: 'x' }])
    assert.equal((await post(s, '/moderate', eve!, body)).status, 403);
  assert.equal((await post(s, '/moderate', {})).status, 401);
  assert.equal((await post(s, '/moderate', mod, { act: 'burn' })).status, 400);
  assert.equal((await post(s, '/shared/list', eve!)).body.moderator, undefined);
  assert.equal((await post(s, '/shared/list', mod)).body.moderator, true);

  const { routes, people: stopped } = (await post(s, '/moderate', mod)).body;
  assert.deepEqual(stopped, []);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].author.tag, 'ada');
  assert.deepEqual(routes[0].reports.map((r: any) => [r.reason, r.note, r.signedIn]).sort(), [
    ['closed', 'A wildlife zone', true],
    ['other', undefined, false],
  ]);
  const users = s.db.prepare('select id from "user"').all() as { id: string }[];
  const said = JSON.stringify(routes);
  assert.doesNotMatch(said, /example\.test|eve|origin/);
  for (const u of users) assert.ok(!said.includes(u.id), 'an account’s id');
});

test('a moderator shows a route again, and the same three can’t hide it once more', async () => {
  const s = start(),
    [ada, a, b, c] = await people(s, 'ada', 'ann', 'ben', 'cat'),
    mod = await s.signIn(MOD);
  const id = await share(s, ada!);
  const all = async () => {
    for (const who of [a, b, c]) await report(s, who!, id, 'offensive');
  };
  await all();
  assert.equal((await own(s, ada!)).state, 'hidden');
  assert.deepEqual((await post(s, '/moderate', mod, { act: 'keep', route: id })).body.routes, []);
  await all();
  assert.equal((await own(s, ada!)).state, undefined);
  assert.equal((await post(s, '/moderate', mod)).body.routes[0].reports.length, 3, 'but they are on the list');
});

test('a route taken down says why, and can be shown again', async () => {
  const s = start(),
    [ada, a] = await people(s, 'ada', 'ann'),
    mod = await s.signIn(MOD);
  const id = await share(s, ada!);
  await report(s, a!, id, 'closed');
  const down = await post(s, '/moderate', mod, {
    act: 'down',
    route: id,
    reason: 'closed',
    note: 'Closed until June.',
  });
  assert.equal(down.body.routes[0].state, 'down');
  const { state, why, note } = await own(s, ada!);
  assert.deepEqual([state, why, note], ['down', 'closed', 'Closed until June.']);
  await post(s, '/moderate', mod, { act: 'keep', route: id });
  assert.deepEqual([(await own(s, ada!)).state, (await own(s, ada!)).note], [undefined, undefined]);
});

test('three hidden routes stop the sharing, also when they are taken back, until a moderator allows it', async () => {
  const s = start(),
    [ada, a, b, c] = await people(s, 'ada', 'ann', 'ben', 'cat'),
    mod = await s.signIn(MOD);
  for (const origin of ['r1', 'r2', 'r3']) {
    const id = await share(s, ada!, origin);
    for (const who of [a, b, c]) await report(s, who!, id, 'offensive');
    await post(s, '/shared/remove', ada!, { id });
  }
  const refused = await post(s, '/shared/add', ada!, draft('r4'));
  assert.deepEqual([refused.status, refused.body.code], [403, 'SHARING_STOPPED']);
  const [who] = (await post(s, '/moderate', mod)).body.people;
  assert.deepEqual([who.tag, who.strikes, who.stopped], ['ada', 3, false]);
  assert.deepEqual((await post(s, '/moderate', mod, { act: 'allow', person: who.id })).body.people, []);
  assert.equal((await post(s, '/shared/add', ada!, draft('r4'))).status, 200);
  assert.equal((await post(s, '/moderate', mod, { act: 'stop', person: who.id })).body.people[0].stopped, true);
  assert.equal((await post(s, '/shared/add', ada!, draft('r5'))).status, 403);
});

test('web addresses and blocked words are refused, when sharing and when changing the words', async () => {
  const s = server({ SHARING_BLOCKED: 'Grusom, x' }),
    [ada] = await people(s, 'ada');
  for (const more of [
    { name: 'See www.example.test' },
    { description: 'more on spam.com' },
    { name: 'En GRUSOM tur' },
  ]) {
    const res = await post(s, '/shared/add', ada!, draft('r1', more));
    assert.deepEqual([res.status, res.body.code], [400, 'WORDS_BLOCKED'], JSON.stringify(more));
  }
  const id = await share(s, ada!);
  assert.equal((await post(s, '/shared/edit', ada!, { ...draft(), id, name: 'https://a.test' })).status, 400);
  assert.equal((await own(s, ada!)).name, draft().name);
});

test('the moderators get one mail a day at most, only when there is something new, with nothing of what it says', async () => {
  const s = start(),
    [ada, a, b] = await people(s, 'ada', 'ann', 'ben');
  const mails = async () => {
    await Promise.all(s.work);
    return s.sent.filter((m) => /report/.test(m.subject));
  };
  const id = await share(s, ada!);
  assert.equal((await mails()).length, 0);
  await report(s, a!, id, 'closed', 'secret words');
  assert.deepEqual((await mails()).map((m) => m.to).sort(), [MOD, 'someone@example.test']);
  assert.doesNotMatch(JSON.stringify(await mails()), /secret|ada|Besshø/);
  await report(s, b!, id, 'closed');
  assert.equal((await mails()).length, 2, 'the same day');
  s.db.exec('update limits set until = 0');
  await post(s, '/shared/list', ada!);
  assert.equal((await mails()).length, 4, 'the next day, for the one that waited');
  s.db.exec('update limits set until = 0');
  await post(s, '/shared/list', ada!);
  assert.equal((await mails()).length, 4, 'nothing new');
});

test('reports are in the reporter’s own export, and go with the account; the hidden route stays hidden', async () => {
  const s = start(),
    [ada, a, b, c] = await people(s, 'ada', 'ann', 'ben', 'cat');
  const id = await share(s, ada!);
  for (const who of [a, b, c]) await report(s, who!, id, 'closed', 'Private');
  const mine = (await post(s, '/export', a!)).body;
  assert.deepEqual({ ...mine.reports[0], at: '' }, { route: id, reason: 'closed', note: 'Private', at: '' });
  const theirs = (await post(s, '/export', ada!)).body;
  assert.deepEqual([theirs.reports, theirs.sharing], [[], { strikes: 1, stopped: false }]);
  assert.equal((await post(s, '/delete-user', a!)).status, 200);
  assert.equal(s.count('reports'), 2);
  assert.equal((await own(s, ada!)).state, 'hidden');
  await post(s, '/delete-user', ada!);
  assert.equal(s.count('reports'), 0);
});

test('three people hide a person’s tag and avatar; a moderator shows them again, or takes them away', async () => {
  const s = start(),
    [ada, a, b, c] = await people(s, 'ada', 'ann', 'ben', 'cat'),
    mod = await s.signIn(MOD);
  const avatar = { symbol: 'fish', colour: 'red' };
  await post(s, '/profile', ada!, { avatar });
  const route = await share(s, ada!);
  const seen = async () => (await s.call(`/api/routes/user/route/${route}`)).body.route.credit;
  const id = (await seen()).authorId;
  const say = (who: Headers, reason = 'offensive') => post(s, '/report', who, { person: id, reason });
  const all = async () => {
    for (const who of [a, b, c]) assert.equal((await say(who!)).status, 200);
  };
  await say(ada!);
  await say({});
  await say(a!);
  await say(b!);
  await say(c!, 'other');
  assert.equal((await seen()).author, '@ada');
  await all();
  assert.equal((await seen()).author, undefined);
  const page = async () => (await s.call(`/api/routes/user/person/${id}`)).body.person;
  assert.deepEqual(
    [(await page()).tag, (await page()).avatar, (await page()).routes.length],
    [undefined, undefined, 1],
  );
  assert.equal((await post(s, '/profile', ada!, { tag: 'ada_2' })).body.refused, 'hidden', 'a new tag waits too');

  const list = (await post(s, '/moderate', mod)).body;
  assert.deepEqual(list.routes, []);
  assert.deepEqual([list.people[0].tag, list.people[0].avatar, list.people[0].hidden], ['ada_2', avatar, true]);
  assert.equal(list.people[0].reports.length, 4);
  assert.equal((await post(s, '/export', a!)).body.reports[0].person, id);

  assert.deepEqual((await post(s, '/moderate', mod, { act: 'keep', person: id })).body.people, []);
  assert.equal((await seen()).author, '@ada_2');
  await all();
  assert.equal((await seen()).author, '@ada_2', 'the same three');

  await post(s, '/moderate', mod, { act: 'clear', person: id });
  assert.equal((await seen()).author, undefined);
  assert.deepEqual((await post(s, '/profile', ada!)).body, { refused: 'removed' });
  assert.deepEqual((await post(s, '/profile', ada!, { tag: 'ada_3' })).body, { tag: 'ada_3' });
  assert.equal((await seen()).author, '@ada_3');
  await post(s, '/delete-user', ada!);
  assert.equal(s.count('reports'), 0);
});

test('no reporting where sharing is off', async () => {
  const s = server({ SHARING: undefined, MODERATORS: MOD }),
    mod = await s.signIn(MOD);
  assert.equal((await post(s, '/report', {}, { route: 'x', reason: 'unsafe' })).status, 404);
  assert.equal((await post(s, '/moderate', mod)).status, 404);
});
